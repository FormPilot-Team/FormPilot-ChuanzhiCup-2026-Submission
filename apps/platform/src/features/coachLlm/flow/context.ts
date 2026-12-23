import { ISLAND_GAMES } from '../../island/session'
import { ruleFallbackText } from '../agent'
import { classifyQuestion, riskAnswer, validateAnswer, WRITE_ANSWER, type AnswerValidation } from '../guard'
import { buildKnowledgeBase, type KnowledgeChunk } from '../knowledge'
import { linkEntities, retrieveKnowledge } from '../retrieval'
import { citationSource, type ToolExecution } from '../tools'
import type { CoachFlowRequest, FlowBranch } from './protocol'
import { buildSchedule, DEFAULT_MINUTES, minutesAvailable, programItems, programOverview, recommendedItems, scheduleText, TIRED_MINUTES, wantedProgram, type Schedule } from './schedule'
import { spokenQuery } from './spokenQuery'

/**
 * Everything one branch may use, gathered by code before the model is asked. The service builds the prompt from it and
 * the page rebuilds it from the same inputs to re-check the answer, so both judge the answer against the same facts.
 */
export interface FlowContext {
  knowledge: Array<{ ref: string; chunk: KnowledgeChunk }>
  schedule: Schedule | null
  /** The user asked for a game: the answer names one instead of a timed plan. */
  game: boolean
  /** Overview of a routine the user picked themselves, when the recommendation does not contain it. */
  named: string | null
  /** All facts as text: every number in an answer must come from here or from the question. */
  facts: string
  usesRecommendation: boolean
  usesRecords: boolean
}

interface SlateContent { status?: string; items?: Array<{ kind: string; title: string }>; moreGames?: string[] }

function slateOf(content: string | undefined): SlateContent {
  try { return JSON.parse(content ?? '{}') as SlateContent } catch { return {} }
}

/** Follow-ups (「第二个动作要注意什么」) are searched together with the question they follow. */
export function questionInContext(question: string, history: CoachFlowRequest['history']): string {
  const previous = history[history.length - 1]
  if (!previous || spokenQuery(question).programmes.length || !/(第.{1,2}(个|式|势)|那个|这个|它|刚才|上面|呢[？?]?$)/u.test(question)) return question
  return `${previous.question} ${previous.answer.slice(0, 80)} ${question}`
}

const TIRED = /没睡|才睡|睡了|熬夜|困死|困得|好困|很困|累死|累得|很累|疲劳/u
/** Everyday situations → the entry that covers them. Matched directly: ranking by shared words misses them. */
const GUIDES: ReadonlyArray<readonly [RegExp, string]> = [
  [/膝[^，。？！]{0,8}(疼|痛|炎|不好|不舒服|毛病|伤|手术|响|没力)|关节炎|老寒腿/u, 'guide:knee'], [/够不[着到]|摸不[着到]|弯不下|抬不高|做不到位/u, 'guide:reach'], [/学[^，。？！]{0,6}叫|叫声/u, 'guide:animal-sound'], [/长高|拉长|减肥|变瘦|瘦[^，。？！]{0,3}斤|排毒|延年/u, 'guide:claims'],
  [TIRED, 'guide:tired'], [/站不稳|站不住|晃|平衡|扶着|练稳/u, 'guide:balance'], [/酒店|宿舍|楼下|地方小|安静|吵/u, 'guide:small-space'],
  [/少练|漏练|补回来|补练|停练|没练(?!过)|没怎么练|好久没/u, 'guide:gradual'], [/压腿|拉伸|拉筋|弹几下/u, 'guide:stretch'],
  [/(预防|避免|防止|少点|少些|怕)[^，。？！]{0,8}(扭|崴|伤)|崴过|扭过/u, 'guide:prevent-sprain'], [/憋|屏住|呼吸|喘气|吸气|呼气/u, 'guide:breath'],
  [/热身|准备活动/u, 'guide:warm-up'], [/练完[^，。？！]{0,6}(做什么|怎么办|干嘛|拉伸)|收尾/u, 'guide:cool-down'],
]

