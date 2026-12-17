import { describe, expect, it } from 'vitest'
import type { PoseLandmark } from '../src/features/pose/types'
import { bodyFrame, forecastAt, forecastFeatures, MotionForecaster, type ForecasterWeights } from '../src/features/worldModel/forecaster'
import { WM2_FORECASTER_WEIGHTS } from '../src/features/worldModel/forecasterWeights'
import { GAP_FILL_CONFIG, GapFiller } from '../src/features/worldModel/gapFill'
import { FutureSelf } from '../src/features/worldModel/futureSelf'
import type { ReferenceFrame, ReferenceTrack } from '../src/features/routines/followAlong/referenceTrack'
import type { FollowAlongMatch } from '../src/features/routines/followAlong/matcher'

const W = WM2_FORECASTER_WEIGHTS
const ASPECT = 16 / 9

/** 正对镜头站立；右手腕（16）与右肘（14）按 wrist(t) 移动，其余不动。可整体平移、缩放。 */
function body(t: number, wrist: (t: number) => { x: number; y: number }, options: { dx?: number; scale?: number; visibility?: number } = {}): PoseLandmark[] {
  const { dx = 0, scale = 1, visibility = 0.95 } = options
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.2, presence: 1 }))
  const set = (index: number, x: number, y: number) => {
    points[index] = { x: 0.5 + dx + (x - 0.5) * scale, y: 0.45 + (y - 0.45) * scale, z: 0, visibility, presence: 1 }
  }
  set(0, 0.5, 0.2)
  set(11, 0.55, 0.3); set(12, 0.45, 0.3)
  set(13, 0.57, 0.42); set(15, 0.58, 0.52)
  set(23, 0.54, 0.55); set(24, 0.46, 0.55)
  set(25, 0.54, 0.7); set(26, 0.46, 0.7)
  set(27, 0.54, 0.85); set(28, 0.46, 0.85)
  const w = wrist(t)
  set(14, (0.45 + w.x) / 2, (0.3 + w.y) / 2)
  set(16, w.x, w.y)
  return points
}

const still = () => ({ x: 0.4, y: 0.5 })
/** 右手腕向右上匀速移动：每秒 x −0.10、y −0.15（画面坐标） */
const moving = (t: number) => ({ x: 0.4 - 0.1 * t, y: 0.5 - 0.15 * t })

function feed(forecaster: MotionForecaster, seconds: number, fps: number, wrist: (t: number) => { x: number; y: number }, options?: Parameters<typeof body>[2]) {
  for (let k = 0; k <= seconds * fps; k += 1) {
    const t = k / fps
    forecaster.observe(t * 1000, body(t, wrist, options), ASPECT)
  }
}

describe('WM2 forecaster weights', () => {
  it('has one coefficient vector per group, axis and horizon, sized to the feature layout', () => {
    const size = forecastFeatures(W.lagsMs.map(() => 0), W.lagsMs.map(() => 0), W.gateSpeed, 0).length
    expect(size).toBe(2 * W.lagsMs.length + (W.gateSpeed > 0 ? W.lagsMs.length : 0) + 1)
    for (const group of Object.keys(W.groups)) {
      for (const axis of ['x', 'y'] as const) {
        expect(W.coef[group][axis]).toHaveLength(W.horizonsMs.length)
        for (const vector of W.coef[group][axis]) {
          expect(vector).toHaveLength(size)
          expect(vector.every(Number.isFinite)).toBe(true)
        }
      }
      expect(W.sigmaA[group].every((value) => value > 0)).toBe(true)
      expect(W.sigmaB[group].every((value) => value >= 0)).toBe(true)
    }
    expect(W.r90Scale.every((value) => value > 0)).toBe(true)
    expect(W.horizonsMs).toEqual([100, 200, 300, 500, 1000])
  })
})

