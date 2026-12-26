import { analyzeTraining } from '../analysis'
import type { CoachDecisionInput, CoachDecisionResponse } from '../coachAgent/decisionModel/engine/contract'
import { createCoachToolDispatcher } from '../coachAgent/dispatcher'
import type { DispatchReceipt } from '../coachAgent/dispatchTypes'
import type { SessionKind } from '../coachAgent/readerTypes'
import { gameLineUp } from '../coachAgent/recommendation/games'
import { createCoachSessionReader } from '../coachAgent/sessionReader'
import { DEMO_RECORD_NOTE, isDemoRecordId } from '../demoData/demoData'
import { exerciseRegistry } from '../exercises/registry'
import type { ExerciseId } from '../exercises/types'
import { ROUTINE_PROGRAMS, findRoutineProgram } from '../routines/programs'
import { buildRoutineReport, SIMILARITY_BAND_LABEL } from '../routines/report/routineReport'
import { chapterDisplayName, formatClock, scopeTitle } from '../routines/scope'
import { ROUTINE_SESSION_STORAGE_KEY } from '../routines/session/RoutineSessionRepository'
import type { RoutineSessionRecord } from '../routines/session/types'
import { SESSION_STORAGE_KEY } from '../training/LocalStorageTrainingSessionRepository'
import type { TrainingSessionState } from '../training/types'
import { ISLAND_GAMES, readGames } from '../island/session'
import { VERIFICATION_LABEL, type KnowledgeChunk, type KnowledgeTopic } from './knowledge'
import type { AgentToolCall, AgentToolName } from './protocol'
import { normalizeQuery, retrieveKnowledge } from './retrieval'

/**
 * Trusted, read-only tool execution for the V1.2 agent. Authorization comes from the page (the user's consent and
 * confirmed profile), never from model arguments. Record tools go through the existing Dispatcher (authorization by
 * session id, reader validation, native comparison gates) and then the report pages' own analysis, so every number the
 * model sees is the number the report shows. Results are projected to compact JSON for the model and, separately, to
 * evidence/citation records for the UI. Nothing here writes storage, changes a score or controls training.
 */

export interface AgentToolContext {
  storage: Pick<Storage, 'getItem'> | null
  now: () => number
  /** The user ticked 「允许读取此浏览器中的训练记录」 on this page. Trusted page state only. */
  recordsConsent: boolean
  /** Runs the page's decision runtime on the confirmed profile; null = no confirmed profile yet. */
  recommend: () => CoachDecisionResponse | null
  /**
   * The fp-coach-decision/v1 envelope behind `recommend` (confirmed profile, plus chapter-level history only when the
   * user chose 本机记录 on the page). The recommendation tool names further suitable games from its profile; the
   * decision engine runs on it in this browser and only the resulting recommendation goes to the coach service.
   * Absent / null = no confirmed profile.
   */
  decisionInput?: () => unknown
  /** Motion Games Lab service availability as probed by the page; null = unknown. */
  gamesAvailable: boolean | null
  /**
   * Public demo only: the records come from the demo's bundled synthetic dataset (a fictional user). Added to every
   * record result and its evidence so neither the model nor the visitor can take them for the visitor's own data.
   */
  datasetNote?: string
  /** The record a report page handed over (`?from=report&session=`); read instead of the latest one of its kind. */
  focusSessionId?: string | null
}

export interface ToolCitation { ref: string; chunkId: string; title: string; text: string; source: string; verification: string; url: string | null }
export interface ToolEvidence { kind: 'record' | 'comparison' | 'recommendation' | 'catalog'; label: string; detail: string }

export interface ToolExecution {
  call: AgentToolCall
  ok: boolean
  /** JSON string given to the model as the tool message. */
  content: string
  errorCode: string | null
  /** One line for the progress UI. */
  summary: string
  citations: ToolCitation[]
  evidence: ToolEvidence[]
  elapsedMs: number
}

const TOOL_LABEL: Readonly<Record<AgentToolName, string>> = Object.freeze({
  search_knowledge: '检索功法知识库',
  get_catalog: '读取内容目录',
  recommend_training: '生成训练推荐（决策模型 / 规则）',
  read_last_training: '读取最近一次训练记录',
  compare_recent_training: '比较近期训练记录',
  summarize_training: '统计训练次数和时长',
})
export function toolLabel(name: AgentToolName): string { return TOOL_LABEL[name] }

