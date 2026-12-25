import { coachMovePicture, COACH_MOVES } from '../../features/coach/moves'
import type { ExerciseId } from '../../features/exercises/types'
import type { CoachAnimationAdapter, CoachAnimationFrame, CoachMotionFrame } from './types'

const frames = (exerciseId: ExerciseId, all: ReadonlyArray<readonly [id: string, picture: number, durationMs: number]>): ReadonlyArray<CoachMotionFrame> =>
  all.map(([id, picture, durationMs]) => ({ id, src: coachMovePicture(exerciseId, picture), durationMs }))

const FRAMES: Record<ExerciseId, CoachAnimationFrame> = {
  shoulder_rotation: {
    src: COACH_MOVES.shoulder_rotation.still, alt: 'AI 电子教练演示肩部环绕动作',
    caption: '双臂同步画大圈，保持连续呼吸和躯干稳定', canonicalPoseId: 'shoulder_rotation.ROTATING',
    poseAnchorSrc: '/assets/coach-shoulder-rotation.pose.json',
  },
  overhead_raise: {
    src: COACH_MOVES.overhead_raise.still, alt: 'AI 电子教练演示双臂上举顶部动作',
    caption: '双臂伸直同步举过头顶，再有控制地回落', canonicalPoseId: 'overhead_raise.TOP',
    poseAnchorSrc: '/assets/coach-overhead-raise.pose.json',
    motionFrames: frames('overhead_raise', [['start', 0, 900], ['half', 11, 650], ['top', 22, 800], ['half-return', 11, 650]]),
  },
  lateral_raise: {
    src: COACH_MOVES.lateral_raise.still,
    alt: 'AI 电子教练演示侧平举顶部动作',
    caption: '保持核心收紧，手臂向两侧抬起，感受肩部发力',
    canonicalPoseId: 'lateral_raise.TOP',
    poseAnchorSrc: '/assets/coach-lateral-raise.pose.json',
  },
  step_jack: {
    src: COACH_MOVES.step_jack.still,
    alt: 'AI 电子教练演示侧步开合左侧打开动作',
    caption: '左脚侧步打开，双臂同步上举，然后回到中间并左右交替',
    canonicalPoseId: 'step_jack.LEFT_OPEN',
    poseAnchorSrc: '/assets/coach-step-jack.pose.json',
  },
  squat: {
    src: COACH_MOVES.squat.still,
    alt: 'AI 电子教练演示徒手深蹲底部动作',
    caption: '双脚约肩宽，髋部下沉，膝盖与脚尖同向，再完整站起',
    canonicalPoseId: 'squat.BOTTOM',
    poseAnchorSrc: '/assets/coach-squat.pose.json',
    motionFrames: frames('squat', [['standing', 0, 800], ['descending', 12, 650], ['bottom', 25, 700], ['ascending', 12, 650], ['return', 0, 800]]),
  },
  knee_raise: {
    src: COACH_MOVES.knee_raise.still, alt: 'AI 电子教练演示左侧提膝顶部动作',
    caption: '身体保持居中，左膝与右膝依次抬近髋高，每次先完整回到站立位',
    canonicalPoseId: 'knee_raise.LEFT_TOP', poseAnchorSrc: '/assets/coach-knee-raise.pose.json',
    motionFrames: frames('knee_raise', [
      ['center', 0, 500], ['left-half', 3, 350], ['left-top', 6, 450], ['left-return', 3, 350], ['center-mid', 0, 500],
      ['right-half', 10, 350], ['right-top', 14, 450], ['right-return', 10, 350], ['center-return', 0, 500],
    ]),
  },
}

export function getCoachAnimationFrame(exerciseId: ExerciseId): CoachAnimationFrame {
  return FRAMES[exerciseId]
}

export class PlaceholderCoachAnimationAdapter implements CoachAnimationAdapter {
  private exerciseId: ExerciseId = 'shoulder_rotation'
  private playing = false
  private loop = true

  loadExercise(exerciseId: ExerciseId): void { this.exerciseId = exerciseId }
  play(): void { this.playing = true }
  pause(): void { this.playing = false }
  reset(): void { this.playing = false }
  setLoop(loop: boolean): void { this.loop = loop }
  getFrame(): CoachAnimationFrame {
    void this.playing
    void this.loop
    return getCoachAnimationFrame(this.exerciseId)
  }
}