describe('MotionForecaster', () => {
  it('waits until the history covers the longest look-back', () => {
    const forecaster = new MotionForecaster(W)
    feed(forecaster, 0.2, 30, still)
    expect(forecaster.predict(ASPECT)).toBeNull()
    feed(forecaster, 0.6, 30, still)
    expect(forecaster.predict(ASPECT)).not.toBeNull()
  })

  it('keeps a still body where it is, with a non-zero 90% radius that grows with the horizon', () => {
    const forecaster = new MotionForecaster(W)
    feed(forecaster, 1, 30, still)
    const forecast = forecaster.predict(ASPECT)!
    for (const [h] of W.horizonsMs.entries()) {
      const wrist = forecast.points[h].get(16)!
      expect(Math.abs(wrist.x - 0.4)).toBeLessThan(0.01)
      expect(Math.abs(wrist.y - 0.5)).toBeLessThan(0.01)
      expect(wrist.radius).toBeGreaterThan(0)
    }
    expect(forecast.points[4].get(16)!.radius).toBeGreaterThan(forecast.points[0].get(16)!.radius)
  })

  it('continues a steady motion in its own direction', () => {
    const forecaster = new MotionForecaster(W)
    feed(forecaster, 1, 30, moving)
    const forecast = forecaster.predict(ASPECT)!
    const now = forecast.origin.get(16)!
    for (const [h, ms] of W.horizonsMs.slice(0, 3).entries()) {
      const p = forecast.points[h].get(16)!
      const step = { x: p.x - now.x, y: p.y - now.y }
      // 方向与运动一致，距离在匀速外推的 0.4–1.6 倍之间
      const expected = { x: -0.1 * ms / 1000, y: -0.15 * ms / 1000 }
      const along = (step.x * expected.x + step.y * expected.y) / Math.hypot(expected.x, expected.y) ** 2
      expect(along).toBeGreaterThan(0.4)
      expect(along).toBeLessThan(1.6)
    }
  })

  it('does not depend on camera frame rate', () => {
    const a = new MotionForecaster(W)
    const b = new MotionForecaster(W)
    feed(a, 1, 30, moving)
    feed(b, 1, 15, moving)
    const pa = a.predict(ASPECT)!.points[2].get(16)!
    const pb = b.predict(ASPECT)!.points[2].get(16)!
    expect(Math.hypot(pa.x - pb.x, pa.y - pb.y)).toBeLessThan(0.003)
  })

  it('moves with the body when the whole person shifts, and scales with distance to the camera', () => {
    const base = new MotionForecaster(W)
    const shifted = new MotionForecaster(W)
    const far = new MotionForecaster(W)
    feed(base, 1, 30, moving)
    feed(shifted, 1, 30, moving, { dx: 0.1 })
    feed(far, 1, 30, moving, { scale: 0.5 })
    const h = 2
    const p = base.predict(ASPECT)!
    const q = shifted.predict(ASPECT)!
    const r = far.predict(ASPECT)!
    const step = (f: typeof p) => ({ x: f.points[h].get(16)!.x - f.origin.get(16)!.x, y: f.points[h].get(16)!.y - f.origin.get(16)!.y })
    expect(step(q).x).toBeCloseTo(step(p).x, 6)
    expect(step(q).y).toBeCloseTo(step(p).y, 6)
    // 人远了：画面上的运动和身体都缩小一半，预测的位移也缩小一半
    expect(step(r).x).toBeCloseTo(step(p).x * 0.5, 3)
    expect(step(r).y).toBeCloseTo(step(p).y * 0.5, 3)
    expect(r.points[h].get(16)!.radius).toBeCloseTo(p.points[h].get(16)!.radius * 0.5, 3)
  })

  it('restarts after a long frame gap and skips joints it cannot see', () => {
    const forecaster = new MotionForecaster(W)
    feed(forecaster, 1, 30, still)
    forecaster.observe(1400, body(1.4, still), ASPECT)
    expect(forecaster.predict(ASPECT)).toBeNull()
    forecaster.reset()
    feed(forecaster, 1, 30, still, { visibility: 0.95 })
    const hidden = body(1.05, still)
    hidden[16] = { ...hidden[16], visibility: 0.1 }
    forecaster.observe(1050, hidden, ASPECT)
    const forecast = forecaster.predict(ASPECT)!
    expect(forecast.points[0].has(16)).toBe(false)
    expect(forecast.points[0].has(15)).toBe(true)
  })

  it('falls back to shoulder width for scale when the hips are out of view', () => {
    const points = new Map([
      [11, { x: 0.55 * ASPECT, y: 0.3, visibility: 0.9 }], [12, { x: 0.45 * ASPECT, y: 0.3, visibility: 0.9 }],
    ])
    const frame = bodyFrame(points, W.shoulderToTorso)!
    expect(frame.scale).toBeCloseTo(0.1 * ASPECT * W.shoulderToTorso, 6)
  })

  it('interpolates between horizons, starting from the current position', () => {
    const forecaster = new MotionForecaster(W)
    feed(forecaster, 1, 30, moving)
    const forecast = forecaster.predict(ASPECT)!
    const origin = forecast.origin.get(16)!
    expect(forecastAt(forecast, 0, 16)).toMatchObject({ x: origin.x, y: origin.y, radius: 0 })
    const p50 = forecastAt(forecast, 50, 16)!
    const p100 = forecast.points[0].get(16)!
    expect(p50.x).toBeCloseTo((origin.x + p100.x) / 2, 9)
    const p150 = forecastAt(forecast, 150, 16)!
    expect(p150.y).toBeCloseTo((p100.y + forecast.points[1].get(16)!.y) / 2, 9)
    expect(forecastAt(forecast, 3000, 16)).toEqual(forecast.points[4].get(16))
  })
})

