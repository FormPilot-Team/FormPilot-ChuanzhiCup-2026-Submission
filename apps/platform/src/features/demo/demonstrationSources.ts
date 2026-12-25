import { COACH_MOVES } from '../coach/moves'
import type { CourseSnapshot, CourseState } from '../course/CourseController'
import type { ExerciseId } from '../exercises/types'

export interface DemonstrationSource {
  exerciseId: ExerciseId
  displayName: string
  src: string
  type: 'video/mp4'
}

/** The demonstration window shows our own digital human coach. */
export const DEMONSTRATION_SOURCES: Readonly<Record<ExerciseId, DemonstrationSource>> = Object.freeze({
  shoulder_rotation: { exerciseId: 'shoulder_rotation', displayName: '肩部环绕', src: COACH_MOVES.shoulder_rotation.film, type: 'video/mp4' },
  overhead_raise: { exerciseId: 'overhead_raise', displayName: '双臂上举', src: COACH_MOVES.overhead_raise.film, type: 'video/mp4' },
  lateral_raise: { exerciseId: 'lateral_raise', displayName: '侧平举', src: COACH_MOVES.lateral_raise.film, type: 'video/mp4' },
  step_jack: { exerciseId: 'step_jack', displayName: '侧步开合', src: COACH_MOVES.step_jack.film, type: 'video/mp4' },
  squat: { exerciseId: 'squat', displayName: '深蹲', src: COACH_MOVES.squat.film, type: 'video/mp4' },
  knee_raise: { exerciseId: 'knee_raise', displayName: '交替提膝', src: COACH_MOVES.knee_raise.film, type: 'video/mp4' },
})

export type DemonstrationPlayback = 'preview' | 'playing' | 'paused' | 'stopped'

export interface DemonstrationDirective {
  exerciseId: ExerciseId
  playback: DemonstrationPlayback
}

function playbackForState(state: CourseState): DemonstrationPlayback {
  if (state === 'ACTIVE') return 'playing'
  if (state === 'PAUSED') return 'paused'
  if (state === 'COURSE_COMPLETE' || state === 'COURSE_INCOMPLETE') return 'stopped'
  return 'preview'
}

export function resolveDemonstrationDirective(
  snapshot: CourseSnapshot,
  currentExerciseId: ExerciseId,
  nextExerciseId?: ExerciseId,
): DemonstrationDirective {
  const transition = snapshot.state === 'TRANSITION'
    || (snapshot.state === 'PAUSED' && snapshot.previousState === 'TRANSITION')

  return {
    exerciseId: transition && nextExerciseId ? nextExerciseId : currentExerciseId,
    playback: playbackForState(snapshot.state),
  }
}

export function getDemonstrationSource(exerciseId: ExerciseId): DemonstrationSource | undefined {
  return DEMONSTRATION_SOURCES[exerciseId]
}
