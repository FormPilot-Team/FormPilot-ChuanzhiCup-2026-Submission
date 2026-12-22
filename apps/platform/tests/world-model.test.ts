import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import type { PoseLandmark } from '../src/features/pose/types'
import type { FollowAlongMatch } from '../src/features/routines/followAlong/matcher'
import type { ReferenceFrame, ReferenceTrack } from '../src/features/routines/followAlong/referenceTrack'
import { DEMO_PACER_CONFIG, DemoPacer } from '../src/features/worldModel/demoPacer'
import { FutureSelf } from '../src/features/worldModel/futureSelf'
import { PaceLog } from '../src/features/worldModel/paceLog'
import { isFutureSelfPreferred, resolveWorldModelFlags } from '../src/features/worldModel/preferences'
import { buildRoutineReport } from '../src/features/routines/report/routineReport'
import { isRoutineSessionRecord } from '../src/features/routines/session/types'
import { routineRecord } from './helpers/routineFixtures'
import { PhaseTracker } from '../src/features/worldModel/phase'
import { ReferenceFutureModel, referencePoseAt } from '../src/features/worldModel/referenceFuture'
import { mediaPipeWorldToSiMLPe, SiMLPeRuntime, type SiMLPeModelInfo } from '../src/features/worldModel/simlpe'

/** 站立的人，右前臂（12-14-16）随参考时间 t 抬起：角度 = 90°·sin(t) 的正部 */
function standingPose(t: number, armLift = 1): Array<{ x: number; y: number; visibility: number }> {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.95 }))
  const set = (index: number, x: number, y: number) => { points[index] = { x, y, visibility: 0.95 } }
  set(0, 0.5, 0.2)
  set(11, 0.56, 0.3); set(12, 0.44, 0.3)
  set(23, 0.54, 0.55); set(24, 0.46, 0.55)
  set(25, 0.54, 0.7); set(26, 0.46, 0.7)
  set(27, 0.54, 0.85); set(28, 0.46, 0.85)
  set(13, 0.58, 0.42); set(15, 0.59, 0.52)
  const angle = Math.max(0, Math.sin(t)) * (Math.PI / 2) * armLift
  set(14, 0.44 - Math.sin(angle) * 0.1, 0.3 + Math.cos(angle) * 0.1)
  set(16, 0.44 - Math.sin(angle) * 0.2, 0.3 + Math.cos(angle) * 0.2)
  return points
}

function makeTrack(seconds = 20, fps = 10): ReferenceTrack {
  const frames: ReferenceFrame[] = []
  for (let index = 0; index <= seconds * fps; index += 1) {
    const t = index / fps
    frames.push({ t, confidence: 0.95, landmarks: standingPose(t) })
  }
  return { asset: 'test', duration: seconds, fps, width: 640, height: 360, frames }
}

function asLandmarks(points: ReadonlyArray<{ x: number; y: number; visibility: number }>): PoseLandmark[] {
  return points.map((point) => ({ x: point.x, y: point.y, z: 0, visibility: point.visibility, presence: 1 }))
}

function match(videoTime: number, timingOffsetMs: number, status: FollowAlongMatch['status'] = 'in_sync'): FollowAlongMatch {
  return {
    status, similarity: 0.9, timingOffsetMs, matchedAt: videoTime + timingOffsetMs / 1000, videoTime,
    regionScores: { arms: 0.9, torso: 0.9, legs: 0.9 }, mirrored: false,
  }
}

describe('PhaseTracker', () => {
  it('estimates the user tempo from observed matches only', () => {
    const tracker = new PhaseTracker()
    for (let ms = 0; ms <= 2000; ms += 100) {
      // 用户以 0.8 倍速做，视频 1 倍速：时间差越来越大
      const video = 10 + ms / 1000
      const user = 10 + 0.8 * ms / 1000
      tracker.observe(ms, match(video, (user - video) * 1000))
      if (ms % 300 === 0) tracker.observe(ms + 1, match(video, 5000, 'mismatch'))
    }
    const estimate = tracker.estimate(2000)
    expect(estimate?.tempo).toBeCloseTo(0.8, 2)
    expect(estimate?.phase).toBeCloseTo(11.6, 2)
  })

  it('returns nothing once observations are stale, and restarts after a jump', () => {
    const tracker = new PhaseTracker()
    for (let ms = 0; ms <= 1000; ms += 100) tracker.observe(ms, match(5 + ms / 1000, 0))
    expect(tracker.estimate(1000)).not.toBeNull()
    expect(tracker.estimate(3000)).toBeNull()
    tracker.observe(1100, match(60, 0))
    expect(tracker.estimate(1100, 1)?.phase).toBeCloseTo(60, 5)
  })
})