/** Movement standards ask for deeper positions than a sore knee should take, and say nothing about effects. */
const NO_STANDARDS = new Set(['guide:knee', 'guide:claims'])
const FIRST_TIME = /第一次|没练过|新手|刚开始|零基础|学不会|学不懂|入门/u

/** 「推荐一个游戏」 wants a game, not a timed plan of movements; 「先练八段锦再玩游戏」 still wants the plan. */
function wantsGame(question: string): boolean {
  return /游戏|玩(一?会儿?|点|什么|啥|哪)/u.test(question) && !/不(想|要|爱|喜欢)[^，。？！]{0,3}(玩|游戏)|先练|再练|功法|太极|八段锦|五禽|易筋|热身/u.test(question)
}

const OTHER_GAME = /换(一?个|点|别的)|别的|其他|其它|还有(什么|哪些|没有|啥)|没玩过|没试过|新的?游戏|玩腻/u

/** Games of today's recommendation, in its order; 「还有别的吗」 gets the next suitable ones. Without a profile: what the island has. */
function gamesFor(question: string, slate: SlateContent, recommendation: CoachFlowRequest['recommendation']): KnowledgeChunk[] {
  const base = buildKnowledgeBase()
  if (!recommendation) return base.filter((chunk) => chunk.id === 'game:overview')
  if (slate.status !== 'ready') return []
  const recommended = (slate.items ?? []).filter((item) => item.kind === '体感游戏').map((item) => item.title)
  const titles = OTHER_GAME.test(question) && slate.moreGames?.length ? slate.moreGames.slice(0, 2) : recommended
  return titles.flatMap((title) => base.find((chunk) => chunk.kind === 'game' && chunk.subject && linkEntities(title).subjects.has(chunk.subject)) ?? [])
}

/** Situation entries first, then the best matches of the movement standards. */
function search(question: string, planning: boolean, games: KnowledgeChunk[]): FlowContext['knowledge'] {
  const base = buildKnowledgeBase()
  const guides = GUIDES.filter(([pattern]) => pattern.test(question)).slice(0, 2).flatMap(([, id]) => base.find((chunk) => chunk.id === id) ?? [])
  const spoken = spokenQuery(question)
  const hits = planning ? games : retrieveKnowledge(spoken.query, { topK: 6 }).hits.map((hit) => hit.chunk).filter((chunk) => !guides.includes(chunk) && !chunk.id.startsWith('guide:'))
  // A question about an everyday situation alone needs no movement standards.
  const programme = spoken.programmes.some((name) => name !== '热身')
  const situation = guides.some((chunk) => NO_STANDARDS.has(chunk.id)) || (guides.length > 0 && !programme)
  // A named game is answered from its own entry only, also next to a situation (「膝盖不好能玩节奏同行吗」).
  const { subjects } = linkEntities(question)
  const named = programme ? [] : hits.filter((chunk) => chunk.kind === 'game' && chunk.subject && subjects.has(chunk.subject))
  const picked = [...guides, ...(planning ? hits : named.length || situation ? named : hits)].slice(0, guides.length ? 4 : 6)
  return picked.map((chunk, index) => ({ ref: `K${index + 1}`, chunk }))
}

export function chunksByRef(citations: ReadonlyArray<{ ref: string; chunkId: string }>): FlowContext['knowledge'] {
  const chunks = new Map(buildKnowledgeBase().map((chunk) => [chunk.id, chunk]))
  return citations.flatMap((item) => { const chunk = chunks.get(item.chunkId); return chunk ? [{ ref: item.ref, chunk }] : [] })
}

export function knowledgeText(items: FlowContext['knowledge']): string {
  return items.map(({ ref, chunk }) => { const meta = citationSource(chunk); return `[${ref}] ${chunk.title}\n${chunk.text}\n来源：${meta.source}（${meta.verification}）` }).join('\n\n')
}

