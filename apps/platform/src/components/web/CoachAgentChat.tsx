import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Activity, ArrowRight, ChevronDown, ChevronRight, Compass, RotateCw, Sparkles, Target, Trash2 } from 'lucide-react'
import { coachActionLink } from '../../features/coachLlm/actions'
import type { AgentAnswer } from '../../features/coachLlm/agent'
import { DIRECT_REASONS, type FlowModelInfo } from '../../features/coachLlm/flow/protocol'
import { agentDeployment } from '../../features/coachLlm/transport'
import { CoachOrb } from './CoachOrb'
import { XrayFlow } from './XrayPanels'
import { useXrayMode } from '../../app/xrayMode'
import type { AgentChatTurn, ChatTimelineItem, CoachAgentChatState } from './useCoachAgentChat'

/** Public demo build: the model runs on the demo server and the records are the demo's synthetic dataset. */
const DEMO = agentDeployment() === 'public-demo'

interface ExampleItem {
  text: string
  needsRecords: boolean
  hint: string
  icon: typeof Compass
}

/** The first three are the big cards and quick chips, the fourth sits in 「更多问题」. */
const EXAMPLES: ReadonlyArray<ExampleItem> = [
  { text: '我今天应该练什么？', needsRecords: false, hint: '结合画像与决策模型给出今日训练建议', icon: Compass },
  { text: '我上一次练得怎么样？主要问题在哪里？', needsRecords: true, hint: '读取授权记录并定位最主要的问题', icon: Activity },
  { text: '八段锦第二式有哪些常见错误？', needsRecords: false, hint: '检索功法知识库并附带依据引用', icon: Target },
  { text: '我最近有没有进步？', needsRecords: true, hint: '对比最近多次训练的变化趋势', icon: Activity },
]

const RECORD_QUESTION_RE = /上一次|最近.*(进步|问题|记录|报告|练得)|(?:这次|本次|刚才).*(?:训练|报告|表现)/u

const SOURCE_LABEL: Record<AgentAnswer['source'], string> = {
  llm: DEMO ? '大模型生成（在线演示服务）' : '本机大模型生成',
  rules_fallback: '规则回答（未采用模型文本）',
  safety_rule: '安全规则回答（不经过大模型）',
}

const FALLBACK_TEXT: Record<string, string> = {
  VALIDATION_FAILED: '模型回答未通过安全与证据校验',
  RATE_LIMITED: DEMO ? '演示服务请求过于频繁，请稍候再问' : '本地模型请求过于频繁',
  BUSY: DEMO ? '演示服务正在回答其他访问者的问题' : '本地模型正在回答上一个问题',
  BUDGET_EXCEEDED: '已达到今日演示额度',
  TIMEOUT: DEMO ? '演示服务响应超时' : '本地模型响应超时',
  MODEL_UNAVAILABLE: DEMO ? '演示服务的模型不可用' : '本地模型不可用',
  EMPTY_ANSWER: '模型没有给出回答',
  CANCELLED: '已取消',
  CHECK_FAILED: '模型回答没有通过核对',
  SERVICE_UNAVAILABLE: '教练服务没有启动',
  NO_MODEL: '大模型没有启动',
}

const CONSENT_COPY = DEMO
  ? '允许 AI 教练读取本演示内置的合成示例训练记录（虚构用户，不是你的数据；只读）'
  : '允许 AI 教练读取此浏览器中的热身与功法训练记录（只读、不上传、不修改；模型只看到工具整理后的分数与问题）'

/** The consent line names a cloud model whenever one may receive the summaries. */
function consentCopy(models: readonly FlowModelInfo[]): string {
  const cloud = models.find((model) => model.location === 'cloud')
  return cloud ? `允许 AI 教练读取此浏览器中的热身与功法训练记录（只读、不修改；仅在你问到训练记录时，把工具整理后的分数摘要发送给 ${cloud.label}）` : CONSENT_COPY
}

const FIXED_CARD_META: Record<string, { hint: string; icon: typeof Compass }> = {
  suitable: { hint: '结合你的目标、部位和当前状态推荐内容', icon: Compass },
  recent_issues: { hint: '结合已有训练记录定位最需要改进的环节', icon: Activity },
  next_focus: { hint: '明确接下来一阶段的重点功法与动作', icon: Target },
}