describe('DemoPacer', () => {
  it('keeps normal speed while the user follows at the natural lag', () => {
    const pacer = new DemoPacer()
    let pace = pacer.update(0, match(0, -400))
    for (let ms = 100; ms <= 10_000; ms += 100) pace = pacer.update(ms, match(ms / 1000, -400 + Math.sin(ms / 700) * 500))
    expect(pace.rate).toBeCloseTo(1, 5)
    expect(pace.state).toBe('steady')
  })

  it('slows down smoothly for a user who falls behind, never pausing the video', () => {
    const pacer = new DemoPacer()
    const rates: number[] = []
    for (let ms = 0; ms <= 20_000; ms += 100) rates.push(pacer.update(ms, match(ms / 1000, -3000)).rate)
    expect(Math.min(...rates)).toBeGreaterThanOrEqual(DEMO_PACER_CONFIG.minRate)
    expect(rates.at(-1)).toBeLessThan(0.8)
    expect(pacer.current().state).toBe('waiting')
    for (let index = 1; index < rates.length; index += 1) {
      expect(Math.abs(rates[index] - rates[index - 1])).toBeLessThanOrEqual(DEMO_PACER_CONFIG.slewPerSecond * 0.1 + 1e-9)
    }
  })

  it('ignores mismatch and returns to normal speed without usable matches', () => {
    const pacer = new DemoPacer()
    for (let ms = 0; ms <= 5000; ms += 100) pacer.update(ms, match(ms / 1000, -3000))
    const slowed = pacer.current().rate
    expect(slowed).toBeLessThan(1)
    for (let ms = 5100; ms <= 30_000; ms += 100) pacer.update(ms, match(ms / 1000, -9000, 'mismatch'))
    expect(pacer.current().rate).toBeGreaterThan(slowed + 0.1)
    for (let ms = 30_100; ms <= 90_000; ms += 100) pacer.update(ms)
    expect(pacer.current().rate).toBeGreaterThan(0.95)
  })
})

describe('reference-conditioned future', () => {
  const track = makeTrack()

  it('interpolates the reference between frames and mirrors it', () => {
    const between = referencePoseAt(track, 1.05)
    const a = referencePoseAt(track, 1.0)
    const b = referencePoseAt(track, 1.1)
    expect(between?.get(16)?.x).toBeCloseTo(((a?.get(16)?.x ?? 0) + (b?.get(16)?.x ?? 0)) / 2, 6)
    const mirrored = referencePoseAt(track, 1.0, true)
    // 镜像后右手腕变成左手腕，绕躯干中心翻转
    expect(mirrored?.get(15)?.y).toBeCloseTo(a?.get(16)?.y ?? 0, 6)
  })

  it('follows the reference at the user tempo, keeping the user position and size', () => {
    const model = new ReferenceFutureModel()
    // 用户 = 标准动作平移、缩小到 0.8
    const user = asLandmarks(standingPose(3).map((point) => ({ ...point, x: 0.3 + (point.x - 0.5) * 0.8, y: 0.6 + (point.y - 0.5) * 0.8 })))
    const [future] = model.predict({ track, phase: 3, tempo: 0.5, mirrored: false, user, aspect: 16 / 9 }, [1000]) ?? []
    expect(future.phase).toBeCloseTo(3.5, 6)
    const expected = standingPose(3.5)[16]
    expect(future.points.get(16)?.x).toBeCloseTo(0.3 + (expected.x - 0.5) * 0.8, 3)
    expect(future.points.get(16)?.y).toBeCloseTo(0.6 + (expected.y - 0.5) * 0.8, 3)
  })

  it('carries the personal offset forward, fading slowly', () => {
    const model = new ReferenceFutureModel()
    const base = standingPose(2)
    const user = asLandmarks(base.map((point, index) => index === 16 ? { ...point, y: point.y + 0.05 } : point))
    const [soon, later] = model.predict({ track, phase: 2, tempo: 1, mirrored: false, user, aspect: 16 / 9 }, [200, 2000]) ?? []
    const offsetSoon = (soon.points.get(16)?.y ?? 0) - standingPose(2.2)[16].y
    const offsetLater = (later.points.get(16)?.y ?? 0) - standingPose(4)[16].y
    expect(offsetSoon).toBeGreaterThan(0.04)
    expect(offsetLater).toBeGreaterThan(0.02)
    expect(offsetLater).toBeLessThan(offsetSoon)
  })
})

