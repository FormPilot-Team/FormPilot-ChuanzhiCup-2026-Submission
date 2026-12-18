import { useEffect, useMemo, useState } from 'react'
import type { ExerciseDefinition } from '../../features/exercises/contract'
import type { TrainingDecision, TrainingDecisionInput } from '../../features/adaptiveTraining/protocol'
import { ACTION_STEPS, ISSUE_LABELS, STRATEGY_LABELS, switchedCue } from '../../features/adaptiveTraining/localGuidance'
import { DECISION_SCENARIOS } from '../../features/adaptiveTraining/scenarios'
import { replayLocalScenario } from '../../features/adaptiveTraining/localScenarioReplay'
import { PRODUCT_LOCAL_ENGINE, PRODUCT_PERSONALIZES } from '../../features/adaptiveTraining/LocalAdaptiveDecisionEngine'
import { clearPersonalProfile } from '../../features/adaptiveTraining/personalProfile'
import { STRATEGIES } from '../../features/adaptiveTraining/protocol'

interface Props {
  decision: TrainingDecision
  input?: TrainingDecisionInput
  definition: ExerciseDefinition
  onPause: () => void
  canPause: boolean
  /** 一键反馈“没看懂 / 累了”；不给就不显示按钮 */
  /** 没看懂 / 累了：按钮和远距离手势走同一个入口；last = 最近一次反馈（按钮或手势） */
  feedback?: { confused: () => void; tired: () => void; last?: { kind: 'confused' | 'tired'; at: number }; gestures?: boolean }
}
/** 点了“没看懂”但当前没有已确认的问题时，显示动作步骤的时长 */
const CONFUSED_STEPS_MS = 20000
const TREND_COPY = { improving: '正在改善', steady: '近期平稳', worsening: '质量下降', insufficient: '样本尚不足' }