/** Who produced this answer, in user words. */
function sourceLabel(answer: AgentAnswer): string {
  const provider = answer.provider
  if (!provider) return SOURCE_LABEL[answer.source]
  if (provider.kind === 'flow') return `${provider.label} 生成，已核对数字和出处`
  return answer.source === 'safety_rule' ? SOURCE_LABEL.safety_rule : DIRECT_REASONS.has(answer.fallbackReason ?? '') ? '按你的训练记录直接回答' : '规则与知识库回答'
}

function ProviderDetails({ answer }: { answer: AgentAnswer }) {
  const provider = answer.provider
  if (!provider) return null
  const prov = provider.provenance as null | { decision_origin?: string; model_id?: string; model_version?: string }
  return (
    <div data-testid="coach-agent-provider" data-provider={provider.kind}>
      <strong>回答过程</strong>
      <ul>
        {(provider.steps ?? []).map((step, index) => <li key={index}><b>{step.title}</b><span className="tiny">{step.detail}{step.ms ? ` · ${step.ms} ms` : ''}</span></li>)}
        {prov ? <li><b>推荐来源</b><span className="tiny">{prov.decision_origin === 'model' ? `决策模型 ${prov.model_id ?? ''} ${prov.model_version ?? ''} 排序 + 规则安全筛选` : '项目规则'}</span></li> : null}
        {answer.fallbackReason && !DIRECT_REASONS.has(answer.fallbackReason) ? <li><b>没有采用大模型的原因</b><span className="tiny">{FALLBACK_TEXT[answer.fallbackReason] ?? answer.fallbackReason}</span></li> : null}
      </ul>
    </div>
  )
}

function modelName(model: string | null, label?: string | null): string {
  if (DEMO) return label || model || '演示服务模型'
  if (!model) return '本地模型'
  if (model.startsWith('qwen3:4b')) return 'Qwen3-4B-Instruct（本机）'
  return `${model}（本机）`
}

/** Model text with [K1] markers turned into citation chips. Model text is never evidence by itself. */
function AnswerText({ text, writing, onCite }: { text: string; writing: boolean; onCite: (ref: string) => void }) {
  const parts = text.split(/(\[K\d+\])/gu)
  return (
    <span style={{ whiteSpace: 'pre-wrap' }} data-testid="coach-agent-text" data-writing={writing} aria-busy={writing}>
      {parts.map((part, index) => {
        const match = /^\[(K\d+)\]$/u.exec(part)
        return match
          ? <button key={index} type="button" className="agent-cite" onClick={() => onCite(match[1])} aria-label={`查看依据 ${match[1]}`}>{match[1]}</button>
          : <span key={index}>{part}</span>
      })}
    </span>
  )
}

/** Tool execution steps: live list while in progress, folded into 1 clean line when complete. */
function StepList({ turn }: { turn: AgentChatTurn }) {
  if (!turn.steps.length && !turn.thinking && !turn.checking) return null
  const inProgress = turn.running || turn.thinking || turn.checking
  const totalElapsed = turn.steps.reduce((sum, step) => sum + (step.elapsedMs || 0), 0)
  const summaryLabel = `已完成 ${turn.steps.length} 项工具处理${totalElapsed > 0 ? ` · ${totalElapsed} ms` : ''}`
  if (!turn.steps.length && !inProgress) return null

  const stepsList = (
    <ol className="agent-steps" data-testid="coach-agent-steps" aria-label="AI 教练处理步骤">
      {turn.steps.map((step, index) => (
        <li key={index} className={`agent-step${step.pending ? ' pending' : step.ok ? ' ok' : ' fail'}`} data-tool={step.name} data-routed={step.routed ? 'true' : 'false'}>
          <span className="agent-step-dot" aria-hidden="true" />
          <span>{step.label}{step.routed ? <small> · 意图路由补充</small> : null}</span>
          <small>{step.pending ? '进行中…' : `${step.summary}${step.elapsedMs ? ` · ${step.elapsedMs} ms` : ''}`}</small>
        </li>
      ))}
      {turn.thinking ? <li className="agent-step pending" data-testid="coach-agent-drafting"><span className="agent-step-dot" aria-hidden="true" /><span>{turn.steps.length ? '根据工具结果组织回答' : '理解问题、选择工具'}</span><small>{turn.drafted ? `模型已生成 ${turn.drafted} 字，校验通过后显示…` : '本机模型推理中…'}</small></li> : null}
      {turn.checking ? <li className="agent-step pending" data-testid="coach-agent-checking"><span className="agent-step-dot" aria-hidden="true" /><span>安全与证据校验</span><small>检查医疗表述、分数出处与引用…</small></li> : null}
    </ol>
  )

  if (inProgress) return <div className="fpc-steps-fold">{stepsList}</div>

  return (
    <details className="fpc-steps-fold" data-testid="coach-agent-steps-fold">
      <summary>
        <span className="fpc-dot ok" aria-hidden="true" />
        <span>{summaryLabel}</span>
        <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
      </summary>
      {stepsList}
    </details>
  )
}