describe('FutureSelf', () => {
  const track = makeTrack()

  it('shows nothing until real matches place the user on the reference', () => {
    const future = new FutureSelf()
    const input = { now: 0, track, landmarks: asLandmarks(standingPose(2)), aspect: 16 / 9, mirrored: false, fallbackTempo: 1 }
    expect(future.predict(input)).toBeNull()
    future.observeMatch(0, match(2, 0))
    const view = future.predict(input)
    expect(view?.aheadMs).toBe(1000)
    expect(view?.points.size).toBeGreaterThan(10)
    expect(view?.risks).toEqual([])
  })

  it('warns about a region only after the risk persists, and never on the first frame', () => {
    const future = new FutureSelf()
    // 用户一直深蹲、标准动作站立：个人偏差带到 1 秒后，腿部与标准动作对不上（当前比对的腿部得分仍按“正常”给出）
    const squat = (t: number) => asLandmarks(standingPose(t).map((point, index) => (
      index === 25 || index === 26 ? { ...point, x: point.x + (index === 25 ? 0.12 : -0.12), y: point.y - 0.1 }
        : index === 27 || index === 28 ? { ...point, y: point.y - 0.05 } : point)))
    const risks: Array<ReadonlyArray<string>> = []
    for (let ms = 0; ms <= 1000; ms += 100) {
      const t = 2 + ms / 1000
      future.observeMatch(ms, match(t, 0))
      risks.push(future.predict({ now: ms, track, landmarks: squat(t), aspect: 16 / 9, mirrored: false, fallbackTempo: 1 })?.risks ?? [])
    }
    expect(risks[0]).toEqual([])
    expect(risks[2]).toEqual([])
    expect(risks.at(-1)).toContain('legs')
    expect(risks.at(-1)).not.toContain('arms')
  })
})

describe('siMLPe port', () => {
  const poseverse = resolve(__dirname, '../../poseverse/js')
  const available = existsSync(resolve(poseverse, 'simlpe-h36m-weights.js'))

  it.skipIf(!available)('matches the Poseverse runtime on the same input', async () => {
    const weightsModule = await import(/* @vite-ignore */ pathToFileURL(resolve(poseverse, 'simlpe-h36m-weights.js')).href) as { SIMLPE_MODEL_INFO: SiMLPeModelInfo; SIMLPE_WEIGHTS_BASE64: string }
    const reference = await import(/* @vite-ignore */ pathToFileURL(resolve(poseverse, 'motion-prediction.js')).href) as { SiMLPeRuntime: new (info: unknown, weights: string) => { predict(motion: Float32Array): { motion: Float32Array } } }
    const bytes = Buffer.from(weightsModule.SIMLPE_WEIGHTS_BASE64, 'base64')
    const weights = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
    const ours = new SiMLPeRuntime(weightsModule.SIMLPE_MODEL_INFO, weights)
    const theirs = new reference.SiMLPeRuntime(weightsModule.SIMLPE_MODEL_INFO, weightsModule.SIMLPE_WEIGHTS_BASE64)
    const motion = new Float32Array(50 * 66)
    for (let index = 0; index < motion.length; index += 1) motion[index] = Math.sin(index * 0.37) * 0.4 + (index % 66) * 0.01
    const a = ours.predict(motion)
    const b = theirs.predict(motion).motion
    expect(a.length).toBe(b.length)
    let maxDiff = 0
    for (let index = 0; index < a.length; index += 1) maxDiff = Math.max(maxDiff, Math.abs(a[index] - b[index]))
    expect(maxDiff).toBeLessThan(1e-5)
  })

  it('maps MediaPipe world landmarks to hip-centred, y-up siMLPe joints', () => {
    const world: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.9, presence: 1 }))
    world[0] = { x: 0, y: -0.6, z: -0.1, visibility: 0.9, presence: 1 }
    world[11] = { x: 0.18, y: -0.5, z: 0, visibility: 0.9, presence: 1 }
    world[12] = { x: -0.18, y: -0.5, z: 0, visibility: 0.9, presence: 1 }
    world[23] = { x: 0.1, y: 0, z: 0, visibility: 0.9, presence: 1 }
    world[24] = { x: -0.1, y: 0, z: 0, visibility: 0.9, presence: 1 }
    const vector = mediaPipeWorldToSiMLPe(world)
    expect(vector).not.toBeNull()
    // 第 10 个关节是头（鼻）：y 翻转为向上，z 翻转为朝向镜头
    expect(vector?.[10 * 3 + 1]).toBeCloseTo(0.6, 6)
    expect(vector?.[10 * 3 + 2]).toBeCloseTo(0.1, 6)
    world[11] = { ...world[11], visibility: 0.1 }
    expect(mediaPipeWorldToSiMLPe(world)).toBeNull()
  })
})

