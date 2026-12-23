/** What the coach on the lesson pages is doing. Everything is optional; nothing given = looking ahead at ease. Sides are screen sides, like a mirror. */
export interface CoachPose {
  /** Degrees. + turns to the right of the screen, + tilts to the right of the screen, − looks down. */
  turn?: number
  tilt?: number
  nod?: number
  /** Shoulders lifted, 0–1. */
  shrug?: number
  /** Breath, 0 (out) – 1 (in). */
  breath?: number
  /** Eyes closed in a smile, 0–1. */
  calm?: number
}

/** Ease in and out, for movements that begin and end at rest. */
export function ease(t: number): number { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v) }

/** 0 → 1 → 0 within one period: rise, hold, return, rest (shares of the period). */
export function pulse(time: number, period: number, rise = 0.32, hold = 0.18, fall = 0.32): number {
  const t = (((time % period) + period) % period) / period
  if (t < rise) return ease(t / rise)
  if (t < rise + hold) return 1
  if (t < rise + hold + fall) return 1 - ease((t - rise - hold) / fall)
  return 0
}

/** Looking ahead at ease, breathing. */
export function atEase(time: number): CoachPose { return { breath: 0.5 - 0.5 * Math.cos(time / 700) } }

/** The movements there are pictures for, and the angle the last picture of each one stands for. */
export const FULL_MOVE = { left: 44, right: 44, down: 28, tiltLeft: 25, tiltRight: 25, shrug: 1 } as const
export type HeadMove = keyof typeof FULL_MOVE

/** A pose as "this movement, this far". Of several movements the one that has gone furthest counts. */
export function headMove(pose: CoachPose): { move: HeadMove; share: number } {
  const { turn = 0, tilt = 0, nod = 0, shrug = 0 } = pose
  const asked: Array<[HeadMove, number]> = [
    [turn < 0 ? 'left' : 'right', Math.abs(turn)], [tilt < 0 ? 'tiltLeft' : 'tiltRight', Math.abs(tilt)], ['down', Math.max(0, -nod)], ['shrug', Math.max(0, shrug)],
  ]
  let best: { move: HeadMove; share: number } = { move: 'left', share: 0 }
  for (const [move, amount] of asked) {
    const share = Math.min(1, amount / FULL_MOVE[move])
    if (share > best.share) best = { move, share }
  }
  return best
}

export interface CoachLook { move: HeadMove; share: number; breath: number; calm: number }

/**
 * Lets every new movement grow out of the last one. The head makes one movement at a time and always comes back to looking
 * ahead before it starts another, the way a coach shows it.
 */
export class PoseFollower {
  private look: CoachLook = { move: 'left', share: 0, breath: 0, calm: 0 }
  private last?: number

  follow(target: CoachPose, time: number, softness = 130): CoachLook {
    const passed = this.last === undefined ? Infinity : Math.max(0, Math.min(200, time - this.last))
    this.last = time
    const part = 1 - Math.exp(-passed / softness)
    const asked = headMove(target)
    const now = this.look
    const same = asked.move === now.move
    now.share += ((same ? asked.share : 0) - now.share) * (same ? part : 1 - Math.exp(-passed / (softness * 0.8)))
    if (!same && now.share < 0.012) { now.move = asked.move; now.share = 0 }
    now.breath += ((target.breath ?? 0) - now.breath) * part
    now.calm += ((target.calm ?? 0) - now.calm) * (1 - Math.exp(-passed / 90))
    return now
  }
}
