import type { CourseState } from '../course/CourseController'
import type { NormalizedPoseFrame } from '../pose/PoseNormalizer'
import { LANDMARK_INDEX } from '../pose/types'
import { GESTURE_VISIBILITY_THRESHOLD, detectHandsOnHipsGesture, detectPauseGesture, detectRaisedHandGesture, detectStartGesture } from './gestureDetection'
import { DEFAULT_GESTURE_HOLD_CONFIG, GestureHoldController, type GestureHoldConfig } from './GestureHoldController'

/** 训练中远距离反馈：举手 = 没看懂，双手叉腰站定 = 累了 */
export type FeedbackGesture = 'confused' | 'tired'
export type GestureAction = 'start' | 'pause' | 'resume' | FeedbackGesture

export interface GestureRuntimeInput {
  courseState: CourseState
  framingValid: boolean
  pose: NormalizedPoseFrame
}

export interface GestureRuntimeSnapshot {
  action?: GestureAction
  progress: number
  holding: boolean
  triggered?: GestureAction
  coolingDown: boolean
}

export interface GestureRuntimeOptions {
  /** 训练中是否识别“没看懂 / 累了”两个反馈手势（只在有反馈按钮的训练页打开） */
  feedback?: boolean
}

/** 反馈手势要保持的时间：比暂停手势（1.2 秒）更久，减少动作中途误触发 */
export const FEEDBACK_GESTURE_HOLD_MS: Readonly<Record<FeedbackGesture, number>> = Object.freeze({ confused: 1500, tired: 2000 })
/** 站定：保持期间肩、胯中点和看得见的膝盖离开始时的位置不超过 0.12 个躯干长，动了就重新计时 */
export const FEEDBACK_STILL_TOLERANCE = 0.12

type Point = { x: number; y: number }
const STILL_KNEES = [LANDMARK_INDEX.leftKnee, LANDMARK_INDEX.rightKnee] as const

function stillPoints(pose: NormalizedPoseFrame): Array<Point | undefined> {
  return [pose.body.shoulderMid, pose.body.hipMid, ...STILL_KNEES.map(index => {
    const knee = pose.metricLandmarks[index]
    return knee && knee.visibility >= GESTURE_VISIBILITY_THRESHOLD ? knee : undefined
  })]
}

function moved(a: Array<Point | undefined>, b: Array<Point | undefined>): number {
  let most = 0
  a.forEach((p, i) => {
    const q = b[i]
    if (p && q) most = Math.max(most, Math.hypot(p.x - q.x, p.y - q.y))
  })
  return most
}

export class GestureRuntimeController {
  private readonly hold: GestureHoldController<GestureAction>
  private readonly feedback: boolean
  private previousState?: CourseState
  private anchor?: { kind: FeedbackGesture; points: Array<Point | undefined> }
  /** 刚触发过的反馈手势：手放下之前不再重复触发 */
  private latched?: FeedbackGesture

  constructor(config: GestureHoldConfig = DEFAULT_GESTURE_HOLD_CONFIG, options: GestureRuntimeOptions = {}) {
    this.hold = new GestureHoldController({ ...config, holdDurationMsByKey: { ...FEEDBACK_GESTURE_HOLD_MS, ...config.holdDurationMsByKey } })
    this.feedback = Boolean(options.feedback)
  }

  reset(clearCooldown = false): void {
    this.previousState = undefined
    this.anchor = undefined
    this.latched = undefined
    this.hold.reset(clearCooldown)
  }

  update(input: GestureRuntimeInput): GestureRuntimeSnapshot {
    if (this.previousState !== input.courseState) {
      this.previousState = input.courseState
      this.anchor = undefined
      this.latched = undefined
      this.hold.reset()
    }

    const base = input.courseState === 'PREPARING' && input.framingValid ? 'start'
      : input.courseState === 'ACTIVE' ? 'pause'
        : input.courseState === 'PAUSED' ? 'resume'
          : undefined
    let action: GestureAction | undefined = base
    let detected = base === 'pause' ? detectPauseGesture(input.pose)
      : base === 'start' || base === 'resume' ? detectStartGesture(input.pose)
        : false

    if (base === 'pause' && this.feedback && !detected) {
      const kind: FeedbackGesture | undefined = detectRaisedHandGesture(input.pose) ? 'confused'
        : detectHandsOnHipsGesture(input.pose) ? 'tired' : undefined
      if (this.latched && kind !== this.latched) this.latched = undefined
      if (kind && kind === this.latched) {
        // 已经触发过，手还没放下：不重复触发，也不把这段姿势当作训练动作
        this.anchor = undefined
        this.hold.update(undefined, false, input.pose.timestamp)
        return { action: kind, progress: 0, holding: true, coolingDown: false }
      }
      if (kind) {
        const points = stillPoints(input.pose)
        if (this.anchor?.kind !== kind || moved(points, this.anchor.points) > input.pose.body.torsoLength * FEEDBACK_STILL_TOLERANCE) {
          this.anchor = { kind, points }
          this.hold.reset()
        }
        action = kind
        detected = true
      } else {
        this.anchor = undefined
      }
    } else {
      this.anchor = undefined
    }

    const result = this.hold.update(action, detected, input.pose.timestamp)
    if (result.triggered && (action === 'confused' || action === 'tired')) {
      this.latched = action
      this.anchor = undefined
    }
    return {
      action,
      progress: result.progress,
      holding: detected && !result.coolingDown,
      triggered: result.triggered ? action : undefined,
      coolingDown: result.coolingDown,
    }
  }
}