describe('world model switches', () => {
  const base = { search: '', fast: false, synthetic: false, futurePreferred: false }

  it('keeps both on by default, and 未来的我 off once it is switched off', () => {
    expect(isFutureSelfPreferred()).toBe(true)
    expect(resolveWorldModelFlags(base)).toEqual({ pace: true, future: false })
    vi.stubGlobal('window', { localStorage: { getItem: () => '0' } })
    expect(isFutureSelfPreferred()).toBe(false)
    vi.unstubAllGlobals()
  })

  it('turns 未来的我 on from settings, and lets the link override both ways', () => {
    expect(resolveWorldModelFlags({ ...base, futurePreferred: true })).toEqual({ pace: true, future: true })
    expect(resolveWorldModelFlags({ ...base, futurePreferred: true, search: '?future=0' }).future).toBe(false)
    expect(resolveWorldModelFlags({ ...base, search: '?future=1&pace=0' })).toEqual({ pace: false, future: true })
  })

  it('disables both in fast mode and only opens them by link in synthetic tests', () => {
    expect(resolveWorldModelFlags({ ...base, fast: true, futurePreferred: true, search: '?future=1' })).toEqual({ pace: false, future: false })
    expect(resolveWorldModelFlags({ ...base, synthetic: true, futurePreferred: true })).toEqual({ pace: false, future: false })
    expect(resolveWorldModelFlags({ ...base, synthetic: true, search: '?pace=1&future=1' })).toEqual({ pace: true, future: true })
  })
})

describe('PaceLog', () => {
  const steady = { rate: 1, state: 'steady' as const }
  const waiting = (rate: number) => ({ rate, state: 'waiting' as const })

  it('counts each slowdown once and sums only the slowed time', () => {
    const log = new PaceLog()
    let now = 0
    const run = (ms: number, pace: Parameters<PaceLog['observe']>[1]) => {
      for (const end = now + ms; now < end; now += 100) log.observe(now, pace)
    }
    expect(log.snapshot()).toBeUndefined()
    run(1000, steady)
    run(3000, waiting(0.8))
    run(5000, steady)
    run(2000, waiting(0.7))
    run(1000, steady)
    const snapshot = log.snapshot()!
    expect(snapshot.slowdowns).toBe(2)
    expect(snapshot.slowedMs).toBeGreaterThanOrEqual(4700)
    expect(snapshot.slowedMs).toBeLessThanOrEqual(5000)
    expect(snapshot.minRate).toBe(0.7)
  })

  it('merges brief recoveries and ignores pauses', () => {
    const log = new PaceLog()
    log.observe(0, waiting(0.85))
    log.observe(100, waiting(0.85))
    log.observe(200, steady)
    log.observe(1200, waiting(0.85))
    log.observe(1300, undefined)
    log.observe(60_000, waiting(0.85))
    log.observe(60_100, waiting(0.85))
    expect(log.snapshot()).toEqual({ slowdowns: 2, slowedMs: 200, minRate: 0.85 })
  })
})

describe('pacing in the routine report', () => {
  it('states how often and how long the demonstration was slowed', () => {
    const record = { ...routineRecord(), pacing: { slowdowns: 3, slowedMs: 41_600, minRate: 0.68 } }
    expect(isRoutineSessionRecord(record)).toBe(true)
    const report = buildRoutineReport(record)!
    expect(report.pacing).toMatchObject({ slowdowns: 3, slowedSeconds: 42, minRate: 0.7 })
    expect(report.pacing!.text).toBe('示范放慢过 3 次，共 42 秒等你跟上（最慢 0.7×）。')
    expect(report.notes.some((note) => note.startsWith('示范放慢过 3 次，共 42 秒'))).toBe(true)
  })

  it('says nothing for sessions without slowdowns, and rejects broken pacing data', () => {
    expect('pacing' in buildRoutineReport(routineRecord())!).toBe(false)
    expect(isRoutineSessionRecord({ ...routineRecord(), pacing: { slowdowns: -1, slowedMs: 0, minRate: 1 } })).toBe(false)
  })
})