function exerciseName(id: string): string {
  return exerciseRegistry.get(id as ExerciseId)?.displayName ?? id
}

/** Report trend codes in the words the report page uses; the model never sees raw codes. */
const TREND_TEXT: Readonly<Record<string, string>> = Object.freeze({ IMPROVED: '提升', STABLE: '持平', DECLINED: '下降', up: '提升', flat: '基本持平', down: '下降' })
export function trendText(trend: string | null | undefined): string { return trend ? TREND_TEXT[trend] ?? '—' : '—' }

function dateText(epoch: number): string {
  const d = new Date(epoch)
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const SOURCE_TEXT: Record<string, string> = { live: '摄像头实时训练', demo: '演示模式', synthetic: '合成测试数据', unknown: '来源未知' }

export function citationSource(chunk: KnowledgeChunk): { source: string; verification: string; url: string | null } {
  const first = chunk.citations[0]
  const names = chunk.citations.map((c) => (c.organization && c.organization !== 'FormPilot' ? `${c.organization}《${c.label.replace(/^《|》$/gu, '')}》` : c.label))
  return { source: [...new Set(names)].join('；'), verification: VERIFICATION_LABEL[first.verification], url: first.url }
}

function fail(call: AgentToolCall, code: string, message: string, started: number): ToolExecution {
  return { call, ok: false, content: JSON.stringify({ ok: false, error: code, message }), errorCode: code, summary: message, citations: [], evidence: [], elapsedMs: Math.round(performance.now() - started) }
}

// ---- search_knowledge -----------------------------------------------------------------------------------------------

/** A chapter label the question names but the routine does not have (e.g. 八段锦第十二式). */
function missingChapterNote(query: string, topics: readonly string[]): string | null {
  const text = normalizeQuery(query)
  for (const program of ROUTINE_PROGRAMS) {
    if (!topics.includes(program.id) && !text.includes(program.title)) continue
    for (const match of text.matchAll(/第([一二三四五六七八九十]+)(式|势|戏|动)/gu)) {
      if (!program.chapters.some((chapter) => chapter.label === match[0])) {
        const forms = program.chapters.filter((chapter) => chapter.kind === 'form').length
        return `目录核对：${program.title}共 ${forms} ${program.formUnit}（另有预备势、收势），没有“${match[0]}”。请如实告诉用户。`
      }
    }
  }
  return null
}

function searchKnowledge(call: AgentToolCall, refOffset: number, started: number): ToolExecution {
  const query = String(call.arguments.query ?? '').trim()
  if (!query) return fail(call, 'INVALID_ARGUMENTS', '检索问题为空。', started)
  const topic = (['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing', 'warmup'].includes(String(call.arguments.topic)) ? call.arguments.topic : 'any') as KnowledgeTopic | 'any'
  const result = retrieveKnowledge(query, { topic })
  const catalogNote = missingChapterNote(query, result.linked.topics)
  if (result.status === 'insufficient') {
    return { call, ok: true, content: JSON.stringify({ ok: true, status: 'insufficient', ...(catalogNote ? { catalogNote } : {}), message: '知识库中没有与该问题足够相关的条目。请告诉用户现有资料不足以回答，不要自行补充。' }),
      errorCode: null, summary: '没有找到足够相关的资料', citations: [], evidence: [], elapsedMs: Math.round(performance.now() - started) }
  }
  const citations = result.hits.map((hit, index) => {
    const meta = citationSource(hit.chunk)
    return { ref: `K${refOffset + index + 1}`, chunkId: hit.chunk.id, title: hit.chunk.title, text: hit.chunk.text, ...meta }
  })
  return {
    call, ok: true, errorCode: null, citations, evidence: [], elapsedMs: Math.round(performance.now() - started),
    summary: `找到 ${citations.length} 条资料`,
    content: JSON.stringify({ ok: true, status: 'ok', ...(catalogNote ? { catalogNote } : {}), results: citations.map((c) => ({ ref: c.ref, title: c.title, text: c.text, source: `${c.source}（${c.verification}）` })) }),
  }
}

// ---- get_catalog -------------------------------------------------------------------------------------------------------

function getCatalog(call: AgentToolCall, context: AgentToolContext, started: number): ToolExecution {
  const kind = ['routines', 'warmup', 'games'].includes(String(call.arguments.kind)) ? String(call.arguments.kind) : 'all'
  const data: Record<string, unknown> = {}
  if (kind === 'all' || kind === 'routines') {
    data.routines = ROUTINE_PROGRAMS.map((program) => ({ id: program.id, title: program.title, duration: formatClock(program.video.durationSeconds), chapters: program.chapters.map(chapterDisplayName) }))
  }
  if (kind === 'all' || kind === 'warmup') data.warmup = [...exerciseRegistry.values()].map((definition) => definition.displayName)
  if (kind === 'all' || kind === 'games') {
    data.games = ISLAND_GAMES.map((game) => game.title)
    data.gameService = context.gamesAvailable === null ? '未检测' : context.gamesAvailable ? '已连接' : '未运行'
  }
  return { call, ok: true, errorCode: null, citations: [], elapsedMs: Math.round(performance.now() - started),
    evidence: [{ kind: 'catalog', label: 'FormPilot 内容目录', detail: kind === 'all' ? '功法、热身动作与体感游戏' : kind }],
    summary: '已读取内容目录', content: JSON.stringify({ ok: true, ...data }) }
}

// ---- recommend_training ---------------------------------------------------------------------------------------------

const ABSTAIN_TEXT: Readonly<Record<string, string>> = Object.freeze({ LOW_SUITABILITY: '候选适配度都偏低', OUT_OF_DISTRIBUTION: '输入超出训练数据范围', NO_CANDIDATES: '没有可排序的候选' })

/** Why the decision runtime used rules this time, in the page's own terms (never a raw code). */
function ruleReason(response: CoachDecisionResponse): string {
  if (response.fallbackReason === 'MODEL_ABSTAINED') return `决策模型弃权：${(response.abstainReason && ABSTAIN_TEXT[response.abstainReason]) ?? '把握不足'}`
  if (response.fallbackReason === 'MODEL_DISABLED') return '本构建未启用决策模型'
  if (response.fallbackReason === 'SHADOW_MODE') return '决策模型影子运行，只记录不展示'
  if (response.fallbackReason === 'EXPERIMENTAL_MODEL_NOT_APPROVED') return '本构建未批准实验性决策模型'
  return '决策模型未运行或已回退'
}

/**
 * How long one recommended item takes, from the standard video's chapter timings (2026-12-10 evaluation: without it the
 * coach could not fit a plan into the user's 8, 15 or 20 minutes). Games have no fixed length and get none.
 */
function entryDuration(entry: { kind: string; programId?: string; chapterId?: string }): { duration?: string } {
  const program = entry.programId ? findRoutineProgram(entry.programId) : undefined
  if (!program) return {}
  const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60))
  if (entry.kind === 'routine') return { duration: `整套约 ${minutes(program.video.durationSeconds)} 分钟（标准视频 ${formatClock(program.video.durationSeconds)}）` }
  const chapter = program.chapters.find((item) => item.id === entry.chapterId)
  if (!chapter) return {}
  const seconds = chapter.endSeconds - chapter.startSeconds
  return { duration: `跟练一遍约 ${minutes(seconds)} 分钟（标准视频中这一段 ${formatClock(seconds)}）` }
}

