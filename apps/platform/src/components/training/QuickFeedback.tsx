import { Coffee, HelpCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ACTION_STEPS } from '../../features/adaptiveTraining/localGuidance'
import type { TrainingDecision, TrainingDecisionInput } from '../../features/adaptiveTraining/protocol'
import type { ExerciseDefinition } from '../../features/exercises/contract'

/** 点了“没看懂”但当前没有已确认的问题时，显示动作步骤的时长 */
const CONFUSED_STEPS_MS = 20_000

export interface QuickFeedbackActions {
  confused: () => void
  tired: () => void
  /** 最近一次反馈（按钮或远距离手势，走同一个入口） */
  last?: { kind: 'confused' | 'tired'; at: number }
  gestures?: boolean
}

/**
 * What the person can say back, and what the coach offers when it matters: two large buttons (or the two gestures),
 * the movement in three steps, or a rest. Everything else about the decision stays in 详细数据.
 */
export function QuickFeedback({ decision, input, definition, onPause, canPause, feedback }: {
  decision: TrainingDecision
  input?: TrainingDecisionInput
  definition: ExerciseDefinition
  onPause: () => void
  canPause: boolean
  feedback?: QuickFeedbackActions
}) {
  const last = feedback?.last
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!last) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [last])
  const training = input?.trainingState === 'ACTIVE'
  const resting = last?.kind === 'tired' && input?.trainingState === 'PAUSED'
  const confused = last?.kind === 'confused' && now - last.at < CONFUSED_STEPS_MS
  const steps = training && (decision.strategy === 'SHOW_DECOMPOSITION' || (confused && decision.strategy === 'CONTINUE_STANDARD')) ? ACTION_STEPS[input?.exerciseId ?? definition.id] : undefined
  const suggestRest = training && decision.strategy === 'SUGGEST_PAUSE'
  if (!feedback && !steps && !suggestRest) return null
  const tap = (kind: 'confused' | 'tired') => {
    setNow(Date.now())
    if (kind === 'confused') feedback?.confused()
    else feedback?.tired()
  }
  return (
    <section className="imm-panel imm-say" aria-label="告诉教练" data-testid="quick-feedback">
      {resting ? (
        <p className="imm-say-line" role="status" data-testid="decision-feedback-ack">好的，已暂停，先歇一歇。准备好了，双手在胸前合拢。</p>
      ) : steps ? (
        <div role="status" data-testid={confused ? 'decision-feedback-ack' : 'quick-steps'}>
          <p className="imm-say-line">慢慢来，先做好这几步</p>
          <ol className="imm-say-steps">{steps.map((step, index) => <li key={step}><b>{index + 1}</b>{step}</li>)}</ol>
        </div>
      ) : training && confused && decision.strategy === 'SWITCH_CUE' ? (
        <p className="imm-say-line" role="status" data-testid="decision-feedback-ack">好，我换个说法，看画面下面这句话。</p>
      ) : suggestRest ? (
        <div className="imm-say-row" role="status" data-testid="quick-rest">
          <p className="imm-say-line">可以先歇一歇</p>
          <button type="button" className="imm-say-button" onClick={onPause} disabled={!canPause}><Coffee aria-hidden="true" />休息一下</button>
        </div>
      ) : null}
      {feedback ? (
        <div className="imm-say-row" data-testid="decision-feedback">
          <button type="button" className="imm-say-button" data-testid="decision-feedback-confused" disabled={!training} onClick={() => tap('confused')} aria-describedby={feedback.gestures ? 'say-gestures' : undefined}>
            <HelpCircle aria-hidden="true" /><span>没看懂{feedback.gestures ? <small>举一只手</small> : null}</span>
          </button>
          <button type="button" className="imm-say-button" data-testid="decision-feedback-tired" disabled={!training} onClick={() => tap('tired')} aria-describedby={feedback.gestures ? 'say-gestures' : undefined}>
            <Coffee aria-hidden="true" /><span>累了{feedback.gestures ? <small>双手叉腰</small> : null}</span>
          </button>
          {feedback.gestures ? <p id="say-gestures" className="sr-only" data-testid="decision-feedback-gestures">离屏幕远时：举起一只手站定，就是没看懂；双手叉腰站定，就是累了。</p> : null}
        </div>
      ) : null}
    </section>
  )
}
