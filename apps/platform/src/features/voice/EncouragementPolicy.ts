import type { CourseState } from '../course/CourseController'
import type { ExerciseId } from '../exercises/types'
import type { VoicePriority } from './VoiceGuidePolicy'

const ENCOURAGEMENTS = [
  '很好，保持这个节奏。',
  '动作不错，继续保持。',
  '很好，保持稳定。',
] as const

/** After the first praise the coach keeps the person company: care and praise take turns. */
const COMPANY = [
  '记得呼吸，别憋气。',
  '跟得很稳，真不错。',
  '不用急，慢慢来。',
  '很舒展，真好看。',
  '肩膀放松一点。',
  '做到舒服的位置就好。',
] as const
const COMPANY_INTERVAL_MS = 14_000

export interface EncouragementInput {
  exerciseId: ExerciseId
  exerciseIndex: number
  courseState: CourseState
  poseValid: boolean
  hasCorrection: boolean
  hasRecovery: boolean
  currentVoicePriority?: VoicePriority
  at: number
}

export class EncouragementPolicy {
  private stableSince?: number
  private encouragedExercise?: ExerciseId
  private lastAt = 0
  private company = 0

  constructor(private readonly stableDurationMs = 6000) {}

  update(input: EncouragementInput): string | undefined {
    const eligible = input.courseState === 'ACTIVE'
      && input.poseValid
      && !input.hasCorrection
      && !input.hasRecovery
      && (input.currentVoicePriority === undefined || input.currentVoicePriority === 5)

    if (!eligible) {
      this.stableSince = undefined
      return undefined
    }
    this.stableSince ??= input.at
    if (input.at - this.stableSince < this.stableDurationMs) return undefined
    if (this.encouragedExercise === input.exerciseId) {
      if (input.at - this.lastAt < COMPANY_INTERVAL_MS) return undefined
      this.lastAt = input.at
      this.stableSince = undefined
      return COMPANY[this.company++ % COMPANY.length]
    }
    this.lastAt = input.at
    this.encouragedExercise = input.exerciseId
    this.stableSince = undefined
    return ENCOURAGEMENTS[input.exerciseIndex % ENCOURAGEMENTS.length]
  }

  resetForExercise(): void {
    this.stableSince = undefined
  }
}