/** Suitable games beyond the two of the recommendation, for 「还有别的吗」. */
function furtherGames(response: CoachDecisionResponse, context: AgentToolContext): { moreGames?: string[] } {
  const profile = (context.decisionInput?.() as Pick<CoachDecisionInput, 'profile'> | null | undefined)?.profile
  if (!profile) return {}
  const named = new Set(response.display?.result.games.map((item) => item.entry.id))
  const more = gameLineUp(profile, response).filter((game) => !named.has(game.entry.id)).map((game) => game.entry.title)
  return more.length ? { moreGames: more } : {}
}

function recommendTraining(call: AgentToolCall, context: AgentToolContext, started: number): ToolExecution {
  let response: CoachDecisionResponse | null
  try { response = context.recommend() } catch { return fail(call, 'RECOMMENDATION_FAILED', '推荐暂时无法生成。', started) }
  if (!response) return fail(call, 'PROFILE_REQUIRED', '用户还没有在本页完成并确认画像（目标、困难、部位、风险确认），无法推荐。请提示用户先完成画像。', started)
  const result = response.display?.result
  if (response.status === 'safety_hold') {
    return { call, ok: true, errorCode: null, citations: [], elapsedMs: Math.round(performance.now() - started), summary: '风险规则暂停推荐',
      evidence: [{ kind: 'recommendation', label: '安全规则', detail: '画像中报告了风险，暂停推荐' }],
      content: JSON.stringify({ ok: true, status: 'safety_hold', message: result?.message ?? '画像中报告了疼痛、眩晕或近期受伤，暂停推荐。', instruction: '告诉用户本次不推荐任何训练，请先停止训练，必要时咨询医生或康复治疗师。' }) }
  }
  if (response.status !== 'ready' || !result) return fail(call, response.status === 'profile_required' ? 'PROFILE_REQUIRED' : 'NO_RECOMMENDATION', result?.message ?? '当前没有可推荐的内容。', started)
  const rank = (id: string) => response!.ranking.find((item) => item.id === id)
  const items = [...result.chapters, ...result.routines, ...result.games].slice(0, 6).map((item) => ({
    kind: item.entry.kind === 'game' ? '体感游戏' : item.entry.kind === 'chapter' ? '功法章节' : '功法',
    title: item.entry.title,
    reasons: item.reasons.slice(0, 2),
    ...entryDuration(item.entry),
    ...(response!.decisionOrigin === 'model' && rank(item.entry.id) ? { modelRank: rank(item.entry.id)!.rank, suitability: `${Math.round(rank(item.entry.id)!.suitability * 100)}%（候选内相对适配度，不是医学概率）` } : {}),
  }))
  const origin = response.decisionOrigin === 'model' ? `训练模型 ${response.model?.id ?? 'fp-cdm'} 排序 + 规则安全筛选` : `项目规则推荐（${ruleReason(response)}）`
  return {
    call, ok: true, errorCode: null, citations: [], elapsedMs: Math.round(performance.now() - started),
    summary: `${response.decisionOrigin === 'model' ? '决策模型' : '规则'}给出 ${items.length} 项推荐`,
    evidence: [{ kind: 'recommendation', label: origin, detail: items.map((item) => item.title).join('、') }],
    content: JSON.stringify({ ok: true, status: 'ready', decisionOrigin: origin, message: result.message, items, ...furtherGames(response, context),
      dataSources: response.dataSources.trainingHistory === 'live_local_records' ? '画像 + 已授权本机记录' : '仅自述画像', limitations: response.limitations.slice(0, 3) }),
  }
}

