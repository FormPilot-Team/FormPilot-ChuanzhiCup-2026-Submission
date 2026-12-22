import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { ARM_SPREAD, BONES, BONE_INDEX, SKELETON, type BoneName } from './figure'

/** What the coach is doing, in degrees and metres. Everything is optional; nothing given = standing at ease. Sides are screen sides. */
export interface CoachPose {
  /** Head: + turns to the right of the screen, + tilts to the right of the screen, + looks up. */
  turn?: number
  tilt?: number
  nod?: number
  /** Shoulders lifted, 0–1. */
  shrug?: number
  /** Breath, 0 (out) – 1 (in). */
  breath?: number
  /** Arms out to the side and up: 0 hanging – 180 overhead. */
  armLeft?: number
  armRight?: number
  /** Arms forward, 0–90. */
  reach?: number
  /** Knees and hips, 0 standing – 1 thighs almost level. */
  squat?: number
  /** One foot lifted, 0–1. */
  liftLeft?: number
  liftRight?: number
  /** The whole figure turned on the spot. */
  yaw?: number
}

const RAD = Math.PI / 180
const THIGH = 0.42
const SHIN = 0.415

/**
 * Skinning matrices for every bone: each joint turns about its own place in the standing figure. Lifted shoulders and the
 * breath are soft movements without a joint; the drawing adds them itself.
 */
export class CoachRig {
  readonly matrices = BONES.map(() => new Matrix4())
  private readonly local = new Matrix4()
  private readonly pivot = new Matrix4()
  private readonly back = new Matrix4()
  private readonly before = new Matrix4()
  private readonly rotation = new Quaternion()
  private readonly euler = new Euler()
  private readonly one = new Vector3(1, 1, 1)
  private readonly offset = new Vector3()

  apply(pose: CoachPose): Matrix4[] {
    const { turn = 0, tilt = 0, nod = 0, breath = 0, armLeft = 0, armRight = 0, reach = 0, squat = 0, liftLeft = 0, liftRight = 0, yaw = 0 } = pose
    const thigh = squat * 78
    // The shin leans just enough for the feet to stay under the hips.
    const shin = Math.asin(Math.min(0.95, (THIGH * Math.sin(thigh * RAD)) / SHIN)) / RAD
    const drop = THIGH + SHIN - THIGH * Math.cos(thigh * RAD) - SHIN * Math.cos(shin * RAD)
    const lean = squat * 34
    const set = (bone: BoneName, x: number, y: number, z: number, dx = 0, dy = 0, dz = 0, order: 'XYZ' | 'YXZ' | 'ZXY' = 'YXZ', first = 0) => {
      const { parent, from } = SKELETON[bone]
      this.rotation.setFromEuler(this.euler.set(x * RAD, y * RAD, z * RAD, order))
      this.local.compose(this.offset.set(from[0] + dx, from[1] + dy, from[2] + dz), this.rotation, this.one)
      if (first) this.local.multiply(this.before.makeRotationZ(first * RAD))
      this.back.makeTranslation(-from[0], -from[1], -from[2])
      this.pivot.multiplyMatrices(this.local, this.back)
      const target = this.matrices[BONE_INDEX[bone]]
      if (parent) target.multiplyMatrices(this.matrices[BONE_INDEX[parent]], this.pivot)
      else target.copy(this.pivot)
    }
    const shift = (liftRight - liftLeft) * -0.035
    set('pelvis', 0, yaw, 0, shift, -drop, 0)
    set('spine', lean * 0.45, 0, 0)
    set('chest', lean * 0.3 - breath * 1.6, 0, 0, 0, 0, 0)
    // A head turns, nods and tilts with the neck: the neck takes a part of every movement.
    set('neck', -nod * 0.4 - lean * 0.35, turn * 0.4, -tilt * 0.45)
    set('head', -nod * 0.6 - lean * 0.25, turn * 0.6, -tilt * 0.55)
    for (const side of ['L', 'R'] as const) {
      const sign = side === 'L' ? -1 : 1
      const arm = side === 'L' ? armLeft : armRight
      const lift = side === 'L' ? liftLeft : liftRight
      const raised = Math.max(0, arm - 40) / 140
      set(`clavicle${side}`, 0, 0, sign * raised * 16, sign * raised * -0.012, 0, 0)
      // From the sculpted, slightly open arm to hanging, then forward, then out to the side.
      set(`upperArm${side}`, -reach, 0, sign * Math.max(3, arm - raised * 16), 0, 0, 0, 'ZXY', -sign * ARM_SPREAD)
      set(`foreArm${side}`, -reach * 0.12 - (arm > 0 ? 4 : 0), 0, sign * (arm > 90 ? (arm - 90) * -0.06 : 0))
      set(`hand${side}`, 0, 0, 0)
      set(`thigh${side}`, -thigh - lift * 62, 0, sign * squat * 14)
      set(`shin${side}`, thigh + shin + lift * 78, 0, sign * squat * -10)
      set(`foot${side}`, -shin + lift * 10, 0, 0)
    }
    return this.matrices
  }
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

const FIELDS = ['turn', 'tilt', 'nod', 'shrug', 'breath', 'armLeft', 'armRight', 'reach', 'squat', 'liftLeft', 'liftRight', 'yaw'] as const satisfies ReadonlyArray<keyof CoachPose>

/** Lets every new movement grow out of the last one: each value glides to where it is asked to be. */
export class PoseFollower {
  private readonly now = Object.fromEntries(FIELDS.map((field) => [field, 0])) as Record<typeof FIELDS[number], number>
  private last?: number

  follow(target: CoachPose, time: number, softness = 130): CoachPose {
    const share = this.last === undefined ? 1 : 1 - Math.exp(-Math.max(0, Math.min(200, time - this.last)) / softness)
    this.last = time
    for (const field of FIELDS) this.now[field] += ((target[field] ?? 0) - this.now[field]) * share
    return this.now
  }
}

/** Standing at ease, breathing. */
export function atEase(time: number): CoachPose { return { breath: 0.5 - 0.5 * Math.cos(time / 700), armLeft: 4, armRight: 4 } }
