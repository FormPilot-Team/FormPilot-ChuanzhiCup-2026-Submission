import { resolveCoachDecisionRuntime } from '../../../app/coachDecisionConfig'
import { actionsForGames, actionsFromProvenance } from '../actions'
import type { AgentAnswer, AgentProviderInfo, AgentRunEvent, AgentToolTrace } from '../agent'
import { classifyQuestion, MEDICAL_NOTICE } from '../guard'
import type { AgentToolName } from '../protocol'
import { buildRecommendationEnvelope, type DecisionRuntime } from '../recommendationEnvelope'
import { linkEntities } from '../retrieval'
import { citationSource, executeAgentTool, toolLabel, type AgentToolContext, type ToolExecution } from '../tools'
import { cloudDecisionInput } from '../turnInputs'
import { checkFlowAnswer, flowContext, flowRuleAnswer, flowSafetyAnswer, questionInContext } from './context'
import { coachFlowUrl } from './health'
import { flowIntent } from './intent'
import { COACH_FLOW_PROTOCOL, parseFlowPartial, parseFlowResult, type CoachFlowEvent, type CoachFlowRequest, type CoachFlowResult, type FlowRecord } from './protocol'
import { recordCalls } from './records'

/**
 * Page side of the FormPilot Coach Flow. It prepares the user's own data on this device, asks the coach service, and
 * checks the reply again with the same rules before anything is shown. Without the service the same facts are answered
 * by rule, so a question always gets an answer.
 */
export interface CoachFlowTurnOptions {
  context: AgentToolContext
  history?: ReadonlyArray<{ question: string; answer: string }>
  signal?: AbortSignal
  onEvent?: (event: AgentRunEvent) => void
  /** false = the service is known to be down: answer by rule at once. */
  service?: boolean
  base?: string
  fetcher?: typeof fetch
  now?: () => number
  decisionRuntime?: DecisionRuntime
}

async function readEvents(response: Response, onEvent: (event: CoachFlowEvent) => void): Promise<void> {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const flush = (line: string) => { if (line.trim()) onEvent(JSON.parse(line) as CoachFlowEvent) }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    for (let index = buffer.indexOf('\n'); index >= 0; index = buffer.indexOf('\n')) { flush(buffer.slice(0, index)); buffer = buffer.slice(index + 1) }
  }
  flush(buffer)
}

const trace = (execution: ToolExecution): AgentToolTrace => ({ name: execution.call.name, label: toolLabel(execution.call.name), arguments: execution.call.arguments, ok: execution.ok, summary: execution.summary, errorCode: execution.errorCode, elapsedMs: execution.elapsedMs, routed: false })

