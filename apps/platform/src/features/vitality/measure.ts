import { LANDMARK_INDEX as L, type PoseFrame } from '../pose/types'

/**
 * The three measurements of the 活力快筛, one small meter each. Pure: frames in, numbers out.
 * Points are in units of the picture height, so a distance means the same in both directions.
 */
export interface BodyPoint { x: number; y: number; seen: boolean }
export type Body = (index: number) => BodyPoint

const MIN_VISIBILITY = 0.5

export function bodyOf(frame: PoseFrame, aspect: number): Body {
  return (index) => {
    const point = frame.landmarks[index]
    return point ? { x: point.x * aspect, y: point.y, seen: point.visibility >= MIN_VISIBILITY } : { x: 0, y: 0, seen: false }
  }
}

const mid = (a: BodyPoint, b: BodyPoint): BodyPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, seen: a.seen && b.seen })
const hips = (body: Body) => mid(body(L.leftHip), body(L.rightHip))
const shoulders = (body: Body) => mid(body(L.leftShoulder), body(L.rightShoulder))
const shoulderWidth = (body: Body) => Math.max(0.03, Math.hypot(body(L.leftShoulder).x - body(L.rightShoulder).x, body(L.leftShoulder).y - body(L.rightShoulder).y))

export type Framing = 'none' | 'upper' | 'knees' | 'full'
export function framingOf(body: Body): Framing {
  if (!shoulders(body).seen || !hips(body).seen) return 'none'
  if (!body(L.leftKnee).seen || !body(L.rightKnee).seen) return 'upper'
  return body(L.leftAnkle).seen && body(L.rightAnkle).seen ? 'full' : 'knees'
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[sorted.length >> 1] ?? 0
}

class Smooth {
  private readonly recent: number[] = []
  push(value: number): number {
    this.recent.push(value)
    if (this.recent.length > 3) this.recent.shift()
    return median(this.recent)
  }
}

// ---- standing still: what "zero" is -------------------------------------------------------------------------------
export interface Standing { hipY: number; leg: number; ankleDiff: number; kneeDiff: number }

/** Remembers how the person stands. The hip height is the taller end of the last seconds, so an early squat does not spoil it. */
export class StandingGauge {
  private readonly rows: Standing[] = []
  push(body: Body): void {
    const hip = hips(body)
    if (!hip.seen) return
    const ankle = mid(body(L.leftAnkle), body(L.rightAnkle))
    const knee = mid(body(L.leftKnee), body(L.rightKnee))
    const leg = ankle.seen ? ankle.y - hip.y : knee.seen ? (knee.y - hip.y) * 2 : (hip.y - shoulders(body).y) * 1.7
    if (leg < 0.08) return
    this.rows.push({
      hipY: hip.y, leg, ankleDiff: ankle.seen ? (body(L.leftAnkle).y - body(L.rightAnkle).y) / leg : 0, kneeDiff: knee.seen ? (body(L.leftKnee).y - body(L.rightKnee).y) / leg : 0,
    })
    if (this.rows.length > 90) this.rows.shift()
  }
  read(): Standing | null {
    if (this.rows.length < 5) return null
    const sorted = this.rows.map((row) => row.hipY).sort((a, b) => a - b)
    return {
      hipY: sorted[Math.floor(sorted.length * 0.25)], leg: median(this.rows.map((row) => row.leg)),
      ankleDiff: median(this.rows.map((row) => row.ankleDiff)), kneeDiff: median(this.rows.map((row) => row.kneeDiff)),
    }
  }
}

// ---- 举手 ----------------------------------------------------------------------------------------------------------
export const REACH = Object.freeze({ target: 3, up: 112, sure: 140, down: 75, holdMs: 500, worthKeeping: 45 })

/** Degrees between the arm and hanging straight down: 180 is straight up. The elbow stands in while the hand is out of the picture. */
function armAngle(body: Body, shoulder: number, elbow: number, wrist: number): number | null {
  const from = body(shoulder)
  const to = body(wrist).seen ? body(wrist) : body(elbow)
  if (!from.seen || !to.seen) return null
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  return length < 0.01 ? null : (Math.acos(Math.max(-1, Math.min(1, (to.y - from.y) / length))) * 180) / Math.PI
}

export class ReachMeter {
  count = 0
  live = { left: 0, right: 0 }
  private readonly peaks: Array<{ left: number; right: number }> = []
  private best = { left: 0, right: 0 }
  private up = false
  private upSince = 0
  private counted = false
  private readonly smoothLeft = new Smooth()
  private readonly smoothRight = new Smooth()

  /** True on the frame that counts: at the top, where the person can feel it. */
  push(body: Body, now: number): boolean {
    const rawLeft = armAngle(body, L.leftShoulder, L.leftElbow, L.leftWrist)
    const rawRight = armAngle(body, L.rightShoulder, L.rightElbow, L.rightWrist)
    if (rawLeft === null || rawRight === null) return false
    const left = this.smoothLeft.push(rawLeft)
    const right = this.smoothRight.push(rawRight)
    this.live = { left, right }
    this.best = { left: Math.max(this.best.left, left), right: Math.max(this.best.right, right) }
    const both = Math.min(left, right)
    if (!this.up) {
      if (both > REACH.up) { this.up = true; this.upSince = now; this.counted = false; this.peaks.push({ left, right }) }
      return false
    }
    const peak = this.peaks[this.peaks.length - 1]
    peak.left = Math.max(peak.left, left)
    peak.right = Math.max(peak.right, right)
    if (both < REACH.down) this.up = false
    if (this.counted || (both < REACH.sure && now - this.upSince < REACH.holdMs)) return false
    this.counted = true
    this.count += 1
    return true
  }

