import { describe, expect, it } from 'vitest'
import { DEFAULT_ONE_EURO_CONFIG, OneEuro, OneEuroPoseFilter } from '../src/features/pose/OneEuroFilter'
import { PoseFilter } from '../src/features/pose/PoseFilter'
import { createPoseSmoother, resolvePoseEngineVersion } from '../src/features/pose/poseSmoothing'
import { angleDegrees3d, bodyYawDegrees } from '../src/features/motion/geometry'
import type { PoseFrame, PoseLandmark } from '../src/features/pose/types'

const FRAME_MS = 1000 / 30

function lm(x: number, y: number, z = 0, visibility = 1): PoseLandmark {
  return { x, y, z, visibility, presence: 1 }
}

/** 33 个点：一个随 x 平移的人体框（尺寸约 0.4），第 0 点就是被观察的点 */
function frame(timestamp: number, x: number, world?: number): PoseFrame {
  const landmarks = Array.from({ length: 33 }, (_, index) => lm(x + (index % 2 === 0 ? 0 : 0.4), 0.3 + (index % 3) * 0.2))
  landmarks[0] = lm(x, 0.5)
  const result: PoseFrame = { timestamp, landmarks, confidence: 1 }
  if (world !== undefined) return { ...result, worldLandmarks: Array.from({ length: 33 }, () => lm(world, -0.4, 0.1)) }
  return result
}

/** 固定种子的伪随机噪声，保证测试可重复 */
function noise(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296 - 0.5
  }
}

describe('OneEuro scalar filter', () => {
  it('passes the first sample through and converges on a held value', () => {
    const filter = new OneEuro({ minCutoff: 1, beta: 0, dCutoff: 1 })
    expect(filter.filter(5, 0)).toBe(5)
    let value = 0
    for (let i = 0; i < 120; i += 1) value = filter.filter(6, FRAME_MS / 1000)
    expect(value).toBeCloseTo(6, 3)
  })

  it('follows faster when the signal moves faster (speed-adaptive cutoff)', () => {
    const slow = new OneEuro({ minCutoff: 1, beta: 0, dCutoff: 1 })
    const adaptive = new OneEuro({ minCutoff: 1, beta: 2, dCutoff: 1 })
    let a = 0
    let b = 0
    for (let i = 0; i <= 10; i += 1) {
      a = slow.filter(i * 0.1, FRAME_MS / 1000)
      b = adaptive.filter(i * 0.1, FRAME_MS / 1000)
    }
    expect(1 - b).toBeLessThan(1 - a)
  })
})

