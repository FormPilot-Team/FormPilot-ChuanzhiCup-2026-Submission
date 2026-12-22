import type { CheckStage } from '../../features/vitality/protocol'

/** The three movements as small line figures: arms up, knees bent, one foot. */
export function StageIcon({ stage, className }: { stage: CheckStage; className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {stage === 'reach' ? <><circle cx="24" cy="14" r="4.6" /><path d="M24 22v12M24 24.5 14.5 15 12 5M24 24.5 33.5 15 36 5M24 34l-5.5 10M24 34l5.5 10" /></>
        : stage === 'squat' ? <><circle cx="20" cy="9.5" r="4.6" /><path d="M20.5 17.5 17 29l12.5 2.5L28 43M17 29l9.5 3M20.5 20.5 33 23.5M24 43h8" /></>
          : <><circle cx="24" cy="8.5" r="4.6" /><path d="M24 16.5V30M24 20 11 23.5M24 20l13 3.5M24 30v14M24 30l9 4.5-2.5 7.5M19 44h10" /></>}
    </svg>
  )
}
