/**
 * FormPilot Coach Flow · our own coaching workflow, shared by the page (client.ts) and the service (server/coachFlow).
 *
 *   safety rules → intent → { plan | record | knowledge | general } → one model call → answer check → (one rewrite) → result
 *
 * The service owns the prompts and the model connection (a local model, or any OpenAI-compatible endpoint); the page
 * owns the user's data. It sends the question, the recommendation its on-device decision engine computed, and — only
 * after consent and only for record questions — the record summaries its own read-only tools produced.
 * Dependency-free: the service, the page and other clients can all load it.
 */
export const COACH_FLOW_PROTOCOL = 'fp-coach-flow/1' as const
export const COACH_FLOW_RESULT = 'fp-coach-turn/1' as const
export const COACH_FLOW_LIMITS = Object.freeze({ questionChars: 2000, historyTurns: 3, bodyBytes: 96_000, recommendationBytes: 16_000, recordsBytes: 24_000, answerChars: 4000 })

export const FLOW_RECORD_TOOLS = ['read_last_training', 'compare_recent_training', 'summarize_training'] as const
export type FlowRecordTool = typeof FLOW_RECORD_TOOLS[number]

export interface FlowRecommendation { ok: boolean; error_code: string | null; summary: string; content: string }
export interface FlowRecord { name: FlowRecordTool; ok: boolean; summary: string; errorCode: string | null; content: string }

export interface CoachFlowRequest {
  protocol: typeof COACH_FLOW_PROTOCOL
  question: string
  history: Array<{ question: string; answer: string }>
  /** null = no confirmed profile. */
  recommendation: FlowRecommendation | null
  /** null = not a record question, or no consent. */
  records: FlowRecord[] | null
}

export type FlowBranch = 'plan' | 'record' | 'knowledge' | 'general'
export type FlowStepId = 'safety' | 'intent' | 'knowledge' | 'schedule' | 'model' | 'check' | 'rewrite'
/** One executed step, with its real duration; shown in the answer details and the 技术透视 view. */
export interface FlowStep { id: FlowStepId; title: string; detail: string; ok: boolean; ms: number }

export interface FlowModelInfo {
  /** Name shown to the user, e.g. 「Qwen3-4B（本机）」. */
  label: string
  /** cloud = question and the summaries above leave this computer. */
  location: 'local' | 'cloud'
}

export interface CoachFlowResult {
  contract: typeof COACH_FLOW_RESULT
  answer: string
  source: 'llm' | 'rules_fallback' | 'safety_rule'
  branch: FlowBranch | null
  issues: string[]
  fallbackReason: string | null
  /** Knowledge entries the answer may cite, by id; the page shows its own copy of each entry. */
  citations: Array<{ ref: string; chunkId: string }>
  steps: FlowStep[]
  model: FlowModelInfo | null
  elapsedMs: number
}

export type CoachFlowErrorCode = 'BAD_REQUEST' | 'BUSY' | 'RATE_LIMITED' | 'TIMEOUT' | 'CANCELLED' | 'SERVICE_UNAVAILABLE'
export type CoachFlowEvent =
  | { type: 'step'; phase: 'started'; id: FlowStepId; title: string }
  | { type: 'step'; phase: 'finished'; step: FlowStep }
  /** The whole answer so far, finished sentences only, each already past the answer check. Empty = take it back, it is being rewritten. */
  | { type: 'partial'; text: string; branch: FlowBranch; citations: CoachFlowResult['citations'] }
  | { type: 'final'; result: CoachFlowResult }
  | { type: 'error'; code: CoachFlowErrorCode }

export interface CoachFlowHealth {
  protocol: typeof COACH_FLOW_PROTOCOL
  /** no_model: the service runs but no configured model answers; it still gives rule answers. */
  status: 'ready' | 'no_model'
  models: FlowModelInfo[]
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '')
const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