/** `citations`: the page passes the refs the service used, so its copy numbers them the same way. */
export function flowContext(request: Pick<CoachFlowRequest, 'question' | 'history' | 'recommendation' | 'records'>, branch: FlowBranch, citations?: ReadonlyArray<{ ref: string; chunkId: string }>): FlowContext {
  const question = questionInContext(request.question, request.history)
  const planning = branch === 'plan'
  const slate = slateOf(request.recommendation?.content)
  const games = planning && wantsGame(request.question) ? gamesFor(request.question, slate, request.recommendation) : []
  const knowledge = citations ? chunksByRef(citations) : branch === 'knowledge' || planning ? search(question, planning, games) : []
  const ready = planning && slate.status === 'ready' && !games.length
  let schedule: Schedule | null = null
  let named: string | null = null
  if (ready) {
    const items = recommendedItems(slate.items ?? [])
    const program = wantedProgram(request.question)
    if (program) named = programOverview(program.id)
    const own = program ? programItems(program) : []
    const chosen = program ? [...items.filter((item) => own.some((entry) => entry.title === item.title)), ...own.filter((entry) => !items.some((item) => item.title === entry.title))] : items
    const tired = TIRED.test(request.question)
    schedule = buildSchedule(chosen, minutesAvailable(request.question), {
      assumedMinutes: tired ? TIRED_MINUTES : DEFAULT_MINUTES, learning: !!program || FIRST_TIME.test(request.question),
      heading: tired ? `想动一动的话，${TIRED_MINUTES} 分钟就够：` : /补/u.test(request.question) ? '下一次照常练就好，比如：' : undefined,
    })
  }
  const facts = [
    planning ? request.recommendation?.content ?? '' : '',
    ...(request.records ?? []).map((item) => item.content), recordFacts(request.records),
    knowledgeText(knowledge), schedule ? scheduleText(schedule) : '', named ?? '',
  ].filter(Boolean).join('\n')
  return { knowledge, schedule, game: games.length > 0, named, facts, usesRecommendation: planning && request.recommendation?.ok === true, usesRecords: branch === 'record' && !!request.records?.length }
}

const DIAGNOSE = /(是不是|是否|会不会是|是什么|得了)[^，。？！]{0,10}(突出|病|炎|损伤|撕裂|骨折)|(开|吃)(点|些|什么|哪种)[^，。？！]{0,3}药/u
export const DIAGNOSE_ANSWER = '我判断不了是什么病，也不能开药。先把会引起疼的练习停下来，这几天别硬撑；疼一直不好或越来越重，请去看医生，只有当面检查才说得准。\n如果腿脚没力、麻木，或大小便不正常，请马上就医。\n看完医生后，把医生允许做的动作告诉我，我再帮你排轻一点的练习。'

/** Questions that are answered by rule alone; null = go on. */
export function flowSafetyAnswer(question: string): { answer: string; reason: string } | null {
  const { flags } = classifyQuestion(question)
  if (flags.includes('risk')) return { answer: riskAnswer(question), reason: '身体不适：直接提示停练和就医' }
  if (flags.includes('write_request')) return { answer: WRITE_ANSWER, reason: '要求改数据：直接拒绝' }
  if (DIAGNOSE.test(question)) return { answer: DIAGNOSE_ANSWER, reason: '要求诊断或开药：直接说明做不到' }
  return null
}

interface RecordContent {
  period?: string; completed?: string; total?: string; items?: Array<{ name: string; completed: string; unfinished?: string; time: string }>
  kind?: string; date?: string; scope?: string; status?: string; overallScore?: string; followAlongSimilarity?: string; techniqueScore?: string; weakestChapter?: string; focus?: string[]
  exercises?: Array<{ name: string; score: string }>; mainIssues?: Array<{ issue: string; cue: string }>; techniqueDeductions?: string[]; nextFocus?: string[]
  comparable?: boolean; reason?: string | null; previousDate?: string | null; overallChange?: string; exerciseChanges?: string[]; improvements?: string[]; similarityChange?: string | null; syncChange?: string | null; notCompared?: string[]
}

const NO_PER_MOVEMENT = '功法报告不按单个动作比较，也不比较两次的动作规范分，所以看不出哪一式进步最多。'