describe('OneEuroPoseFilter', () => {
  it('is steadier than the old median+EMA filter on a still, noisy point', () => {
    const random = noise(7)
    const oneEuro = new OneEuroPoseFilter()
    const legacy = new PoseFilter()
    const jitter = { oneEuro: 0, legacy: 0 }
    let previous: { oneEuro?: number; legacy?: number } = {}
    for (let i = 0; i < 150; i += 1) {
      const input = frame(i * FRAME_MS, 0.3 + random() * 0.004)
      const a = oneEuro.push(input).landmarks[0].x
      const b = legacy.push(input).landmarks[0].x
      if (i > 30 && previous.oneEuro !== undefined && previous.legacy !== undefined) {
        jitter.oneEuro += (a - previous.oneEuro) ** 2
        jitter.legacy += (b - previous.legacy) ** 2
      }
      previous = { oneEuro: a, legacy: b }
    }
    expect(jitter.oneEuro).toBeLessThan(jitter.legacy)
  })

  it('lags a steady movement by less than the old filter', () => {
    const oneEuro = new OneEuroPoseFilter()
    const legacy = new PoseFilter()
    let a = 0
    let b = 0
    const speed = 0.6 // 画面宽度/秒
    for (let i = 0; i < 30; i += 1) {
      const input = frame(i * FRAME_MS, 0.1 + speed * i * FRAME_MS / 1000)
      a = oneEuro.push(input).landmarks[0].x
      b = legacy.push(input).landmarks[0].x
    }
    const truth = 0.1 + speed * 29 * FRAME_MS / 1000
    const lagMs = (value: number) => (truth - value) / speed * 1000
    expect(lagMs(a)).toBeLessThan(lagMs(b) * 0.7)
    expect(lagMs(b)).toBeGreaterThan(90)
  })

  it('holds a one-frame jump of a single point instead of following it', () => {
    const filter = new OneEuroPoseFilter()
    for (let i = 0; i < 20; i += 1) filter.push(frame(i * FRAME_MS, 0.3))
    const spike = frame(20 * FRAME_MS, 0.3)
    const landmarks = [...spike.landmarks]
    landmarks[0] = lm(0.6, 0.5)
    const held = filter.push({ ...spike, landmarks })
    expect(held.landmarks[0].x).toBeCloseTo(0.3, 3)
    const back = filter.push(frame(21 * FRAME_MS, 0.3))
    expect(back.landmarks[0].x).toBeCloseTo(0.3, 3)
  })

  it('accepts a jump that stays, after at most the hold frames', () => {
    const filter = new OneEuroPoseFilter()
    for (let i = 0; i < 20; i += 1) filter.push(frame(i * FRAME_MS, 0.3))
    let x = 0
    for (let i = 20; i < 20 + DEFAULT_ONE_EURO_CONFIG.outlierHoldFrames + 6; i += 1) {
      const moved = frame(i * FRAME_MS, 0.3)
      const landmarks = [...moved.landmarks]
      landmarks[0] = lm(0.6, 0.5)
      x = filter.push({ ...moved, landmarks }).landmarks[0].x
    }
    expect(x).toBeGreaterThan(0.55)
  })

  it('starts over after a gap instead of dragging the old position into the new one', () => {
    const filter = new OneEuroPoseFilter()
    for (let i = 0; i < 10; i += 1) filter.push(frame(i * FRAME_MS, 0.2))
    const after = filter.push(frame(10 * FRAME_MS + 2000, 0.7))
    expect(after.landmarks[0].x).toBe(0.7)
  })

  it('returns the same frame for a repeated timestamp', () => {
    const filter = new OneEuroPoseFilter()
    const first = filter.push(frame(0, 0.2))
    expect(filter.push(frame(0, 0.9))).toBe(first)
  })

  it('smooths the model 3D landmarks alongside the image ones', () => {
    const filter = new OneEuroPoseFilter()
    const random = noise(3)
    let out: PoseFrame | undefined
    for (let i = 0; i < 60; i += 1) out = filter.push(frame(i * FRAME_MS, 0.3, 0.1 + random() * 0.02))
    expect(out?.worldLandmarks).toHaveLength(33)
    expect(Math.abs((out?.worldLandmarks?.[5].x ?? 0) - 0.1)).toBeLessThan(0.006)
    expect(out?.worldLandmarks?.[5].visibility).toBeCloseTo(out?.landmarks[5].visibility ?? 0)
  })

  it('leaves worldLandmarks out when the input has none', () => {
    const out = new OneEuroPoseFilter().push(frame(0, 0.3))
    expect('worldLandmarks' in out).toBe(false)
  })
})

describe('pose engine switch', () => {
  it('defaults to v2 and returns to the old filter only on explicit request', () => {
    expect(resolvePoseEngineVersion('', null)).toBe('v2')
    expect(resolvePoseEngineVersion('?poseEngine=v1', null)).toBe('v1')
    expect(resolvePoseEngineVersion('', 'v1')).toBe('v1')
    expect(resolvePoseEngineVersion('?poseEngine=v2', 'v1')).toBe('v2')
    expect(resolvePoseEngineVersion('?poseEngine=bogus', null)).toBe('v2')
    expect(createPoseSmoother('exercise', 'v1')).toBeInstanceOf(PoseFilter)
    expect(createPoseSmoother('gesture', 'v2')).toBeInstanceOf(OneEuroPoseFilter)
  })
})

describe('3D geometry helpers', () => {
  it('measures a right angle that is foreshortened in the image', () => {
    // 手臂伸向镜头：画面里几乎看不到夹角，三维里是直角
    expect(angleDegrees3d(lm(0, 0.5, 0), lm(0, 0, 0), lm(0, 0, -0.5))).toBeCloseTo(90)
  })

  it('reports body yaw from the shoulders', () => {
    expect(bodyYawDegrees(lm(0.15, -0.45, 0), lm(-0.15, -0.45, 0))).toBeCloseTo(0)
    expect(bodyYawDegrees(lm(0.1, -0.45, 0.1), lm(-0.1, -0.45, -0.1))).toBeCloseTo(45)
  })
})