// ---- record tools ------------------------------------------------------------------------------------------------------

interface AuthorizedRead { targetId: string; receipt: DispatchReceipt; raw: unknown[]; notes: string[]; datasetNote: string | null }

/** Which kind of record the handed-over id is; null without consent, without a hand-over, or when it is not on this device. */
export function focusedKind(context: AgentToolContext): SessionKind | null {
  if (!context.focusSessionId || !context.recordsConsent || !context.storage) return null
  const reader = createCoachSessionReader({ storage: context.storage, now: () => Math.floor(context.now()) })
  for (const kind of ['routine', 'warmup'] as const) {
    const history = reader.readHistory({ kind, limit: 64 })
    if (history.ok && history.data.sessions.some((item) => item.summary.sessionId === context.focusSessionId)) return kind
  }
  return null
}

async function authorizedRead(kind: SessionKind, context: AgentToolContext, tool: 'read_session' | 'read_history'): Promise<AuthorizedRead | { error: string; message: string }> {
  if (!context.recordsConsent || !context.storage) return { error: 'NOT_AUTHORIZED', message: '用户没有授权 AI 教练读取本机训练记录。请提示用户勾选输入框上方的“允许 AI 教练读取此浏览器中的热身与功法训练记录”后再问。' }
  const reader = createCoachSessionReader({ storage: context.storage, now: () => Math.floor(context.now()) })
  const history = reader.readHistory({ kind, limit: 64 })
  if (!history.ok) return { error: history.error.code, message: '训练记录未通过校验，无法读取。' }
  if (history.data.state === 'EMPTY' || !history.data.sessions.length) return { error: 'NO_RECORDS', message: kind === 'warmup' ? '这个浏览器里还没有热身训练记录。' : '这个浏览器里还没有功法跟练记录。' }
  const sessions = [...history.data.sessions].sort((a, b) => b.summary.startedAt.value - a.summary.startedAt.value)
  const ids = sessions.map((item) => item.summary.sessionId)
  const targetId = ids.find((id) => id === context.focusSessionId) ?? ids[0]
  const dispatcher = createCoachToolDispatcher({ reader, now: () => Math.floor(context.now()), maxCalls: 4, timeoutMs: 3000,
    authorization: { principalId: 'local-browser-user', tools: ['read_session', 'read_history', 'read_scoring_evidence'], sessions: { [kind]: ids }, maxHistory: 20 } })
  const receipt = await dispatcher.dispatch({ tool, query: tool === 'read_session' ? { kind, sessionId: targetId } : { kind, sessionId: targetId, limit: 20 } })
  if (!dispatcher.owns(receipt)) return { error: 'UNTRUSTED_RESULT', message: '工具结果未通过校验。' }
  if (!receipt.ok) return { error: receipt.problem?.code ?? 'UNAVAILABLE', message: receipt.problem?.code === 'INSUFFICIENT_DATA' ? '最近一次训练没有足够的评分证据。' : '记录读取失败。' }
  let raw: unknown[] = []
  try { raw = JSON.parse(context.storage.getItem(kind === 'warmup' ? SESSION_STORAGE_KEY : ROUTINE_SESSION_STORAGE_KEY) ?? '[]') as unknown[] } catch { raw = [] }
  const notes: string[] = []
  if (context.focusSessionId && targetId !== context.focusSessionId && !focusedKind(context)) notes.push('报告页指定的那次训练不在本机记录中，这里是最近一次训练。')
  // A single read is synthetic when that record is; a comparison when any record it may draw on is.
  const synthetic = tool === 'read_session' ? isDemoRecordId(targetId) : ids.some(isDemoRecordId)
  return { targetId, receipt, raw, notes, datasetNote: context.datasetNote ?? (synthetic ? DEMO_RECORD_NOTE : null) }
}

