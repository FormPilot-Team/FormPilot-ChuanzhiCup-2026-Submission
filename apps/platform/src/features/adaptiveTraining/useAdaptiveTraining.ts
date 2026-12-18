import { useCallback, useEffect, useRef, useState } from 'react'
import { LocalAdaptiveDecisionEngine, PRODUCT_LOCAL_ENGINE, PRODUCT_PERSONALIZES, PRODUCT_PERSONAL_FATIGUE, PRODUCT_USER_FEEDBACK, PRODUCT_USES_STUDENT, guardLocalStrategy, localSafetyReason } from './LocalAdaptiveDecisionEngine'
import { loadPersonalProfile, mergeEvidence, savePersonalProfile } from './personalProfile'
import { PERSONAL_STRENGTH } from './personalSettings'
import { FEEDBACK_HANDLING } from './feedbackSettings'
import { USER_FEEDBACK_ENABLED } from './feedbackAvailability'
import { FATIGUE_TIMING } from './fatigueTimingSettings'
import type { UserSignal } from './userStateModel'
import { STUDENT_WEIGHTS } from './studentWeights'
import { STUDENT_FUSION } from './studentFusion'
import { ruleBaseline } from './decisionPolicy'
import { TrainingDecisionObserver, type DecisionObservation } from './TrainingDecisionObserver'
import type { TrainingDecisionInput } from './protocol'

export function useAdaptiveTraining(observation: DecisionObservation) {
  const latest = useRef(observation)
  latest.current = observation
  const [decision, setDecision] = useState(() => ruleBaseline())
  const [input, setInput] = useState<TrainingDecisionInput>()
  /** 一键反馈：点了就交给引擎，并立刻重新判断一次（不等下一秒） */
  const signalRef = useRef<(kind: UserSignal) => void>(() => {})
  useEffect(() => {
    const observer = new TrainingDecisionObserver()
    // 因人而异：开始时读本机画像，训练结束（离开页面或关闭标签页）时把本次的问题段记录合并回去，只记一次
    const personalStrength = PRODUCT_PERSONALIZES ? PERSONAL_STRENGTH : null
    // 疲劳时间因人而异没打开时，不保存点“累了”的时间
    const fatigueTiming = PRODUCT_PERSONAL_FATIGUE ? FATIGUE_TIMING : null
    const engine = new LocalAdaptiveDecisionEngine({
      engine: PRODUCT_LOCAL_ENGINE,
      ...(PRODUCT_USES_STUDENT ? { student: { model: STUDENT_WEIGHTS, ...STUDENT_FUSION } } : {}),
      ...(personalStrength !== null ? { personal: { profile: loadPersonalProfile(), strength: personalStrength, ...(fatigueTiming ? { timing: fatigueTiming } : {}) } } : {}),
      ...(PRODUCT_USER_FEEDBACK && FEEDBACK_HANDLING ? { feedback: FEEDBACK_HANDLING } : {}),
    })
    let saved = false
    const savePersonal = () => {
      if (personalStrength === null || saved) return
      saved = true
      const evidence = engine.takePersonalEvidence(true)
      const merged = mergeEvidence(loadPersonalProfile(), evidence && !fatigueTiming ? { episodes: evidence.episodes } : evidence)
      if (merged) savePersonalProfile(merged)
    }
    window.addEventListener('pagehide', savePersonal)
    const sample = () => {
      const next = observer.observe(latest.current, performance.now())
      setInput(next)
      setDecision(engine.decide(next))
    }
    sample()
    const timer = setInterval(sample, 1000)
    signalRef.current = kind => { engine.signal(kind); sample() }
    return () => { signalRef.current = () => {}; clearInterval(timer); window.removeEventListener('pagehide', savePersonal); savePersonal(); engine.reset() }
  }, [])
  const signal = useCallback((kind: UserSignal) => signalRef.current(kind), [])
  // Render-time guard also removes old interventions immediately on pose loss/pause, before the next 1 Hz sample.
  const currentInput = input ? {
    ...input, exerciseId: observation.exerciseId, phase: observation.phase, poseValid: observation.poseValid,
    trainingState: observation.trainingState, errors: observation.errors, completion: observation.completion,
    poseReliability: observation.poseReliability, score: observation.score,
  } : undefined
  const sameExercise = input?.exerciseId === observation.exerciseId
  const sameIssue = input?.errors[0]?.code === observation.errors[0]?.code
  const strategy = currentInput && sameExercise && sameIssue ? guardLocalStrategy(currentInput, decision.strategy, decision.local?.restFromSeconds) : 'CONTINUE_STANDARD'
  return {
    /** 是否显示“没看懂 / 累了”按钮 */
    feedbackEnabled: USER_FEEDBACK_ENABLED,
    signal,
    input: currentInput,
    decision: strategy === decision.strategy && sameExercise && sameIssue && currentInput && !localSafetyReason(currentInput) ? decision : {
      ...decision, strategy: 'CONTINUE_STANDARD' as const, source: 'local' as const, reason: 'local' as const, safetyFallback: true,
      local: decision.local ? { ...decision.local, selection: 'safety' as const,
        reasons: [currentInput ? localSafetyReason(currentInput) ?? '当前动作问题已改变，重新评估。' : '等待可靠训练数据。'] } : undefined,
    },
  }
}