export function AdaptiveDecisionPanel({ decision, input, definition, onPause, canPause, feedback }: Props) {
  const params = new URLSearchParams(window.location.search)
  const demoEnabled = import.meta.env.DEV && (params.get('adaptiveDemo') === '1' || params.get('jevDemo') === '1')
  const [demoId, setDemoId] = useState('')
  const [personalCleared, setPersonalCleared] = useState(false)
  const tapped = feedback?.last
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!tapped) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [tapped])
  const replay = useMemo(() => demoEnabled && demoId ? replayLocalScenario(demoId, { engine: PRODUCT_LOCAL_ENGINE }) : undefined, [demoEnabled, demoId])
  const shown = replay?.decision ?? decision
  const shownInput = replay?.input ?? input
  const issue = shownInput?.errors[0]?.code
  const strategy = shown.strategy
  const sourceLabel = replay ? '本地引擎 · 构造情境' : '本地自适应 · 离线'
  const demoOptions = DECISION_SCENARIOS.filter(s => ['normal', 'switch', 'decomposition', 'pause', 'pose-missing'].includes(s.id))
  const steps = ACTION_STEPS[shownInput?.exerciseId ?? definition.id]
  const model = shown.local?.model
  const percent = (v: number) => `${Math.round(v * 100)}%`
  const training = shownInput?.trainingState === 'ACTIVE'
  const paused = shownInput?.trainingState === 'PAUSED'
  // 没看懂但引擎没有换指导（当前没有已确认的问题）：先显示这个动作的步骤
  const confusedSteps = tapped?.kind === 'confused' && now - tapped.at < CONFUSED_STEPS_MS && strategy === 'CONTINUE_STANDARD'
  const restingAfterTired = tapped?.kind === 'tired' && paused
  const tap = (kind: 'confused' | 'tired') => {
    setNow(Date.now())
    if (kind === 'confused') feedback?.confused()
    else feedback?.tired()
  }

  return (
    <section className="mb-3.5 border-b border-white/10 pb-3.5 text-[#eef3fb]" aria-labelledby="adaptive-decision-title" data-testid="adaptive-decision" data-strategy={strategy} data-source={shown.source} data-engine={model ? model.mode : 'rules'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="adaptive-decision-title" className="text-balance text-sm font-bold text-white">智能训练决策</h3>
        <span className="rounded-full bg-sky-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200 ring-1 ring-sky-400/30" data-testid="decision-source">{sourceLabel}</span>
      </div>
      {demoEnabled ? (
        <div className="mt-2">
          <label htmlFor="adaptive-demo-scenario" className="text-xs font-semibold text-slate-300">策略对比（人工构造情境）</label>
          <select id="adaptive-demo-scenario" className="mt-1 w-full rounded-xl border border-white/15 bg-[#121a28] p-2 text-sm text-white" value={demoId} onChange={e => setDemoId(e.target.value)}>
            <option value="">当前训练 · 实际决策</option>
            {demoOptions.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      ) : null}
      <div className="mt-2" role="status" aria-live="polite" aria-atomic="true">
        <p className="text-pretty text-base font-semibold text-white" data-testid="decision-strategy">{STRATEGY_LABELS[strategy]}</p>
        <p className="mt-1 text-pretty text-sm text-slate-300">主要问题：{shownInput?.poseValid === false ? '等待有效姿态检测' : issue ? ISSUE_LABELS[issue] : '暂无已确认问题'}</p>
        <p className="mt-1 text-pretty text-sm leading-6 text-slate-200" data-testid="decision-advice">
          {strategy === 'SWITCH_CUE' ? switchedCue(issue)
            : strategy === 'SHOW_DECOMPOSITION' ? '先看下面的动作步骤，每次只关注一处调整。'
            : strategy === 'SUGGEST_PAUSE' ? '可以先短暂休息，准备好后再继续。点击暂停会沿用当前训练的暂停控制。'
            : '继续跟随现有示范和实时纠错；姿态不完整时先调整站位。'}
        </p>
      </div>
      {feedback && !replay ? (
        <div className="mt-2.5" data-testid="decision-feedback">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="imm-ghost" data-testid="decision-feedback-confused" disabled={!training} onClick={() => tap('confused')}>没看懂</button>
            <button type="button" className="imm-ghost" data-testid="decision-feedback-tired" disabled={!training} onClick={() => tap('tired')}>累了</button>
          </div>
          {feedback.gestures ? (
            <p className="mt-1.5 text-pretty text-xs leading-5 text-slate-400" data-testid="decision-feedback-gestures">离屏幕远时：举起一只手站定 = 没看懂；双手叉腰站定 = 累了。</p>
          ) : null}
          {restingAfterTired ? (
            <p className="mt-1.5 text-pretty text-sm leading-6 text-slate-200" role="status" data-testid="decision-feedback-ack">好的，已暂停。先休息一下，准备好了点继续（或按空格、双手胸前合拢）。</p>
          ) : confusedSteps ? (
            <div role="status" data-testid="decision-feedback-ack">
              <p className="mt-1.5 text-pretty text-sm leading-6 text-slate-200">没关系，先按这几步来，每次只关注一处：</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-pretty text-sm leading-6 text-slate-200">
                {steps.map(step => <li key={step}>{step}</li>)}
              </ol>
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="mt-2 text-pretty text-xs leading-5 text-slate-400" data-testid="decision-reason">{shown.local?.reasons[0] ?? '等待近期可靠训练状态。'}</p>
      {shown.local ? <p className="mt-1 text-xs text-slate-400" data-testid="decision-trend">近期趋势：{TREND_COPY[shown.local.features.trend]}{shown.safetyFallback ? ' · 保留原有反馈' : ''}</p> : null}
      {strategy === 'SHOW_DECOMPOSITION' ? (
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-pretty text-sm leading-6 text-slate-200" data-testid="decision-steps">
          {steps.map(step => <li key={step}>{step}</li>)}
        </ol>
      ) : null}
      {strategy === 'SUGGEST_PAUSE' ? (
        <button type="button" className="imm-ghost mt-2.5 disabled:cursor-not-allowed disabled:opacity-50" onClick={onPause} disabled={!canPause} data-testid="decision-pause">暂停当前训练</button>
      ) : null}
      {shown.local ? (
        <>
          <details className="mt-2.5 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-slate-300 ring-1 ring-white/10">
            <summary className="cursor-pointer font-semibold text-slate-200">查看决策依据与策略分</summary>
            {model ? (
              <div className="mt-1.5" data-testid="decision-probabilities">
                <p className="text-pretty text-slate-400">
                  {model.mode === 'select' ? '用户状态模型估计每种指导有用的概率，由它选择当前指导。' : '用户状态模型的估计只作对照，当前指导仍按规则选择。'}
                  概率在模拟训练中校准，未经真人验证。
                </p>
                <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums text-slate-200">
                  {STRATEGIES.map(s => <div key={s} className="contents"><dt>{STRATEGY_LABELS[s]}</dt><dd>{percent(model.probabilities[s])}</dd></div>)}
                </dl>
                <p className="mt-1.5 text-pretty text-slate-400">
                  需要额外指导的估计 {percent(1 - model.probabilities.CONTINUE_STANDARD)} · 置信度 {percent(model.confidence)}{model.abstained ? ' · 本次弃权，保持常规反馈' : ''}
                </p>
                {PRODUCT_PERSONALIZES && !replay ? (
                  <div className="mt-2 border-t border-white/10 pt-2" data-testid="decision-personal">
                    <p className="text-pretty text-slate-300">
                      {personalCleared ? '个人记录已清除，之后的训练重新开始记。'
                        : model.personal ? `因人而异：已参考你在这台设备上的约 ${Math.round(model.personal.episodes)} 段纠错记录。你的问题刚出现时，目前按偶发 ${percent(model.personal.onsetPrior.TRANSIENT)}、需要换个说法 ${percent(model.personal.onsetPrior.CUE)}、需要分解练 ${percent(model.personal.onsetPrior.SKILL)} 来判断（粗略估计，会随训练变化）。`
                        : '因人而异：还没有你的记录，先按大多数人的情况判断；每次训练结束后会记住你更常遇到哪类问题。'}
                    </p>
                    <p className="mt-1 text-pretty text-slate-400">只在本机保存每段纠错的几个数字，不保存画面或动作数据。</p>
                    {!personalCleared && model.personal ? (
                      <button type="button" className="mt-1.5 text-xs font-semibold text-sky-300 underline underline-offset-2 hover:text-sky-200" data-testid="decision-personal-clear"
                        onClick={() => { clearPersonalProfile(); setPersonalCleared(true) }}>清除我的记录</button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            <p className="mt-1.5 text-pretty text-slate-400">{model?.mode === 'select' ? '规则策略分只作对照：' : ''}策略分用于比较候选，不是概率或模型置信度。</p>
            <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums text-slate-200" data-testid="decision-scores">
              {STRATEGIES.map(s => <div key={s} className="contents"><dt>{STRATEGY_LABELS[s]}</dt><dd>{shown.local!.strategyScores[s].toFixed(1)}{shown.local!.eligibleStrategies.includes(s) ? '' : ' · 当前不执行'}</dd></div>)}
            </dl>
            <p className="mt-2 text-pretty text-slate-400">{shown.local.reasons.slice(1).join(' ')}</p>
          </details>
        </>
      ) : null}
      {replay ? <p className="mt-2 text-pretty text-xs leading-5 text-slate-400" data-testid="decision-comparison">同状态固定规则：常规反馈。人工构造状态由本地引擎真实计算，不计入训练评分或报告，不代表真人实验。</p> : null}
    </section>
  )
}
