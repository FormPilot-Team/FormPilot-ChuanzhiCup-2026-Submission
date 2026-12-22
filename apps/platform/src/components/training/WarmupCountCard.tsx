import { CheckCircle2 } from 'lucide-react'
import type { ExercisePresentation } from '../../features/exercises/contract'
import type { ExercisePhase } from '../../features/exercises/types'
import { cn } from '../../lib/cn'
import { ProgressRing } from './ProgressRing'

interface WarmupCountCardProps {
  exerciseName: string
  progress: number
  target: number
  targetType: 'duration' | 'reps' | 'cycles'
  phase: ExercisePhase
  presentation: ExercisePresentation
  /** The exercise has reached its target (course moved on or finished). */
  complete: boolean
  /** Guidance-only exercise (shoulder rotation in the course): no score, still counted. */
  guidanceOnly?: boolean
}

const UNIT = { duration: '秒', reps: '次', cycles: '组' } as const

/**
 * The count in one ring and the movement phase in one word, large enough to read from where the person trains. Every
 * number comes from the existing exercise runtime (course progress, target, rule-engine phase); nothing is computed here.
 */
export function WarmupCountCard({ exerciseName, progress, target, targetType, phase, presentation, complete, guidanceOnly = false }: WarmupCountCardProps) {
  // The phases the exercise itself names, in its own order; 完成 is shown as the card's completed state instead.
  const phases = (Object.entries(presentation.phaseLabels) as Array<[ExercisePhase, string]>).filter(([key]) => key !== 'COMPLETE')
  const current = phases.find(([key]) => key === phase)?.[1]
  return (
    <section className="imm-panel imm-count" aria-label="计数与动作阶段" data-testid="warmup-count" data-count={progress} data-target={target} data-phase={phase} data-complete={complete ? 'true' : 'false'} data-guidance-only={guidanceOnly ? 'true' : 'false'}>
      <ProgressRing value={progress} target={target} unit={UNIT[targetType]} complete={complete}>
        <span className="imm-ring-number" data-testid="warmup-count-value">{progress}</span>
        <span className="imm-ring-target">/ {target} {UNIT[targetType]}</span>
      </ProgressRing>
      <div className="min-w-0 flex-1">
        <p className="imm-count-name">{exerciseName}</p>
        {complete ? (
          <p className="imm-count-word is-done" data-testid="warmup-complete"><CheckCircle2 aria-hidden="true" />本项完成</p>
        ) : current ? <p className="imm-count-word" data-testid="warmup-phase-word">{current}</p> : null}
        {phases.length > 1 && !complete ? (
          <ol className="imm-count-steps" aria-label="动作阶段" data-testid="warmup-phases">
            {phases.map(([key, label]) => <li key={key} className={cn(key === phase && 'is-current')} aria-current={key === phase ? 'step' : undefined} data-phase-key={key}><span className="sr-only">{label}</span></li>)}
          </ol>
        ) : null}
      </div>
    </section>
  )
}