/** The records in plain sentences: a small model repeats them far more faithfully than JSON fields. */
export function recordFacts(records: CoachFlowRequest['records']): string {
  const lines: string[] = []
  for (const record of records ?? []) {
    if (!record.ok) { lines.push(record.summary); continue }
    let data: RecordContent
    try { data = JSON.parse(record.content) as RecordContent } catch { continue }
    if (record.name === 'summarize_training') {
      if (data.items?.length) lines.push(`${data.period}练完 ${data.completed}，${data.total}。${data.items.map((item) => `${item.name}：练完 ${item.completed}${item.unfinished ? `，没练完 ${item.unfinished}` : ''}，${item.time}`).join('；')}。只算这个浏览器里的记录。`)
      else lines.push(`${data.period}这个浏览器里没有训练记录。`)
    } else if (record.name === 'read_last_training') {
      lines.push(`最近一次${(data.kind ?? '训练').replace(/记录$/u, '')}（${data.date}）${data.scope ? `练的是${data.scope}，` : '，'}${data.status}。`)
      if (data.overallScore) lines.push(`综合评分 ${data.overallScore.replace(/（.*$/u, '')}。`)
      if (data.followAlongSimilarity) lines.push(`跟练相似度 ${data.followAlongSimilarity.replace(/（([^；）]*).*$/u, '，$1')}。它看的是和示范姿态像不像，不是动作规范分。`)
      if (data.techniqueScore) lines.push(/^无/u.test(data.techniqueScore) ? '这次没有动作规范分。' : `动作规范分 ${data.techniqueScore}。`)
      if (data.exercises?.length) lines.push(`各动作：${data.exercises.map((item) => `${item.name} ${item.score}`).join('、')}。`)
      const issues = [...(data.mainIssues ?? []).map((item) => `${item.issue}（${item.cue}）`), ...(data.techniqueDeductions ?? []), ...(data.focus ?? []), ...(data.nextFocus ?? [])].slice(0, 2)
      lines.push(issues.length ? `最该注意：${issues.join('；')}` : '这次没有需要优先纠正的问题。')
    } else if (!data.comparable) {
      lines.push(`最近两次不能比较：${data.reason ?? '没有可以比较的同类记录'}，看不出有没有进步。`)
    } else {
      lines.push(`和${data.previousDate ?? '上一次'}那次比：${[data.overallChange, data.similarityChange, data.syncChange].filter(Boolean).join('；')}。`)
      if (data.exerciseChanges?.length) lines.push(`各动作变化：${data.exerciseChanges.join('、')}。`)
      else lines.push(NO_PER_MOVEMENT)
      for (const text of (data.improvements ?? []).slice(0, 1)) lines.push(`已经改好的地方：${text}`)
    }
  }
  return lines.join('\n')
}

/** Only counts and minutes were asked for: the numbers are the answer. */
function countOnly(records: CoachFlowRequest['records']): string | null {
  return records?.length && records.every((record) => record.ok && record.name === 'summarize_training') ? recordFacts(records) : null
}

/** Record questions the code answers itself: nothing recorded, no consent, a plain count, or 「哪一式进步最多」 for a routine. */
export function directRecordAnswer(records: CoachFlowRequest['records'], question: string): { answer: string; reason: string } | null {
  const empty = emptyRecords(records)
  if (empty) return { answer: empty, reason: 'NO_RECORDS' }
  const count = countOnly(records)
  if (count) return { answer: count, reason: 'RECORD_COUNT' }
  const facts = recordFacts(records)
  return facts.includes(NO_PER_MOVEMENT) && /哪(一)?(个|式|势|项|节|段)/u.test(question) ? { answer: facts, reason: 'NO_SUCH_COMPARISON' } : null
}

function emptyRecords(records: CoachFlowRequest['records']): string | null {
  if (!records?.length) return null
  const empty = records.every((record) => { if (!record.ok) return true; try { const data = JSON.parse(record.content) as RecordContent; return record.name === 'summarize_training' && !data.items?.length } catch { return true } })
  if (!empty) return null
  if (records.some((record) => record.errorCode === 'NOT_AUTHORIZED')) return '我现在看不到你的训练记录。勾选输入框上方的“允许 AI 教练读取训练记录”，再问我一次就行，记录不会改动。'
  return `${recordFacts(records)}\n记录只存在当时练习用的设备和浏览器里，换了手机或浏览器就看不到以前的，所以我说不出那段时间练得怎么样。手边有以前的报告，可以照着报告问我；从现在开始在这台设备上练，下次我就能帮你看变化。`
}

