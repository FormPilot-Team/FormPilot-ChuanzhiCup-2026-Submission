// 远距离反馈手势（举手 = 没看懂，双手叉腰站定 = 累了）的误触发与识别检查。
// 由 check.mjs（Vite 加载）和 tests/feedback-gestures.test.ts 共用。只用合成姿态、仓库里已有的姿态轨迹，
// 以及可选的本机录制（只输出次数，不写关键点）。
import { createExerciseDemoPoseFrame, createGestureDemoPoseFrame, type DemoGesture } from '../../../src/data/demoPose'
import type { ExerciseId } from '../../../src/features/exercises/types'
import { GestureRuntimeController, type GestureAction } from '../../../src/features/gesture/GestureRuntimeController'
import { DEFAULT_GESTURE_HOLD_CONFIG } from '../../../src/features/gesture/GestureHoldController'
import { normalizePoseFrame } from '../../../src/features/pose/PoseNormalizer'
import { createPoseSmoother } from '../../../src/features/pose/poseSmoothing'
import { LANDMARK_INDEX, type PoseFrame, type PoseLandmark } from '../../../src/features/pose/types'

export const EXERCISES: ReadonlyArray<ExerciseId> = ['shoulder_rotation', 'overhead_raise', 'lateral_raise', 'step_jack', 'squat', 'knee_raise']

export interface StreamResult {
  seconds: number
  frames: number
  triggers: Record<'confused' | 'tired' | 'pause', number>
  events: Array<{ kind: GestureAction; t: number }>
}

/** 与训练页相同：手势平滑 → 归一化 → 手势控制器（训练中，反馈手势打开）。没有姿态的帧跳过（训练页同样不处理）。 */
export function runStream(frames: ReadonlyArray<PoseFrame | null>, aspect: number): StreamResult {
  const smoother = createPoseSmoother('gesture')
  const controller = new GestureRuntimeController(DEFAULT_GESTURE_HOLD_CONFIG, { feedback: true })
  const triggers = { confused: 0, tired: 0, pause: 0 }
  const events: StreamResult['events'] = []
  let first: number | undefined
  let last = 0
  let count = 0
  for (const frame of frames) {
    if (!frame) continue
    first ??= frame.timestamp
    last = frame.timestamp
    count += 1
    const pose = normalizePoseFrame(smoother.push(frame), aspect)
    if (!pose) continue
    const s = controller.update({ courseState: 'ACTIVE', framingValid: true, pose })
    if (s.triggered === 'confused' || s.triggered === 'tired' || s.triggered === 'pause') {
      triggers[s.triggered] += 1
      events.push({ kind: s.triggered, t: frame.timestamp })
    }
  }
  return { seconds: first === undefined ? 0 : (last - first) / 1000, frames: count, triggers, events }
}

/** 合成训练动作（与 fixture=synthetic 相同的生成器），30 fps */
export function exerciseFrames(id: ExerciseId, seconds: number, coachFixture?: string): PoseFrame[] {
  return Array.from({ length: Math.round(seconds * 30) }, (_, i) => {
    const t = Math.round(i * 1000 / 30)
    return { ...createExerciseDemoPoseFrame(id, t, coachFixture), timestamp: t }
  })
}

/** 确定性的伪随机数（mulberry32），检查可复现 */
export function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function gaussian(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(2 * Math.PI * rand())
}

/** 把一个静止姿势保持若干秒（带少量抖动），30 fps */
export function holdFrames(base: PoseFrame, seconds: number, seed: number, jitter = 0.002, start = 0): PoseFrame[] {
  const rand = random(seed)
  return Array.from({ length: Math.round(seconds * 30) }, (_, i) => ({
    ...base,
    timestamp: start + Math.round(i * 1000 / 30),
    landmarks: base.landmarks.map(p => ({ ...p, x: p.x + gaussian(rand) * jitter, y: p.y + gaussian(rand) * jitter })),
  }))
}