function provenanceNote(receipt: DispatchReceipt): string[] {
  const summary = receipt.result?.data
  const provenance = summary && !Array.isArray(summary) && 'provenance' in summary ? summary.provenance : receipt.evidence[0]?.provenance
  const notes: string[] = []
  if (provenance && provenance.source !== 'live') notes.push(`记录来源：${SOURCE_TEXT[provenance.source] ?? provenance.source}，不能代表真人训练表现。`)
  if (provenance && provenance.mode !== 'normal') notes.push('记录为非正常模式（例如快速测试），不能作为训练表现依据。')
  return notes
}

function warmupLast(session: TrainingSessionState, history: TrainingSessionState[]) {
  const analysis = analyzeTraining(session, history)
  return {
    date: dateText(session.startedAt),
    status: analysis.courseComplete ? '完成全部动作' : '未完成全部动作',
    overallScore: analysis.overall.score === null ? '无综合分（有效数据不足或未完成）' : `${analysis.overall.score} 分（${analysis.overall.scope === 'FULL_COURSE' ? '完整训练综合评分' : '已完成动作平均分'}，满分 100）`,
    exercises: analysis.exercises.map((exercise) => ({ name: exerciseName(exercise.exerciseId), score: exercise.score === null ? '无评分' : `${exercise.score} 分` })),
    mainIssues: analysis.priorityIssues.slice(0, 2).map((issue) => ({ issue: `${issue.exerciseIds.map(exerciseName).join('、')}：${issue.reportLabel}`, cue: issue.cue })),
    nextFocus: analysis.nextFocus.slice(0, 2).map((item) => item.text),
    reportSummary: analysis.summary.map((item) => item.text).slice(0, 3),
  }
}

function routineLast(record: RoutineSessionRecord, history: RoutineSessionRecord[]) {
  const report = buildRoutineReport(record, history)
  if (!report) return null
  return {
    date: dateText(record.startedAt),
    scope: scopeTitle(report.program, record.scope),
    status: report.complete ? '跟练完成' : '未完整完成',
    coverage: `${Math.round(report.coverage * 100)}%`,
    followAlongSimilarity: report.similarity === null ? '识别数据不足，无相似度' : `${report.similarity}%（${SIMILARITY_BAND_LABEL[report.band!]}；衡量与示范姿态的接近程度，不等于动作规范评分）`,
    techniqueScore: report.technique.score === null ? '无动作规范分' : `${report.technique.score} 分（动作规范检查，与相似度分开评价）`,
    weakestChapter: report.weakestChapter && report.weakestChapter.similarity !== null ? `${chapterDisplayName(report.weakestChapter.chapter)}：相似度 ${report.weakestChapter.similarity}%，要领：${report.weakestChapter.chapter.cue}` : '没有足够数据判断最弱的一段',
    focus: report.focusItems.slice(0, 2).map((item) => `${item.title}${item.detail ? `：${item.detail}` : ''}`),
    techniqueDeductions: report.technique.deductions.slice(0, 2).map((item) => `${chapterDisplayName(item.chapter)} · ${item.result.criterion.name}：${item.result.criterion.feedback.issue}（纠正：${item.result.criterion.feedback.cue}）`),
  }
}