/** Strict request check at the service; null = refuse. */
export function parseFlowRequest(value: unknown): CoachFlowRequest | null {
  if (!isObject(value) || value.protocol !== COACH_FLOW_PROTOCOL || typeof value.question !== 'string') return null
  const question = value.question.trim()
  if (!question || question.length > COACH_FLOW_LIMITS.questionChars) return null
  if (!Array.isArray(value.history) || value.history.length > COACH_FLOW_LIMITS.historyTurns) return null
  const history: CoachFlowRequest['history'] = []
  for (const turn of value.history) {
    if (!isObject(turn) || typeof turn.question !== 'string' || typeof turn.answer !== 'string') return null
    history.push({ question: turn.question.slice(0, 1000), answer: turn.answer.slice(0, 1500) })
  }
  let recommendation: FlowRecommendation | null = null
  if (value.recommendation !== null) {
    const r = value.recommendation
    if (!isObject(r) || typeof r.ok !== 'boolean' || typeof r.content !== 'string' || bytes(r) > COACH_FLOW_LIMITS.recommendationBytes) return null
    recommendation = { ok: r.ok, error_code: typeof r.error_code === 'string' ? r.error_code.slice(0, 60) : null, summary: text(r.summary, 200), content: r.content }
  }
  let records: FlowRecord[] | null = null
  if (value.records !== null) {
    if (!Array.isArray(value.records) || value.records.length > 3 || bytes(value.records) > COACH_FLOW_LIMITS.recordsBytes) return null
    records = []
    for (const item of value.records) {
      if (!isObject(item) || !(FLOW_RECORD_TOOLS as readonly unknown[]).includes(item.name) || typeof item.content !== 'string') return null
      records.push({ name: item.name as FlowRecordTool, ok: item.ok === true, summary: text(item.summary, 200), errorCode: typeof item.errorCode === 'string' ? item.errorCode.slice(0, 60) : null, content: item.content })
    }
  }
  return { protocol: COACH_FLOW_PROTOCOL, question, history, recommendation, records }
}

const SOURCES = new Set(['llm', 'rules_fallback', 'safety_rule'])
const BRANCHES = new Set(['plan', 'record', 'knowledge', 'general'])
const STEPS = new Set(['safety', 'intent', 'knowledge', 'schedule', 'model', 'check', 'rewrite'])

export function parseFlowModel(value: unknown): FlowModelInfo | null {
  if (!isObject(value) || typeof value.label !== 'string' || (value.location !== 'local' && value.location !== 'cloud')) return null
  return { label: value.label.slice(0, 60), location: value.location }
}

const list = (item: unknown): unknown[] => (Array.isArray(item) ? item : [])
const parseCitations = (value: unknown): CoachFlowResult['citations'] =>
  list(value).slice(0, 8).flatMap((item) => (isObject(item) && /^K\d{1,2}$/u.test(String(item.ref)) && typeof item.chunkId === 'string' ? [{ ref: String(item.ref), chunkId: item.chunkId.slice(0, 80) }] : []))

/** A part of an answer that is still being written; null = ignore it. */
export function parseFlowPartial(value: unknown): Extract<CoachFlowEvent, { type: 'partial' }> | null {
  if (!isObject(value) || value.type !== 'partial' || typeof value.text !== 'string' || value.text.length > COACH_FLOW_LIMITS.answerChars || !BRANCHES.has(String(value.branch))) return null
  return { type: 'partial', text: value.text, branch: value.branch as FlowBranch, citations: parseCitations(value.citations) }
}

/** Strict projection of the service's result at the page; null = treat as a failed turn. */
export function parseFlowResult(value: unknown): CoachFlowResult | null {
  if (!isObject(value) || value.contract !== COACH_FLOW_RESULT || typeof value.answer !== 'string' || !SOURCES.has(String(value.source))) return null
  if (value.answer.length > COACH_FLOW_LIMITS.answerChars) return null
  return {
    contract: COACH_FLOW_RESULT,
    answer: value.answer,
    source: value.source as CoachFlowResult['source'],
    branch: BRANCHES.has(String(value.branch)) ? value.branch as FlowBranch : null,
    issues: list(value.issues).slice(0, 12).map((item) => text(item, 120)),
    fallbackReason: typeof value.fallbackReason === 'string' ? value.fallbackReason.slice(0, 60) : null,
    citations: parseCitations(value.citations),
    steps: list(value.steps).slice(0, 12).flatMap((item) => (isObject(item) && STEPS.has(String(item.id)) ? [{ id: item.id as FlowStepId, title: text(item.title, 60), detail: text(item.detail, 240), ok: item.ok === true, ms: typeof item.ms === 'number' && Number.isFinite(item.ms) ? Math.max(0, Math.round(item.ms)) : 0 }] : [])),
    model: parseFlowModel(value.model),
    elapsedMs: typeof value.elapsedMs === 'number' && Number.isFinite(value.elapsedMs) ? Math.max(0, Math.round(value.elapsedMs)) : 0,
  }
}

/** Reasons that mean "no model was needed", as opposed to a model that failed. */
export const DIRECT_REASONS: ReadonlySet<string> = new Set(['NO_RECORDS', 'RECORD_COUNT', 'NO_SUCH_COMPARISON'])