/** 仓库里六个教练关键姿势（public/assets/coach-*.pose.json）转成一帧 */
export function coachPoseFrame(json: { image: { width: number; height: number }; landmarks: Record<string, { x: number; y: number; z?: number; visibility?: number }> }): { frame: PoseFrame; aspect: number } {
  const landmarks: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.3, presence: 0.3 }))
  for (const [name, index] of Object.entries(LANDMARK_INDEX)) {
    const p = json.landmarks[name]
    if (p) landmarks[index] = { x: p.x, y: p.y, z: p.z ?? 0, visibility: p.visibility ?? 1, presence: p.visibility ?? 1 }
  }
  return { frame: { timestamp: 0, landmarks, confidence: 0.97 }, aspect: json.image.width / json.image.height }
}

/** 套路标准轨迹（schemaVersion 2）：[t 秒, 置信度%, x‰, y‰, 可见度%, …]；[t, 0] = 没有姿态 */
export function decodeRoutineTrack(track: { frames: number[][] }): Array<PoseFrame | null> {
  return track.frames.map(f => {
    if (f.length < 2 + 33 * 3) return null
    const landmarks = Array.from({ length: 33 }, (_, i) => {
      const v = f[4 + i * 3] / 100
      return { x: f[2 + i * 3] / 1000, y: f[3 + i * 3] / 1000, z: 0, visibility: v, presence: v }
    })
    return { timestamp: Math.round(f[0] * 1000), landmarks, confidence: f[1] / 100 }
  })
}

/** 本机录制：{ w, h, fps, frames: [[t 毫秒, [[x, y, z, 可见度], …33]]] } */
export function decodeLocalRecording(rec: { frames: Array<[number, number[][] | null]> }): Array<PoseFrame | null> {
  return rec.frames.map(([t, points]) => points && points.length === 33 ? {
    timestamp: t,
    landmarks: points.map(([x, y, z, v]) => ({ x, y, z, visibility: v, presence: v })),
    confidence: Math.min(...[11, 12, 23, 24].map(i => points[i][3])),
  } : null)
}

/** 识别检查：随机位置、远近、画面比例、左右镜像、抖动下，保持手势 3 秒（前面 1 秒自然站立） */
export interface PositiveCase { gesture: DemoGesture; expected: GestureAction | undefined; triggered: GestureAction[]; latencyMs?: number }
export function positiveCases(n: number, seed: number): PositiveCase[] {
  const rand = random(seed)
  const kinds: Array<{ gesture: DemoGesture; expected: GestureAction | undefined }> = [
    { gesture: 'confused', expected: 'confused' }, { gesture: 'tired', expected: 'tired' },
    { gesture: 'start', expected: undefined }, { gesture: 'none', expected: undefined },
  ]
  const cases: PositiveCase[] = []
  for (let i = 0; i < n; i += 1) {
    const { gesture, expected } = kinds[i % kinds.length]
    const exercise = EXERCISES[Math.floor(rand() * EXERCISES.length)]
    const base = createExerciseDemoPoseFrame(exercise, 0)
    const scale = 0.7 + rand() * 0.6
    const dx = (rand() - 0.5) * 0.3
    const mirror = rand() < 0.5
    const aspect = rand() < 0.5 ? 16 / 9 : 4 / 3
    const squeeze = aspect === 4 / 3 ? (16 / 9) / (4 / 3) : 1
    const place = (frame: PoseFrame): PoseFrame => ({
      ...frame,
      landmarks: frame.landmarks.map(p => {
        const x0 = mirror ? 1 - p.x : p.x
        return { ...p, x: 0.5 + ((x0 - 0.5) * scale + dx) * squeeze, y: 0.55 + (p.y - 0.55) * scale }
      }),
    })
    const standing = holdFrames(place(createGestureDemoPoseFrame(0, 'none', base)), 1, seed * 7919 + i, 0.004)
    const held = holdFrames(place(createGestureDemoPoseFrame(0, gesture, base)), 3, seed * 104729 + i, 0.004, 1000)
    const result = runStream([...standing, ...held], aspect)
    const triggered = result.events.map(e => e.kind)
    const hit = result.events.find(e => e.kind === expected)
    cases.push({ gesture, expected, triggered, latencyMs: hit ? hit.t - 1000 : undefined })
  }
  return cases
}