async function readLastTraining(call: AgentToolCall, context: AgentToolContext, started: number): Promise<ToolExecution> {
  const kind = call.arguments.kind === 'routine' ? 'routine' : call.arguments.kind === 'warmup' ? 'warmup' : null
  if (!kind) return fail(call, 'INVALID_ARGUMENTS', 'kind 必须是 warmup 或 routine。', started)
  const read = await authorizedRead(kind, context, 'read_session')
  if ('error' in read) return fail(call, read.error, read.message, started)
  const provenance = provenanceNote(read.receipt)
  const notes = [...provenance, ...read.notes]
  let data: Record<string, unknown> | null = null
  try {
    if (kind === 'warmup') {
      const records = read.raw as TrainingSessionState[]
      const current = records.find((item) => item.id === read.targetId)
      if (current) data = warmupLast(current, records)
    } else {
      const records = read.raw as RoutineSessionRecord[]
      const current = records.find((item) => item.id === read.targetId)
      if (current && findRoutineProgram(current.programId)) data = routineLast(current, records)
    }
  } catch { data = null }
  if (!data) return fail(call, 'INSUFFICIENT_DATA', '最近一次训练的数据不足以生成解读。', started)
  const label = kind === 'warmup' ? '热身训练记录' : '功法跟练记录'
  return {
    call, ok: true, errorCode: null, citations: [], elapsedMs: Math.round(performance.now() - started),
    summary: `已读取${label}（${String(data.date)}）`,
    evidence: [{ kind: 'record', label: `${read.datasetNote ? '合成示例 · ' : ''}${label} · ${String(data.date)}`, detail: `${read.datasetNote ? `${read.datasetNote} · ` : ''}会话 ${read.targetId} · 经 Dispatcher 授权与校验${read.datasetNote ? '' : ` · ${provenance.length ? '非实时训练数据' : '实时训练'}`}` }],
    content: JSON.stringify({ ok: true, kind: label, ...(read.datasetNote ? { dataset: read.datasetNote } : {}), ...data, dataNotes: [...notes, ...read.receipt.limitations.filter((item) => !/^[A-Z_]+(:|$)/u.test(item)).slice(0, 2)], rule: '分数与结论来自 FormPilot 报告，不得修改或换算。' }),
  }
}