describe('GapFiller', () => {
  it('fills a briefly hidden wrist along its motion, for display only, and stops after maxGapMs', () => {
    const filler = new GapFiller(W)
    for (let k = 0; k <= 30; k += 1) filler.push(k * 1000 / 30, body(k / 30, moving), ASPECT)
    const lastSeen = moving(1)
    const filled: Array<{ at: number; point: PoseLandmark }> = []
    let notFilledAt: number | undefined
    for (let k = 31; k <= 45; k += 1) {
      const t = k / 30
      const frame = body(t, moving)
      frame[16] = { ...frame[16], visibility: 0.1 }
      const result = filler.push(t * 1000, frame, ASPECT)
      if (result.filled.has(16)) filled.push({ at: t, point: result.landmarks![16] })
      else notFilledAt ??= t
      // 看得清的点原样保留
      expect(result.landmarks![15]).toEqual(frame[15])
    }
    expect(filled.length).toBeGreaterThan(5)
    for (const { at, point } of filled) {
      expect(point.visibility).toBe(GAP_FILL_CONFIG.filledVisibility)
      const truth = moving(at)
      // 比“停在最后看清的位置”更接近真实位置
      expect(Math.hypot(point.x - truth.x, point.y - truth.y)).toBeLessThan(Math.hypot(lastSeen.x - truth.x, lastSeen.y - truth.y))
    }
    expect(notFilledAt! * 1000 - 1000).toBeGreaterThan(GAP_FILL_CONFIG.maxGapMs - 40)
  })

  it('fills a whole missing frame for a short time and leaves the rest invisible', () => {
    const filler = new GapFiller(W)
    for (let k = 0; k <= 30; k += 1) filler.push(k * 1000 / 30, body(k / 30, moving), ASPECT)
    const result = filler.push(1100, null, ASPECT)
    expect(result.filled.has(16)).toBe(true)
    expect(result.landmarks![16].visibility).toBe(GAP_FILL_CONFIG.filledVisibility)
    expect(result.landmarks![5].visibility).toBe(0)
    expect(filler.push(1500, null, ASPECT)).toEqual({ landmarks: null, filled: new Set() })
  })
})

describe('FutureSelf with the WM2 forecaster', () => {
  const track: ReferenceTrack = (() => {
    const frames: ReferenceFrame[] = []
    for (let index = 0; index <= 200; index += 1) {
      const t = index / 10
      frames.push({ t, confidence: 0.95, landmarks: body(t, still).map(({ x, y, visibility }) => ({ x, y, visibility })) })
    }
    return { asset: 'test', duration: 20, fps: 10, width: 640, height: 360, frames }
  })()
  const match = (videoTime: number): FollowAlongMatch => ({
    status: 'in_sync', similarity: 0.9, timingOffsetMs: 0, matchedAt: videoTime, videoTime,
    regionScores: { arms: 0.9, torso: 0.9, legs: 0.9 }, mirrored: false,
  })

  it('uses the learned forecast for its own-motion term once the history is long enough', () => {
    const v1 = new FutureSelf()
    const v2 = new FutureSelf({ forecaster: W })
    let a = null
    let b = null
    for (let ms = 0; ms <= 2000; ms += 33) {
      const t = ms / 1000
      if (ms % 99 === 0) { v1.observeMatch(ms, match(t)); v2.observeMatch(ms, match(t)) }
      const input = { now: ms, track, landmarks: body(t, moving), aspect: 640 / 360, mirrored: false, fallbackTempo: 1 }
      a = v1.predict(input)
      b = v2.predict(input)
    }
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(b!.points.get(16)).not.toEqual(a!.points.get(16))
    expect(b!.points.get(11)!.x).toBeCloseTo(a!.points.get(11)!.x, 2)
  })
})