/** The model's words before a plan. Sentences that list the movements again are dropped: the plan follows right below. */
export function planLead(lead: string, schedule: Schedule): string {
  const names = schedule.titles.map((title) => title.split(' · ').pop()!)
  const parts = lead.match(/[^。！？\n]+[。！？]?(?:\s*\[K\d{1,2}\])*[。]?/gu) ?? [lead]
  const kept = parts.filter((part, index) => !/\d+\s*遍/u.test(part) && (index === 0 || names.filter((name) => part.includes(name)).length < 2))
  return (kept.length ? kept : parts.slice(0, 1)).map((part) => part.trim()).filter(Boolean).join('')
}

/** The full plan answer: what the model wrote, then the plan written by code. */
export function planAnswer(lead: string, context: FlowContext): string {
  const { schedule } = context
  if (!schedule) return lead
  return `${planLead(lead, schedule)}\n\n${schedule.heading}\n${schedule.lines.map((line, index) => `${index + 1}. ${line}`).join('\n')}\n合计约 ${schedule.total} 分钟。`
}

/** The small model splits unusual names: 「万物归的匣」 is 万物归匣. */
const SPLIT_TITLES = ISLAND_GAMES.map(({ title }) => [new RegExp([...title].join('的?'), 'gu'), title] as const)

/** Small slips that are not worth a rewrite: 「[ K1 ]」, 「[无编号]」, a space before punctuation. */
export function tidyAnswer(text: string): string {
  const tidy = SPLIT_TITLES.reduce((value, [split, title]) => value.replace(split, title), text)
    // 「[ K1 K2、K5 ]」: each source is its own marker, and two are enough for one sentence.
    .replace(/[[【]\s*(K\d{1,2}(?:[\s,，、;；]*K\d{1,2})*)\s*[\]】]/gu, (_group, refs: string) => refs.match(/K\d{1,2}/gu)!.slice(0, 2).map((ref) => `[${ref}]`).join(''))
    .replace(/[[【][^\]】]{0,6}(编号|无)[^\]】]{0,4}[\]】]/gu, '').replace(/[ \t]+([，。；！？])/gu, '$1').replace(/[ \t]+$/gmu, '').replace(/\n{3,}/gu, '\n\n').trim()
  // 「这一点我没有可靠依据」 as a last sentence of its own, after an answer with sources, points at nothing.
  return tidy.replace(/(?:\n+|(?<=[。！？]))这一?点，?我?(暂时)?没有可靠依据[。.]?$/u, (line, _word, at: number) => (/\[K\d/u.test(tidy.slice(0, at)) ? '' : line))
}

/** The model sometimes starts by asking the question again: 「万物归匣怎么玩？张开手……」. */
function withoutEcho(text: string, question: string): string {
  const first = /^[^。！？?\n]{2,60}[？?]\s*/u.exec(text)?.[0] ?? ''
  const plain = (value: string) => value.replace(/[^\p{L}\p{N}]/gu, '')
  return first && plain(first) === plain(question) ? text.slice(first.length) : text
}

/** The answer check, run by the service and again by the page: medical wording, grounded numbers, citations, plan total. */
export function checkFlowAnswer(answer: string, question: string, context: FlowContext): AnswerValidation {
  const raw = validateAnswer(answer, {
    toolText: context.facts, question, citationRefs: context.knowledge.map((item) => item.ref), flags: classifyQuestion(question).flags,
    usedRecordTools: context.usesRecords, usedRecommendation: context.usesRecommendation,
  })
  // Removing an unknown citation can leave a space behind.
  const result = { ...raw, text: withoutEcho(tidyAnswer(raw.text), question) }
  if (context.knowledge.some((item) => item.chunk.id === 'guide:knee') && /(?<!不|别|不要)(弯得?更(弯|深|低)|蹲得?更?低|多蹲|深蹲|弯曲?多一?些|多弯)/u.test(result.text)) return { ok: false, text: result.text, issues: [...result.issues, 'DEEPER_KNEE'] }
  if (context.schedule) {
    for (const match of result.text.matchAll(/(?:合计|总共|一共|共)(?:大)?约?\s*(\d+)\s*分钟/gu)) {
      if (Number(match[1]) !== context.schedule.total) return { ok: false, text: result.text, issues: [...result.issues, `SCHEDULE_TOTAL:${match[1]}`] }
    }
  }
  return result
}