async function compareRecentTraining(call: AgentToolCall, context: AgentToolContext, started: number): Promise<ToolExecution> {
  const kind = call.arguments.kind === 'routine' ? 'routine' : call.arguments.kind === 'warmup' ? 'warmup' : null
  if (!kind) return fail(call, 'INVALID_ARGUMENTS', 'kind 必须是 warmup 或 routine。', started)
  const read = await authorizedRead(kind, context, 'read_history')
  if ('error' in read) return fail(call, read.error, read.message, started)
  const comparison = read.receipt.comparison
  const provenance = provenanceNote(read.receipt)
  const notes = [...provenance, ...read.notes]
  const gateText = { FULL: '完全可比', PARTIAL: '部分可比', NONE: '不可比' } as const
  let data: Record<string, unknown> = { comparable: comparison?.gate !== 'NONE', gate: gateText[comparison?.gate ?? 'NONE'] }
  try {
    if (kind === 'warmup') {
      const records = read.raw as TrainingSessionState[]
      const current = records.find((item) => item.id === read.targetId)!
      const analysis = analyzeTraining(current, records)
      data = { ...data, reason: analysis.comparison.reasonText ?? null,
        previousDate: analysis.comparison.previousStartedAt ? dateText(analysis.comparison.previousStartedAt) : null,
        overallChange: analysis.overall.delta !== null && analysis.comparison.overallDeltaAllowed ? `综合分 ${analysis.overall.delta > 0 ? '+' : ''}${analysis.overall.delta} 分（${trendText(analysis.overall.trend)}）` : '综合分不可直接比较',
        exerciseChanges: analysis.exercises.filter((item) => item.scoreDelta !== null).map((item) => `${exerciseName(item.exerciseId)} ${item.scoreDelta! > 0 ? '+' : ''}${item.scoreDelta} 分`),
        improvements: analysis.improvements.slice(0, 2).map((item) => item.text) }
    } else {
      const records = read.raw as RoutineSessionRecord[]
      const current = records.find((item) => item.id === read.targetId)!
      const report = buildRoutineReport(current, records)
      const c = report?.comparison
      data = { ...data, comparable: !!c?.available, reason: c?.reason ?? null, previousDate: c?.previousStartedAt ? dateText(c.previousStartedAt) : null,
        similarityChange: c?.similarityDelta !== null && c?.similarityDelta !== undefined ? `跟练相似度 ${c.similarityDelta > 0 ? '+' : ''}${c.similarityDelta} 个百分点（${trendText(c.similarityTrend)}）` : null,
        syncChange: c?.syncDelta !== null && c?.syncDelta !== undefined ? `节奏同步 ${c.syncDelta > 0 ? '+' : ''}${c.syncDelta} 个百分点（${trendText(c.syncTrend)}）` : null,
        notCompared: ['动作规范分（报告不比较两次的规范分）'] }
    }
  } catch { return fail(call, 'INSUFFICIENT_DATA', '近期记录不足以比较。', started) }
  const label = kind === 'warmup' ? '热身训练' : '功法跟练'
  return {
    call, ok: true, errorCode: null, citations: [], elapsedMs: Math.round(performance.now() - started),
    summary: data.comparable ? `已比较近期${label}（${String(data.gate)}）` : `近期${label}不可比较`,
    evidence: [{ kind: 'comparison', label: `${read.datasetNote ? '合成示例 · ' : ''}${label}历史比较`, detail: `${read.datasetNote ? `${read.datasetNote} · ` : ''}${String(data.gate)}${data.reason ? ` · ${String(data.reason)}` : ''} · 使用报告页同一比较规则` }],
    content: JSON.stringify({ ok: true, ...(read.datasetNote ? { dataset: read.datasetNote } : {}), ...data, dataNotes: notes, rule: '只能使用这里的比较结论，指标名称照原样使用；notCompared 中的指标和没有给出的指标（如动作规范、稳定性、波动）不要评价。不可比时必须说无法判断进步，不要自己比较分数。' }),
  }
}

/** Calendar range of 「这周」「上周」「这个月」「上个月」 in local time; weeks start on Monday. */
export function summaryRange(period: string, now: number): { label: string; from: number; to: number } {
  const today = new Date(now)
  const day = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).getTime()
  const monday = -((today.getDay() + 6) % 7)
  if (period === 'last_week') return { label: '上周', from: day(monday - 7), to: day(monday) }
  if (period === 'this_month') return { label: '这个月', from: new Date(today.getFullYear(), today.getMonth(), 1).getTime(), to: now + 1 }
  if (period === 'last_month') return { label: '上个月', from: new Date(today.getFullYear(), today.getMonth() - 1, 1).getTime(), to: new Date(today.getFullYear(), today.getMonth(), 1).getTime() }
  return { label: '这周', from: day(monday), to: now + 1 }
}