  result(): { left: number; right: number } | null {
    const pick = (side: 'left' | 'right') => Math.round(this.peaks.length ? median(this.peaks.map((peak) => peak[side])) : this.best[side])
    const value = { left: pick('left'), right: pick('right') }
    return Math.max(value.left, value.right) < REACH.worthKeeping ? null : value
  }
}

// ---- 下蹲 ----------------------------------------------------------------------------------------------------------
export const SQUAT = Object.freeze({ seconds: 20, down: 0.13, up: 0.065 })

export class SquatMeter {
  reps = 0
  /** How far the hips are below standing, as a share of the leg length. */
  drop = 0
  private low = false
  private deepest = 0
  private readonly depths: number[] = []
  private readonly times: number[] = []
  private readonly smooth = new Smooth()
  private base: Standing

  constructor(base: Standing) { this.base = base }

  push(body: Body, now: number): boolean {
    const hip = hips(body)
    if (!hip.seen) return false
    const drop = this.smooth.push((hip.y - this.base.hipY) / this.base.leg)
    // Standing taller than remembered: the zero moves with the person.
    if (drop < -0.03) this.base = { ...this.base, hipY: this.base.hipY + drop * this.base.leg * 0.2 }
    this.drop = Math.max(0, drop)
    if (!this.low) {
      if (drop > SQUAT.down) { this.low = true; this.deepest = drop }
      return false
    }
    this.deepest = Math.max(this.deepest, drop)
    if (drop > SQUAT.up) return false
    this.low = false
    this.reps += 1
    this.depths.push(this.deepest)
    this.times.push(now)
    return true
  }

  result(): { reps: number; depth: number; evenness: number } {
    const gaps = this.times.slice(1).map((time, index) => time - this.times[index])
    const mean = gaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, gaps.length)
    const spread = Math.sqrt(gaps.reduce((sum, gap) => sum + (gap - mean) ** 2, 0) / Math.max(1, gaps.length))
    return {
      reps: this.reps, depth: Math.round(median(this.depths) * 100) / 100,
      evenness: gaps.length < 2 ? 0.5 : Math.round(Math.max(0, Math.min(1, 1 - spread / mean)) * 100) / 100,
    }
  }
}

// ---- 站稳 ----------------------------------------------------------------------------------------------------------
export const BALANCE = Object.freeze({ seconds: 10, lift: 0.07, kneeLift: 0.06, down: 0.035, settleMs: 250, twoFeetSway: 0.28 })
export type Stance = 'left' | 'right'

export class BalanceMeter {
  /** The current hold and the best one, in seconds. */
  seconds = 0
  best = 0
  stance: Stance | null = null
  /** Sideways drift from where the hold began, in shoulder widths (+ is to the person's left). */
  sway = 0
  readonly twoFeet: boolean
  private readonly base: Standing
  private candidate = 0
  private lost = 0
  private anchor = 0
  private on = false

  constructor(base: Standing, twoFeet = false) { this.base = base; this.twoFeet = twoFeet }

  get holding(): boolean { return this.on }

  /** Which foot carries the weight, or null with both feet on the floor. */
  private lifted(body: Body, threshold = 1): Stance | null {
    if (body(L.leftAnkle).seen && body(L.rightAnkle).seen) {
      const difference = (body(L.leftAnkle).y - body(L.rightAnkle).y) / this.base.leg - this.base.ankleDiff
      const needed = BALANCE.lift * threshold
      if (Math.abs(difference) > needed) return difference > 0 ? 'left' : 'right'
      if (Math.abs(difference) < BALANCE.down) return null
    }
    if (body(L.leftKnee).seen && body(L.rightKnee).seen) {
      const difference = (body(L.leftKnee).y - body(L.rightKnee).y) / this.base.leg - this.base.kneeDiff
      if (Math.abs(difference) > BALANCE.kneeLift * threshold) return difference > 0 ? 'left' : 'right'
    }
    return null
  }

  push(body: Body, dt: number): void {
    const hip = hips(body)
    if (!hip.seen) return
    const drift = (hip.x - this.anchor) / shoulderWidth(body)
    const stance = this.twoFeet ? (this.on && Math.abs(drift) > BALANCE.twoFeetSway ? null : 'left') : this.lifted(body, this.on ? 0.6 : 1)
    if (!this.on) {
      this.candidate = stance ? this.candidate + dt : 0
      if (!stance || this.candidate < BALANCE.settleMs) return
      this.on = true
      this.stance = stance
      this.anchor = hip.x
      this.seconds = 0
      this.lost = 0
      this.sway = 0
      return
    }
    this.sway = drift
    this.lost = stance ? 0 : this.lost + dt
    if (this.lost >= BALANCE.settleMs) { this.on = false; this.candidate = 0; return }
    this.seconds = Math.min(BALANCE.seconds, this.seconds + dt / 1000)
    this.best = Math.max(this.best, this.seconds)
  }
}