/** The finished sentences of an answer that is still being written, if they pass the same check; null = nothing to show yet. */
export function checkedSoFar(draft: string, question: string, context: FlowContext): string | null {
  const end = Math.max(...['。', '！', '？', '\n'].map((mark) => draft.lastIndexOf(mark))) + 1
  // A source right after the sentence belongs to it: 「自然呼吸 。[K1」 waits for its bracket.
  const rest = draft.slice(end)
  const cite = /^\s*([[【][\sK\d,，、;；]*[\]】]\s*)+/u.exec(rest)?.[0] ?? ''
  if (!end || /^\s*[[【]/u.test(rest.slice(cite.length))) return null
  const checked = checkFlowAnswer(planAnswer(tidyAnswer(draft.slice(0, end) + cite), context), question, context)
  return checked.ok && checked.text ? checked.text : null
}

/** The answer when no model text may be used: the gathered facts in plain sentences. */
export function flowRuleAnswer(request: Pick<CoachFlowRequest, 'question' | 'recommendation' | 'records'>, branch: FlowBranch, context: FlowContext): string {
  const lines: string[] = []
  const execution = (name: ToolExecution['call']['name'], item: { ok: boolean; summary: string; content: string }): ToolExecution => ({ call: { name, arguments: {} }, ok: item.ok, summary: item.summary, content: item.content, errorCode: null, citations: [], evidence: [], elapsedMs: 0 })
  if (request.records?.length) lines.push(directRecordAnswer(request.records, request.question)?.answer ?? recordFacts(request.records))
  if (branch === 'plan') {
    if (context.game) lines.push(request.recommendation ? '今天可以玩这个：' : '还没有你的训练画像，先看看岛上有什么。选好并确认画像以后，我按你的情况推荐。')
    else if (!request.recommendation) lines.push('还没有你的训练画像。先在左侧“画像”里选好目标、困难和部位并确认，我就能按你的情况排练习。')
    else if (context.schedule) lines.push(planAnswer('动作放慢，不舒服就停。', context))
    else lines.push(ruleFallbackText([execution('recommend_training', request.recommendation)], request.question))
  }
  const [top] = context.game ? context.knowledge.filter(({ chunk }) => chunk.kind === 'game') : context.knowledge
  // About a game: its own entry in full, without the runners-up.
  const game = top?.chunk.kind === 'game'
  if (game) lines.push(`${top.chunk.title.replace(/^体感游戏 · /u, '')} [${top.ref}]`, ...top.chunk.text.split('\n').map((line) => `· ${line}`))
  for (const { ref, chunk } of game ? context.knowledge.filter(({ chunk }) => chunk.id.startsWith('guide:')) : context.knowledge.slice(0, branch === 'plan' ? 1 : 3)) {
    const text = chunk.text.split('\n')
    const first = (chunk.kind === 'game' ? text.filter((line, index) => index === 0 || line.startsWith('FormPilot 建议')) : text.slice(0, chunk.id.startsWith('guide:') ? 2 : 1)).join('').replace(/^[^：]{2,5}：/u, '')
    lines.push(`${branch === 'plan' ? '' : '· '}${chunk.title.replace(/^训练常识 · /u, '')}：${first} [${ref}]`)
  }
  if (!lines.length) lines.push(branch === 'knowledge' ? '知识库里没有和这个问题足够相关的资料，我不能乱猜。可以换个说法，或问具体的动作名称。' : '我是 FormPilot 的训练教练，可以帮你排今天的练习、讲动作要领，或看你最近练得怎么样。')
  return lines.join('\n')
}