/** Counts and minutes of one calendar period, from validated live records only; unfinished sessions are listed apart. */
function summarizeTraining(call: AgentToolCall, context: AgentToolContext, started: number): ToolExecution {
  if (!context.recordsConsent || !context.storage) return fail(call, 'NOT_AUTHORIZED', '用户没有授权 AI 教练读取本机训练记录。请提示用户勾选输入框上方的“允许 AI 教练读取此浏览器中的热身与功法训练记录”后再问。', started)
  const range = summaryRange(String(call.arguments.period ?? 'this_week'), context.now())
  const within = (value: number) => value >= range.from && value < range.to
  const reader = createCoachSessionReader({ storage: context.storage, now: () => Math.floor(context.now()) })
  const demo: boolean[] = []
  const rows: Array<{ name: string; times: number; unfinished: number; minutes: number }> = []
  for (const kind of ['warmup', 'routine'] as const) {
    const history = reader.readHistory({ kind, limit: 64 })
    if (!history.ok) continue
    const ids = new Set(history.data.sessions.filter((item) => item.summary.provenance.source === 'live' && item.summary.provenance.mode === 'normal' && within(item.summary.startedAt.value)).map((item) => item.summary.sessionId))
    if (!ids.size) continue
    let raw: unknown[] = []
    try { raw = JSON.parse(context.storage.getItem(kind === 'warmup' ? SESSION_STORAGE_KEY : ROUTINE_SESSION_STORAGE_KEY) ?? '[]') as unknown[] } catch { continue }
    const row = { name: kind === 'warmup' ? '热身训练' : '功法跟练', times: 0, unfinished: 0, minutes: 0 }
    let ms = 0
    for (const item of raw as Array<TrainingSessionState | RoutineSessionRecord>) {
      if (!ids.has(item.id)) continue
      demo.push(isDemoRecordId(item.id))
      const routine = kind === 'routine' ? item as RoutineSessionRecord : null
      if (routine ? routine.outcome === 'completed' : analyzeTraining(item as TrainingSessionState, []).courseComplete) row.times += 1
      else row.unfinished += 1
      ms += routine ? routine.activeMs : Math.max(0, Math.min((item.endedAt ?? item.startedAt) - item.startedAt, 3_600_000))
    }
    row.minutes = Math.round(ms / 60_000)
    rows.push(row)
  }
  const games = readGames(context.storage, context.now()).filter((game) => within(Date.parse(game.playedAt)))
  if (games.length) rows.push({ name: '体感游戏', times: games.length, unfinished: 0, minutes: Math.round(games.reduce((sum, game) => sum + game.durationMs, 0) / 60_000) })
  const date = (value: number) => `${new Date(value).getMonth() + 1}月${new Date(value).getDate()}日`
  const span = `${date(range.from)}到${date(range.to - 1)}`
  const times = rows.reduce((sum, row) => sum + row.times, 0)
  const unfinished = rows.reduce((sum, row) => sum + row.unfinished, 0)
  const minutes = rows.reduce((sum, row) => sum + row.minutes, 0)
  const note = context.datasetNote ?? (demo.some(Boolean) ? DEMO_RECORD_NOTE : null)
  return {
    call, ok: true, errorCode: null, citations: [], elapsedMs: Math.round(performance.now() - started),
    summary: rows.length ? `${range.label}完成 ${times} 次，约 ${minutes} 分钟` : `${range.label}没有训练记录`,
    evidence: [{ kind: 'record', label: `${note ? '合成示例 · ' : ''}${range.label}训练统计（${span}）`, detail: rows.length ? rows.map((row) => `${row.name} ${row.times} 次${row.unfinished ? `、未练完 ${row.unfinished} 次` : ''}、约 ${row.minutes} 分钟`).join('；') : '没有记录' }],
    content: JSON.stringify({ ok: true, ...(note ? { dataset: note } : {}), period: `${range.label}（${span}）`, completed: `${times} 次`, unfinished: `${unfinished} 次`, total: `约 ${minutes} 分钟`,
      items: rows.map((row) => ({ name: row.name, completed: `${row.times} 次`, ...(row.unfinished ? { unfinished: `${row.unfinished} 次` } : {}), time: `约 ${row.minutes} 分钟` })),
      rule: '次数和时长照原样使用，不要自己相加或换算；只统计这个浏览器里的记录，换了设备或浏览器就看不到以前的。' }),
  }
}

export async function executeAgentTool(call: AgentToolCall, context: AgentToolContext, refOffset = 0): Promise<ToolExecution> {
  const started = performance.now()
  try {
    switch (call.name) {
      case 'search_knowledge': return searchKnowledge(call, refOffset, started)
      case 'get_catalog': return getCatalog(call, context, started)
      case 'recommend_training': return recommendTraining(call, context, started)
      case 'read_last_training': return await readLastTraining(call, context, started)
      case 'compare_recent_training': return await compareRecentTraining(call, context, started)
      case 'summarize_training': return summarizeTraining(call, context, started)
      default: return fail(call, 'UNKNOWN_TOOL', '未知工具。', started)
    }
  } catch {
    return fail(call, 'TOOL_FAILURE', '工具执行失败。', started)
  }
}