export async function runCoachFlowTurn(rawQuestion: string, options: CoachFlowTurnOptions): Promise<AgentAnswer> {
  const now = options.now ?? (() => performance.now())
  const started = now()
  const emit = (event: AgentRunEvent) => options.onEvent?.(event)
  const question = rawQuestion.trim().slice(0, 2000)
  const { flags } = classifyQuestion(question)
  const metrics = (model: string | null, modelMs: number): AgentAnswer['metrics'] => ({ rounds: 1, ttftMs: null, totalMs: Math.round(now() - started), modelMs, promptTokens: 0, outputTokens: 0, model, tokensPerSecond: null })
  const finish = (answer: Omit<AgentAnswer, 'flags' | 'metrics'>, model: string | null = null, modelMs = 0): AgentAnswer => {
    const final = { ...answer, flags, metrics: metrics(model, modelMs) }
    emit({ type: 'final', answer: final })
    return final
  }
  // These never leave the page.
  const safety = flowSafetyAnswer(question)
  if (safety) {
    return finish({ text: safety.answer, source: 'safety_rule', notice: null, validation: { ok: true, issues: [] }, fallbackReason: null, citations: [], evidence: [], tools: [],
      provider: { kind: 'flow_rules', label: '安全规则', runtime: null, error: null, toolOrigins: {}, provenance: null, cloudSource: 'safety_rule', model: null, steps: [{ id: 'safety', title: '安全检查', detail: `${safety.reason}，不问模型`, ok: true, ms: 0 }] } })
  }
  emit({ type: 'thinking', round: 0 })
  const history = (options.history ?? []).slice(-3).map((turn) => ({ question: turn.question.slice(0, 1000), answer: turn.answer.slice(0, 1500) }))
  const intent = flowIntent(questionInContext(question, history))

  const executions: ToolExecution[] = []
  if (intent === 'record') {
    for (const call of recordCalls(question, options.context)) {
      emit({ type: 'tool_start', name: call.name, label: toolLabel(call.name), arguments: call.arguments })
      const execution = await executeAgentTool(call, options.context)
      executions.push(execution)
      emit({ type: 'tool_end', trace: trace(execution) })
    }
  }
  const envelope = await buildRecommendationEnvelope(cloudDecisionInput(options.context), options.decisionRuntime ?? resolveCoachDecisionRuntime())
  const request: CoachFlowRequest = {
    protocol: COACH_FLOW_PROTOCOL, question, history,
    recommendation: envelope ? { ok: envelope.ok, error_code: envelope.error_code, summary: envelope.summary, content: envelope.content } : null,
    records: executions.length ? executions.map((item): FlowRecord => ({ name: item.call.name as FlowRecord['name'], ok: item.ok, summary: item.summary, errorCode: item.errorCode, content: item.content })) : null,
  }

  let result: CoachFlowResult | null = null
  let error: string | null = options.service === false ? 'SERVICE_UNAVAILABLE' : null
  if (!error) {
    try {
      const response = await (options.fetcher ?? fetch)(`${options.base ?? coachFlowUrl()}/v1/coach/flow/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal: options.signal })
      if (!response.ok || !response.body) error = ((await response.json().catch(() => ({}))) as { error?: string }).error ?? 'SERVICE_UNAVAILABLE'
      else {
        // The same check as for the finished answer, on the same facts, before a part of it is shown.
        let facts: { key: string; context: ReturnType<typeof flowContext> } | null = null
        const passes = (part: NonNullable<ReturnType<typeof parseFlowPartial>>) => {
          const key = `${part.branch} ${part.citations.map((item) => item.chunkId).join(' ')}`
          if (facts?.key !== key) facts = { key, context: flowContext(request, part.branch, part.citations) }
          return checkFlowAnswer(part.text, question, facts.context).ok
        }
        await readEvents(response, (event) => {
          if (event.type === 'partial') {
            const part = parseFlowPartial(event)
            if (part && (!part.text || passes(part))) emit({ type: 'partial', text: part.text })
            return
          }
          if (event.type === 'final') result = parseFlowResult(event.result)
          else if (event.type === 'error') error = event.code
          else if (event.type === 'step' && event.phase === 'started') {
            if (event.id === 'knowledge') { emit({ type: 'tool_start', name: 'search_knowledge', label: toolLabel('search_knowledge'), arguments: {} }) }
            else if (event.id === 'check') emit({ type: 'checking' })
          } else if (event.type === 'step' && event.step.id === 'knowledge') {
            emit({ type: 'tool_end', trace: { name: 'search_knowledge', label: toolLabel('search_knowledge'), arguments: {}, ok: event.step.ok, summary: event.step.detail, errorCode: event.step.ok ? null : 'NO_MATCH', elapsedMs: event.step.ms, routed: false } })
          }
        })
        if (!result && !error) error = 'SERVICE_UNAVAILABLE'
      }
    } catch { error = options.signal?.aborted ? 'CANCELLED' : 'SERVICE_UNAVAILABLE' }
  }
  if (error === 'CANCELLED') return finish({ text: '已停止回答。', source: 'rules_fallback', notice: null, validation: { ok: false, issues: ['CANCELLED'] }, fallbackReason: 'CANCELLED', citations: [], evidence: [], tools: [] })

  const reply = result as CoachFlowResult | null
  const branch = reply?.branch ?? intent ?? 'general'
  const context = flowContext(request, branch, reply?.citations)
  const citations = context.knowledge.map(({ ref, chunk }) => ({ ref, chunkId: chunk.id, title: chunk.title, text: chunk.text, ...citationSource(chunk) }))
  const planned = branch === 'plan' && envelope
  const tools: AgentToolTrace[] = [
    ...executions.map(trace),
    ...(planned ? [{ name: 'recommend_training' as AgentToolName, label: toolLabel('recommend_training'), arguments: {}, ok: envelope.ok, summary: envelope.summary, errorCode: envelope.error_code, elapsedMs: 0, routed: false }] : []),
    ...(context.knowledge.length ? [{ name: 'search_knowledge' as AgentToolName, label: toolLabel('search_knowledge'), arguments: {}, ok: true, summary: `找到 ${context.knowledge.length} 条资料`, errorCode: null, elapsedMs: reply?.steps.find((step) => step.id === 'knowledge')?.ms ?? 0, routed: false }] : []),
  ]
  const shared = {
    notice: flags.includes('medical') ? MEDICAL_NOTICE : null, citations, tools,
    evidence: [...executions.flatMap((item) => item.evidence), ...(planned ? envelope.evidence : [])],
    actions: context.game ? actionsForGames(context.knowledge, new Set(context.knowledge.flatMap(({ chunk }) => chunk.subject ?? [])))
      : planned ? actionsFromProvenance(envelope.provenance) : branch === 'knowledge' ? actionsForGames(context.knowledge, linkEntities(question).subjects) : [],
  }
  const provider = (kind: 'flow' | 'flow_rules'): AgentProviderInfo => ({
    kind, label: reply?.model?.label ?? '本机规则与知识库', runtime: null, error, toolOrigins: {}, provenance: planned ? { ...envelope.provenance } : null,
    cloudSource: reply?.source ?? null, steps: reply?.steps ?? [], model: reply?.model ?? null,
  })
  if (reply?.source === 'llm') {
    const checked = checkFlowAnswer(reply.answer, question, context)
    if (checked.ok) return finish({ ...shared, text: checked.text, source: 'llm', validation: { ok: true, issues: checked.issues }, fallbackReason: null, provider: provider('flow') }, reply.model?.label ?? null, reply.elapsedMs)
    return finish({ ...shared, text: flowRuleAnswer(request, branch, context), source: 'rules_fallback', validation: { ok: false, issues: checked.issues }, fallbackReason: 'VALIDATION_FAILED', provider: provider('flow_rules') }, null, reply.elapsedMs)
  }
  if (reply?.source === 'safety_rule') return finish({ ...shared, citations: [], tools: [], evidence: [], actions: [], text: reply.answer, source: 'safety_rule', validation: { ok: true, issues: [] }, fallbackReason: null, provider: provider('flow_rules') })
  return finish({ ...shared, text: flowRuleAnswer(request, branch, context), source: 'rules_fallback', validation: { ok: reply !== null, issues: reply?.issues ?? [] }, fallbackReason: reply?.fallbackReason ?? error, provider: provider('flow_rules') })
}