function Details({ turnId, answer, open, onToggle }: { turnId: number; answer: AgentAnswer; open: boolean; onToggle: (open: boolean) => void }) {
  const count = answer.citations.length + answer.evidence.length
  return (
    <details className="agent-details" open={open} onToggle={(event) => onToggle((event.currentTarget as HTMLDetailsElement).open)} data-testid="coach-agent-details">
      <summary>依据与来源{count ? `（${count}）` : ''}</summary>
      {answer.citations.length ? (
        <div data-testid="coach-agent-citations">
          <strong>知识库条目</strong>
          <ul>
            {answer.citations.map((c) => (
              <li key={c.ref} id={`agent-cite-${turnId}-${c.ref}`}>
                <b>[{c.ref}] {c.title}</b>
                <span className="tiny">来源：{c.source} · {c.verification}{c.url ? <> · <a href={c.url} target="_blank" rel="noreferrer noopener">原文链接</a></> : null}</span>
                <span className="agent-cite-text">{c.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {answer.evidence.length ? (
        <div data-testid="coach-agent-evidence">
          <strong>数据证据</strong>
          <ul>{answer.evidence.map((e, index) => <li key={index}><b>{e.label}</b><span className="tiny">{e.detail}</span></li>)}</ul>
        </div>
      ) : null}
      {answer.tools.length ? (
        <div>
          <strong>工具调用</strong>
          <ul>{answer.tools.map((t, index) => <li key={index}><b>{t.name}</b> <code>{JSON.stringify(t.arguments)}</code><span className="tiny">{t.ok ? '成功' : `失败：${t.errorCode}`} · {t.summary} · {t.elapsedMs} ms{t.routed ? ' · 由意图路由补充调用' : ''}</span></li>)}</ul>
        </div>
      ) : null}
      <ProviderDetails answer={answer} />
      <p className="tiny">
        {answer.provider?.kind === 'flow' ? `模型：${answer.provider.label} · 总耗时 ${answer.metrics.totalMs} ms`
          : answer.source === 'llm' ? `模型：${modelName(answer.metrics.model)} · 首字 ${answer.metrics.ttftMs ?? '—'} ms · 总耗时 ${answer.metrics.totalMs} ms · ${answer.metrics.rounds} 轮 · 输出 ${answer.metrics.outputTokens} tokens${answer.metrics.tokensPerSecond ? ` · ${answer.metrics.tokensPerSecond} tokens/s` : ''}` : `总耗时 ${answer.metrics.totalMs} ms`}
        {answer.validation.issues.length ? ` · 校验：${answer.validation.issues.join('、')}` : ' · 校验通过'}
      </p>
      <p className="tiny">模型文本不作为证据；分数、比较结论和推荐只来自上面的工具结果。模型回答先通过安全与证据校验才显示，未通过时显示规则回答。{answer.provider?.model?.location === 'cloud' ? `问题、你在本页确认的推荐，以及（仅在你勾选授权且问到训练记录时）工具整理后的记录摘要，会经本机教练服务发送给 ${answer.provider.model.label}；不发送视频、骨骼数据或完整历史。` : DEMO ? '在线演示：问题与工具整理后的合成示例数据会发送到演示服务器上的模型；本演示不含任何真实训练记录。' : '模型在本机运行，不上传问题或训练记录。'}</p>
    </details>
  )
}

export interface FixedPromptItem {
  id: string
  label: string
  disabled?: boolean
  onSelect: () => void
}

/**
 * AI Coach Q&A — centered 820px reading column:
 * - coach service (or its rules) ready: the 3 big cards and quick chips ask it directly; 「更多问题」 holds the 4th example and the 5 fixed questions labelled 「本机回答」.
 * - otherwise the cards and chips use the fixed questions; with the on-device agent ready, the examples sit inside 「更多问题」.
 * - Asking about training records without consent highlights the consent checkbox & prompts first without auto-checking or sending.
 */
export function CoachAgentChat({ chat, timeline = [], fixedPrompts = [], initialDraft = '', fromReport = false, hasProfile = false, recordsConsent, onRecordsConsent }: {
  chat: CoachAgentChatState
  /** Prefilled question (from a report link); never sent automatically. */
  initialDraft?: string
  /** True when the user arrived from a training report link (`?from=report&session=`). */
  fromReport?: boolean
  /** Whether a confirmed recommendation profile is already loaded. */
  hasProfile?: boolean
  /** Page-owned consent for the chat's record tools. */
  recordsConsent: boolean
  onRecordsConsent: (value: boolean) => void
  /** Fixed-question answers rendered by the page; merged with agent turns by `at`. */
  timeline?: ChatTimelineItem[]
  /** Fixed-question items supplied by the page. */
  fixedPrompts?: FixedPromptItem[]
}) {
  const { health, flow, provider, turns, ready, busy, ask, clear, refresh, ensureHealth } = chat
  /** FormPilot's own coach service (or its rules): every question can be asked, so the cards ask it directly. */
  const usesFlow = provider === 'flow' || provider === 'rules'
  const xray = useXrayMode()
  useEffect(() => { ensureHealth() }, [ensureHealth])
  const [draft, setDraft] = useState(initialDraft)
  const [consentWarn, setConsentWarn] = useState(false)
  const [openDetails, setOpenDetails] = useState<Record<number, boolean>>({})
  const moreRef = useRef<HTMLDetailsElement>(null)
  const consentRef = useRef<HTMLLabelElement>(null)
  const streamEnd = useRef<HTMLDivElement>(null)
  const last = turns.length ? turns[turns.length - 1] : null
  const lastProgress = last ? `${last.steps.length}:${last.checking}:${last.text.length}` : ''
  useEffect(() => { streamEnd.current?.scrollIntoView?.({ block: 'nearest' }) }, [turns.length, timeline.length, lastProgress])
  useEffect(() => { if (recordsConsent) setConsentWarn(false) }, [recordsConsent])

  const promptForConsent = () => {
    setConsentWarn(true)
    consentRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }

  const askCoach = (question: string, needsRecords = false) => {
    if ((needsRecords || (usesFlow && RECORD_QUESTION_RE.test(question))) && !recordsConsent) {
      promptForConsent()
      return
    }
    setConsentWarn(false)
    void ask(question)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!draft.trim()) return
    if (usesFlow && (showCenteredReportCard || RECORD_QUESTION_RE.test(draft)) && !recordsConsent) {
      promptForConsent()
      return
    }
    setConsentWarn(false)
    const text = draft
    setDraft('')
    void ask(text)
  }

  const cite = (id: number, ref: string) => {
    setOpenDetails((value) => ({ ...value, [id]: true }))
    window.setTimeout(() => document.getElementById(`agent-cite-${id}-${ref}`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 50)
  }

  const shortStatus = ready && usesFlow ? provider === 'flow' ? (flow!.models[0].location === 'cloud' ? '云端回答' : '本机回答') : '规则回答'
    : DEMO
    ? health === null ? '连接中…' : ready ? '在线演示就绪' : '演示暂不可用'
    : health === null ? '连接中…' : ready ? '本机回答' : '本机未连接'

  const statusText = ready && usesFlow ? provider === 'flow'
      ? `${flow!.models[0].label} 已就绪 · ${flow!.models[0].location === 'cloud' ? '经本机教练服务调用' : '本机推理，不联网'}`
      : '大模型没有启动，现在用规则和知识库回答，照样可以提问'
    : DEMO
    ? health === null ? '正在连接在线演示模型…'
      : ready ? `${modelName(health.model, health.label)} 已就绪 · 在线演示：问题与合成示例数据发送到演示服务器上的模型`
        : '在线演示模型暂不可用（服务未开启或已达到额度）· 固定五问仍可使用'
    : health === null ? '正在连接本地 AI 模型…'
    : ready ? `${modelName(health.model)} ${health.warm === 'loading' ? '正在载入显存（首次约 40 秒），可以先提问' : health.warm === 'warm' ? '已就绪' : '可用（若未载入，首个回答需额外等待模型加载）'} · 本机推理，不联网`
      : health.status === 'disabled' ? '本构建未启用本地大模型 · 请使用固定五问'
      : health.status === 'model_unavailable' ? '本地模型服务已启动，但固定的模型文件未通过校验'
        : '本地 AI 模型未连接 · 自由提问暂不可用，固定五问仍可使用'

  const statusDotClass = provider === 'rules' ? 'wait' : ready ? 'ok' : health === null ? 'wait' : 'off'

  const directCards = usesFlow && ready
  const primaryExamples = EXAMPLES.slice(0, 3)
  const extraExample = EXAMPLES[3]
  const primaryFixed = fixedPrompts.slice(0, 3)
  const extraFixed = fixedPrompts.slice(3)

  const canRefresh = provider === 'rules' ? ready : !ready && health !== null && health.status !== 'disabled'
  const hasConversation = turns.length > 0 || timeline.length > 0
  const showCenteredReportCard = fromReport && !hasConversation

  const closeMore = () => { if (moreRef.current) moreRef.current.open = false }

  const moreDropdown = (direction: 'up' | 'down' | 'center') => {
    const fixedList = directCards ? fixedPrompts : extraFixed
    const hasExamples = directCards || ready
    if (!fixedList.length && !hasExamples) return null
    return (
      <details ref={moreRef} className="fpc-more" data-testid="coach-prompts-more">
        <summary className="fpc-prompt-chip">
          <span>更多问题</span>
          <ChevronDown size={14} strokeWidth={1.7} aria-hidden="true" />
        </summary>
        <div className={`fpc-more-menu${direction === 'up' ? ' is-up' : direction === 'center' ? ' is-center' : ''}`}>
          {directCards && extraExample ? (
            <button
              type="button"
              className="fpc-more-item"
              disabled={busy}
              onClick={() => { closeMore(); askCoach(extraExample.text, extraExample.needsRecords) }}
              data-testid="coach-agent-example"
            >
              <span>{extraExample.text}</span>
            </button>
          ) : null}
          {directCards && fixedList.length ? <div className="fpc-more-sep" aria-hidden="true" /> : null}
          {fixedList.map((item) => (
            <button
              key={item.id}
              type="button"
              className="fpc-more-item"
              disabled={item.disabled}
              onClick={() => { item.onSelect(); closeMore() }}
              data-testid={`coach-ask-${item.id}`}
            >
              <span>{item.label}</span>
              <span className="fpc-more-tag">本机回答</span>
            </button>
          ))}
          {!directCards && ready ? (
            <>
              <div className="fpc-more-sep" aria-hidden="true" />
              {EXAMPLES.map((item) => (
                <button
                  key={item.text}
                  type="button"
                  className="fpc-more-item"
                  disabled={busy}
                  onClick={() => { closeMore(); askCoach(item.text, item.needsRecords) }}
                  data-testid="coach-agent-example"
                >
                  <span>{item.text}</span>
                </button>
              ))}
            </>
          ) : null}
        </div>
      </details>
    )
  }

  const quickBar = (moreDirection: 'up' | 'down' | 'center') => (
    <div className="fpc-prompt-bar" role="group" aria-label={directCards ? '快捷提问' : '固定问题'}>
      {directCards
        ? primaryExamples.map((item) => (
          <button
            key={item.text}
            type="button"
            className="fpc-prompt-chip"
            disabled={busy}
            onClick={() => askCoach(item.text, item.needsRecords)}
            data-testid="coach-agent-example"
          >
            {item.text}
          </button>
        ))
        : primaryFixed.map((item) => (
          <button
            key={item.id}
            type="button"
            className="fpc-prompt-chip"
            disabled={item.disabled}
            onClick={item.onSelect}
            data-testid={`coach-ask-${item.id}`}
          >
            {item.label}
          </button>
        ))}
      {moreDropdown(moreDirection)}
    </div>
  )

  const composerControls = (
    <>
      {consentWarn && !recordsConsent ? (
        <div className="fpc-consent-alert" role="alert" data-testid="coach-consent-prompt">
          该问题需要读取本机训练记录：请先勾选下方授权，再点击提问或发送。
        </div>
      ) : null}
      {ready ? (
        <label ref={consentRef} className={`fpc-consent${(fromReport || consentWarn) && !recordsConsent ? ' is-highlighted' : ''}`} data-testid="coach-agent-consent">
          <input type="checkbox" checked={recordsConsent} onChange={(event) => onRecordsConsent(event.target.checked)} />
          <span>{consentCopy(flow?.models ?? [])}</span>
        </label>
      ) : null}
      <form className="fpc-input-row" onSubmit={submit}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={300}
          disabled={!ready || busy}
          placeholder={ready ? '自由提问：训练表现、进步、推荐、功法要领…' : health?.status === 'disabled' ? '本构建未启用自由提问' : DEMO ? '在线演示模型暂不可用' : '自由提问需要本地 AI 模型 · 请先启动本地模型服务'}
          aria-label="自由提问"
          data-testid="coach-agent-input"
        />
        {busy ? (
          <button className="fpc-btn fpc-btn-glass" type="button" onClick={chat.cancel} data-testid="coach-agent-cancel">停止</button>
        ) : (
          <button className="fpc-btn fpc-btn-dark" type="submit" disabled={!ready || !draft.trim()} data-testid="coach-agent-send">
            {showCenteredReportCard ? <Sparkles size={15} style={{ color: '#d9f54a' }} aria-hidden="true" /> : null}
            <span>发送</span>
          </button>
        )}
      </form>
    </>
  )

  return (
    <>
      <header className="fpc-pane-head">
        <div className="fpc-pane-head-left">
          <h2>问答</h2>
          <div className="fpc-status-inline" data-testid="coach-agent-status" data-status={ready && usesFlow ? provider === 'flow' ? 'ready' : 'rules' : health?.status ?? 'checking'}>
            <details>
              <summary>
                <span className={`fpc-dot ${statusDotClass}`} aria-hidden="true" />
                <span>{shortStatus}</span>
                <ChevronDown size={14} strokeWidth={1.7} aria-hidden="true" />
              </summary>
              <div className="fpc-status-popover">{statusText}</div>
            </details>
          </div>
        </div>
        <div className="fpc-pane-head-right">
          {canRefresh ? (
            <button type="button" className="fpc-btn fpc-btn-ghost" onClick={refresh}>
              <RotateCw size={14} strokeWidth={1.7} aria-hidden="true" />
              重新检测
            </button>
          ) : null}
          {turns.length > 0 && !busy ? (
            <button type="button" className="fpc-btn fpc-btn-ghost" onClick={clear} data-testid="coach-agent-clear">
              <Trash2 size={14} strokeWidth={1.7} aria-hidden="true" />
              清空对话
            </button>
          ) : null}
        </div>
      </header>

      <div className="fpc-chat-stage">
        <div className="fpc-chat-inner" data-testid="coach-chat">
          {showCenteredReportCard ? (
            <div className="fpc-report-center">
              <section className="fpc-report-card" data-testid="coach-report-composer" aria-label="从训练报告向 AI 教练提问">
                <div className="fpc-report-card-head">
                  <CoachOrb variant="avatar" size="md" animate={true} />
                  <div>
                    <span className="fpc-pill fpc-pill-blue">来自训练报告</span>
                    <h3 style={{ marginTop: 6 }}>带着本次训练结果，调整下一阶段计划</h3>
                    {ready && !recordsConsent ? (
                      <p role="status" data-testid="coach-report-consent-hint">
                        已从训练报告带入问题：请先勾选下方授权，AI 教练才能读取本次报告并为你调整计划。
                      </p>
                    ) : (
                      <p>已带入本次报告问题，确认下方内容后点击发送。</p>
                    )}
                  </div>
                </div>
                {composerControls}
              </section>
              {quickBar('down')}
            </div>
          ) : !hasConversation ? (
            <section className="fpc-empty-hero" data-testid="coach-chat-empty" aria-label="开始向 AI 教练提问">
              <div className="fpc-empty-orb-wrap">
                <div className="fpc-empty-orb-halo" aria-hidden="true" />
                <CoachOrb variant="avatar" animate={true} />
              </div>
              <h3 className="fpc-empty-title">{hasProfile ? '你好，今天想练点什么？' : '欢迎来到 FormPilot AI 教练'}</h3>
              <p className="fpc-empty-sub">
                {directCards
                  ? '点一个问题直接问，或在下面输入你自己的问题。'
                  : hasProfile
                    ? '已载入你的推荐画像。可以选一张下面的问题卡快速开始，或在下方直接自由提问。'
                    : '在左侧「画像」确认目标与关注部位即可获得个性化推荐，也可以直接在下方询问功法要领。'}
              </p>
              <div className="fpc-empty-cards" role="group" aria-label={directCards ? '直接提问' : '固定问题'}>
                {directCards
                  ? primaryExamples.map((item) => {
                    const Icon = item.icon
                    return (
                      <button
                        key={item.text}
                        type="button"
                        className="fpc-qcard"
                        disabled={busy}
                        onClick={() => askCoach(item.text, item.needsRecords)}
                        data-testid="coach-agent-example"
                      >
                        <span className="fpc-qcard-icon" aria-hidden="true"><Icon size={17} strokeWidth={1.8} /></span>
                        <strong>{item.text}</strong>
                        <span>{item.hint}</span>
                      </button>
                    )
                  })
                  : primaryFixed.map((item) => {
                    const meta = FIXED_CARD_META[item.id] ?? { hint: '点击立即查看本机推荐回答', icon: Sparkles }
                    const Icon = meta.icon
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="fpc-qcard"
                        disabled={item.disabled}
                        onClick={item.onSelect}
                        data-testid={`coach-ask-${item.id}`}
                      >
                        <span className="fpc-qcard-icon" aria-hidden="true"><Icon size={17} strokeWidth={1.8} /></span>
                        <strong>{item.label}</strong>
                        <span>{meta.hint}</span>
                      </button>
                    )
                  })}
              </div>
              <div className="fpc-empty-more-row">{moreDropdown('center')}</div>
            </section>
          ) : (
            [
              ...timeline,
              ...turns.map((turn): ChatTimelineItem => {
                const actionLinks = (turn.answer?.actions ?? []).map(coachActionLink).filter((item): item is NonNullable<typeof item> => item !== null)
                return {
                  at: turn.at,
                  key: `agent-${turn.id}`,
                  node: (
                    <div className="fpc-msg-group" data-testid="coach-agent-turn">
                      <div className="fpc-msg-user">{turn.question}</div>
                      <div className="fpc-msg-coach-row">
                        <CoachOrb variant="avatar" size="sm" animate={false} />
                        <div className="fpc-msg-coach" data-testid="coach-agent-answer" data-source={turn.answer?.source ?? 'running'} data-provider={turn.answer?.provider?.kind ?? 'local'}>
                          {xray && turn.answer?.provider?.steps?.length ? <XrayFlow answer={turn.answer} /> : null}
                          <StepList turn={turn} />
                          {turn.answer?.notice ? <div className="notice" style={{ margin: '0 0 6px' }}>{turn.answer.notice}</div> : null}
                          {turn.text ? <AnswerText text={turn.text} writing={turn.running} onCite={(ref) => cite(turn.id, ref)} /> : turn.running ? null : <span>（没有回答）</span>}
                          {actionLinks.length ? (
                            <div className="fpc-action-list" data-testid="coach-agent-actions">
                              {actionLinks.map((link) => (
                                <a key={link.href} className="fpc-action-card" href={link.href} data-testid={`coach-action-${link.entryId}`}>
                                  <span className="fpc-action-title">{link.title}</span>
                                  <span className="fpc-action-cta">{link.label} <ArrowRight size={12} style={{ display: 'inline', verticalAlign: '-1px' }} aria-hidden="true" /></span>
                                </a>
                              ))}
                            </div>
                          ) : null}
                          {turn.answer ? (
                            <>
                              <div className="fpc-msg-meta">
                                <span className="fpc-source-pill" data-testid="coach-agent-source">
                                  {sourceLabel(turn.answer)}
                                  {turn.answer.source === 'llm' && !turn.answer.provider ? ` · ${modelName(turn.answer.metrics.model, health?.label)}` : ''}
                                  {turn.answer.fallbackReason && turn.answer.provider?.kind !== 'flow_rules' ? ` · ${FALLBACK_TEXT[turn.answer.fallbackReason] ?? turn.answer.fallbackReason}` : ''}
                                </span>
                              </div>
                              <Details turnId={turn.id} answer={turn.answer} open={Boolean(openDetails[turn.id])} onToggle={(open) => setOpenDetails((value) => ({ ...value, [turn.id]: open }))} />
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ),
                }
              }),
            ].sort((a, b) => a.at - b.at).map((item) => <div key={item.key}>{item.node}</div>)
          )}
          <div ref={streamEnd} />
        </div>
      </div>

      {!showCenteredReportCard ? (
        <div className="fpc-dock">
          <div className="fpc-dock-inner">
            {hasConversation ? quickBar('up') : null}
            <div className="fpc-composer-box">
              {composerControls}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
