import type { ReactNode } from 'react'
import type { CoachDecisionExplanation, CoachDecisionResponse } from '../../features/coachAgent/decisionModel/engine'
import type { AgentAnswer } from '../../features/coachLlm/agent'
import { setXrayMode } from '../../app/xrayMode'

/**
 * 技术透视模式 panels (see app/xrayMode.ts). They only re-display what the page already computed:
 * the on-device decision response, and the answer's own fields (source, steps, model).
 * Nothing here is estimated or animated beyond what the data says.
 */

type StepState = 'done' | 'skip' | 'stop' | 'warn' | 'live'

function Step({ state, title, detail, children }: { state: StepState; title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <li className={`xr-step is-${state}`}>
      <span className="xr-dot" aria-hidden="true" />
      <div className="xr-step-body">
        <strong>{title}</strong>
        {detail ? <span className="xr-detail">{detail}</span> : null}
        {children}
      </div>
    </li>
  )
}

function Bars({ items }: { items: readonly CoachDecisionExplanation[] }) {
  const top = [...items].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, 4)
  const peak = Math.max(0.01, ...top.map((x) => Math.abs(x.points)))
  return (
    <ul className="xr-bars">
      {top.map((x) => (
        <li key={x.feature}>
          <span className="xr-bar-label">{x.label}</span>
          <span className="xr-bar-track"><span className={x.points >= 0 ? 'pos' : 'neg'} style={{ width: `${(Math.abs(x.points) / peak) * 100}%` }} /></span>
          <span className="xr-bar-val">{x.points >= 0 ? '+' : ''}{x.points.toFixed(2)}</span>
        </li>
      ))}
    </ul>
  )
}

function Frame({ title, sub, children, testId }: { title: string; sub: string; children: ReactNode; testId: string }) {
  return (
    <section className="xr-frame" data-testid={testId} aria-label={title}>
      <header className="xr-head">
        <span className="xr-badge">技术透视</span>
        <strong>{title}</strong>
        <span className="xr-sub">{sub}</span>
        <button type="button" className="xr-close" onClick={() => setXrayMode(false)} aria-label="关闭技术透视模式">关闭</button>
      </header>
      {children}
    </section>
  )
}

const ABSTAIN_TEXT: Record<string, string> = { OUT_OF_DISTRIBUTION: '输入超出训练范围', LOW_SUITABILITY: '合适候选不足', NO_CANDIDATES: '没有候选' }

/** The on-device decision pipeline for the current recommendation. */
export function XrayDecision({ response, elapsedMs }: { response: CoachDecisionResponse; elapsedMs: number }) {
  const ran = response.execution === 'executed'
  const records = response.dataSources.trainingHistory === 'live_local_records' || response.dataSources.trainingHistory === 'synthetic_demo'
  const top = response.ranking.slice(0, 3)
  const model = response.model
  return (
    <Frame title="决策模型 · 本次推荐是怎么来的" sub="浏览器本地运行 · 数据不出设备" testId="xray-decision">
      <ol className="xr-flow">
        <Step state="done" title="① 读取输入" detail={`画像（自述）${records ? ' + 授权的本机训练记录' : ' · 训练记录未授权'}${response.dataSources.latestReport === 'live_local_records' ? ' + 最近报告分项' : ''}`} />
        {response.status === 'safety_hold' ? (
          <Step state="stop" title="② 安全护栏拦截" detail="画像中有急性疼痛、眩晕或近期受伤：暂停一切推荐，模型不运行" />
        ) : (
          <>
            <Step state={ran ? 'done' : 'skip'} title="② 候选检索与安全筛选" detail={ran ? `规则从内容目录取候选，排除与风险冲突的动作 → ${response.ranking.length} 项进入模型` : '模型未运行'} />
            <Step state={ran ? 'done' : 'skip'} title="③ 决策模型打分" detail={model ? `${model.id} v${model.version} · ${elapsedMs.toFixed(1)} ms` : '模型未加载'}>
              {top.length ? (
                <div className="xr-rank">
                  {top.map((item) => (
                    <div key={item.id} className="xr-rank-item">
                      <div className="xr-rank-title"><span>#{item.rank} {item.title}</span><span>适配度 {Math.round(item.suitability * 100)}%</span></div>
                      <Bars items={item.explanation} />
                    </div>
                  ))}
                </div>
              ) : null}
            </Step>
            <Step
              state={response.abstained ? 'warn' : ran ? 'done' : 'skip'}
              title="④ 把握度与弃权判断"
              detail={response.abstained ? `模型弃权（${ABSTAIN_TEXT[response.abstainReason ?? ''] ?? '—'}），改用规则推荐` : response.confidence === null ? '—' : `首选胜过第二名的校准概率 ${Math.round(response.confidence * 100)}%`}
            />
            <Step state={response.guard.checked ? (response.guard.violations.length ? 'warn' : 'done') : 'skip'} title="⑤ 独立输出复核" detail={response.guard.checked ? (response.guard.violations.length ? `复核未通过：${response.guard.violations.join('、')}` : '模型输出再次核对安全规则：通过') : '未执行'} />
            <Step state="done" title="⑥ 给出推荐" detail={response.decisionOrigin === 'model' ? '采用模型排序；AI 教练排计划时用的就是这一份' : '采用规则推荐；AI 教练排计划时用的就是这一份'} />
          </>
        )}
      </ol>
    </Frame>
  )
}

/** The executed steps of FormPilot's own coach flow, with the time each one really took. */
export function XrayFlow({ answer }: { answer: AgentAnswer }) {
  const steps = answer.provider?.steps ?? []
  const total = steps.reduce((sum, step) => sum + step.ms, 0)
  return (
    <Frame title="教练流程 · 这次回答是怎么来的" sub={`${answer.provider?.model?.label ?? '规则与知识库'} · ${total} ms`} testId="xray-flow">
      <ol className="xr-flow">
        {steps.map((step, index) => <Step key={index} state={answer.source === 'safety_rule' ? 'stop' : step.ok ? 'done' : 'warn'} title={`${index + 1}. ${step.title}`} detail={`${step.detail}${step.ms ? ` · ${step.ms} ms` : ''}`} />)}
        <Step state={answer.validation.ok ? 'done' : 'warn'} title="页面再核对一遍" detail={answer.source === 'llm' ? '数字、出处和医疗表述：通过' : '显示规则回答'} />
      </ol>
    </Frame>
  )
}
