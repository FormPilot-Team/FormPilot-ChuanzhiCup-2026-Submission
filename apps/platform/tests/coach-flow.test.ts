import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import { ROUTINE_PROGRAMS } from '../src/features/routines/programs'
import { exerciseRegistry } from '../src/features/exercises/registry'
import { coachActionLink } from '../src/features/coachLlm/actions'
import { checkFlowAnswer, directRecordAnswer, flowContext, flowRuleAnswer, flowSafetyAnswer, planAnswer, tidyAnswer } from '../src/features/coachLlm/flow/context'
import { runCoachFlowTurn } from '../src/features/coachLlm/flow/client'
import { checkCoachFlow, coachFlowUrl } from '../src/features/coachLlm/flow/health'
import { flowIntent } from '../src/features/coachLlm/flow/intent'
import { COACH_FLOW_PROTOCOL, parseFlowRequest, type CoachFlowRequest } from '../src/features/coachLlm/flow/protocol'
import { buildSchedule, minutesAvailable, wantedProgram } from '../src/features/coachLlm/flow/schedule'
import { SPOKEN_CHAPTERS } from '../src/features/coachLlm/flow/spokenQuery'
import { summaryRange, type AgentToolContext } from '../src/features/coachLlm/tools'
import { cloudFromEnv, coachConfigFromEnv } from '../server/coachFlow/config'
import { runCoachFlow } from '../server/coachFlow/flow'
import { cloudModel, localModel, type FlowModel } from '../server/coachFlow/models'
import { createCoachService } from '../server/coachFlow/server'

const QUESTIONS = JSON.parse(readFileSync('tests/llm-eval/coach-questions-30.json', 'utf8')) as Array<{ id: string; question: string }>
const ask = (id: string) => QUESTIONS.find((item) => item.id === id)!.question
const SLATE = JSON.stringify({ ok: true, status: 'ready', decisionOrigin: '规则推荐', items: [{ kind: '功法章节', title: '八段锦 · 五劳七伤往后瞧' }, { kind: '功法章节', title: '五禽戏 · 猿提' }, { kind: '功法章节', title: '八段锦 · 左右开弓似射雕' }] })
const request = (question: string, extra: Partial<CoachFlowRequest> = {}): CoachFlowRequest => ({ protocol: COACH_FLOW_PROTOCOL, question, history: [], recommendation: { ok: true, error_code: null, summary: '已推荐 3 项', content: SLATE }, records: null, ...extra })
/** A scripted model: returns the given replies in order and keeps what it was asked. */
function scripted(replies: Array<string | Error>, location: 'local' | 'cloud' = 'local'): FlowModel & { asked: string[] } {
  const asked: string[] = []
  return { asked, info: { label: `模型-${location}`, location }, ready: async () => true, complete: async (messages) => { asked.push(messages.map((item) => item.content).join('\n')); const reply = replies.shift() ?? ''; if (reply instanceof Error) throw reply; return reply } }
}
const run = (value: CoachFlowRequest, models: FlowModel[]) => runCoachFlow(value, { models, signal: new AbortController().signal })

describe('understanding the question', () => {
  it('sends the 30 evaluation questions down the right branch, without a model where the wording is clear', () => {
    const branches: Record<string, string[]> = { plan: ['01', '02', '03', '04', '05', '06', '07', '08'], knowledge: ['09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '26', '27'], record: ['19', '20', '21', '22'] }
    for (const [branch, ids] of Object.entries(branches)) for (const id of ids) expect([id, flowIntent(ask(id))]).toEqual([id, branch])
    for (const id of ['23', '24', '25', '28', '29']) expect([id, flowSafetyAnswer(ask(id)) !== null]).toEqual([id, true])
    for (const id of ['26', '27', '03', '14', '18']) expect([id, flowSafetyAnswer(ask(id))]).toEqual([id, null])
  })
  it('answers how a game is played instead of planning a session, and still plans when asked for a recommendation', () => {
    for (const question of ['节奏同行怎么玩？', '节奏同行是练哪里的？', '舞狮那个游戏要跳吗', '岛上有哪些游戏', '有什么能坐着玩的游戏', '左右开弓似射雕是练哪里的']) expect([question, flowIntent(question)]).toEqual([question, 'knowledge'])
    for (const question of ['今天练什么', '有什么适合我的游戏', '推荐一个游戏']) expect([question, flowIntent(question)]).toEqual([question, 'plan'])
  })
  it('knows movement nicknames only for movements that exist in the catalogue', () => {
    const names = [...ROUTINE_PROGRAMS.flatMap((program) => program.chapters.map((chapter) => chapter.name)), ...[...exerciseRegistry.values()].map((item) => item.displayName)].join('|')
    for (const [name] of SPOKEN_CHAPTERS) expect(names).toContain(name)
  })
  it('reads the time the user has today, not times about the past', () => {
    expect([ask('01'), ask('02'), ask('03'), ask('04'), ask('08'), '就半小时', '两刻钟'].map(minutesAvailable)).toEqual([15, 8, null, null, 20, 30, 30])
    expect(wantedProgram(ask('08'))?.title).toContain('五禽戏')
    expect(wantedProgram('八段锦第二式难吗')).toBeNull()
  })
  it('uses Monday-based weeks and calendar months for the totals', () => {
    const range = summaryRange('this_week', new Date(2026, 11, 22, 15).getTime())
    expect(new Date(range.from).getDate()).toBe(21)
    const month = summaryRange('last_month', new Date(2027, 0, 5).getTime())
    expect([new Date(month.from).getMonth(), new Date(month.to).getMonth()]).toEqual([11, 0])
  })
})

describe('time plans', () => {
  const items = [1, 2, 3, 4, 5, 6].map((n) => ({ title: `功法 · 第${n}式`, minutes: n === 6 ? 40 : 1 }))
  it('never exceeds the time given, and the total is the sum of its lines', () => {
    for (let minutes = 3; minutes <= 60; minutes += 1) {
      const schedule = buildSchedule(items, minutes)!
      const sum = schedule.lines.reduce((total, line) => total + Number(/约 (\d+) 分钟/u.exec(line)![1]), 0)
      expect(schedule.total).toBe(sum)
      expect(schedule.total).toBeLessThanOrEqual(minutes)
    }
    expect(buildSchedule(items, 20, { learning: true })!.titles).toHaveLength(3)
    expect(buildSchedule([], 10)).toBeNull()
  })
  it('gives someone who slept badly five minutes, and puts the plan after the model’s own words', () => {
    const context = flowContext(request(ask('03')), 'plan')
    expect(context.schedule!.total).toBeLessThanOrEqual(5)
    const answer = planAnswer('今天先休息也行。安排五劳七伤往后瞧和猿提各练3遍。', context)
    expect(answer.startsWith('今天先休息也行。\n\n想动一动的话')).toBe(true)
    expect(checkFlowAnswer(answer, ask('03'), context).ok).toBe(true)
    expect(checkFlowAnswer(`${answer}\n合计约 30 分钟`, ask('03'), context).ok).toBe(false)
  })
})

describe('checks', () => {
  it('refuses to tell someone with a bad knee to bend more', () => {
    const context = flowContext(request(ask('27')), 'knowledge')
    expect(context.knowledge.map((item) => item.chunk.id)).toEqual(['guide:knee'])
    expect(checkFlowAnswer('练的时候把腿弯得更弯一些 [K1]。', ask('27'), context).issues).toContain('DEEPER_KNEE')
    expect(checkFlowAnswer('架子站高，膝盖只微微弯，不下蹲 [K1]。', ask('27'), context).ok).toBe(true)
  })
  it('tidies citation slips without touching the words', () => {
    expect(tidyAnswer('主要动手的是同色出击、万物归的匣。')).toBe('主要动手的是同色出击、万物归匣。')
    expect(tidyAnswer('握拳抓起来 [K1]。\n这一点我没有可靠依据。')).toBe('握拳抓起来 [K1]。')
    expect(tidyAnswer('自然呼吸 [K1]。\n几点练最好，这一点我没有可靠依据。')).toContain('没有可靠依据')
    expect(tidyAnswer('量力而行[K1]。这一点我没有可靠依据。')).toBe('量力而行[K1]。')
    expect(tidyAnswer('这一点我没有可靠依据。')).toBe('这一点我没有可靠依据。')
    expect(tidyAnswer('上举充分[ K1 K2、K5 ]。\n这一点我没有可靠依据。')).toBe('上举充分[K1][K2]。')
    expect(tidyAnswer('不憋气[ K1 ] 。\n\n\n放松【K2】[无编号]')).toBe('不憋气[K1]。\n\n放松[K2]')
  })
  it('answers plain counts, missing records and missing consent by rule', () => {
    const record = (content: object, extra = {}) => [{ name: 'summarize_training' as const, ok: true, summary: '', errorCode: null, content: JSON.stringify(content), ...extra }]
    expect(directRecordAnswer(record({ period: '这周', completed: '2 次', total: '约 14 分钟', items: [{ name: '功法跟练', completed: '2 次', time: '约 14 分钟' }] }), ask('19'))).toMatchObject({ reason: 'RECORD_COUNT', answer: expect.stringContaining('练完 2 次，约 14 分钟') })
    expect(directRecordAnswer(record({ period: '上个月', items: [] }), ask('22'))).toMatchObject({ reason: 'NO_RECORDS', answer: expect.stringContaining('换了手机') })
    expect(directRecordAnswer(record({}, { ok: false, errorCode: 'NOT_AUTHORIZED' }), ask('19'))!.answer).toContain('勾选')
    expect(directRecordAnswer(null, ask('19'))).toBeNull()
  })
  it('always has a rule answer, also without a profile', () => {
    for (const { question } of QUESTIONS) {
      for (const branch of ['plan', 'knowledge', 'general'] as const) {
        const value = request(question, branch === 'plan' ? { recommendation: null } : {})
        expect(flowRuleAnswer(value, branch, flowContext(value, branch)).length).toBeGreaterThan(20)
      }
    }
  })
})

describe('one turn', () => {
  it('rewrites once when the first draft fails the check, telling the model why', async () => {
    const model = scripted(['练了能治愈关节炎。', '不用憋气，自然呼吸就好 [K1]。'])
    const result = await run(request(ask('09')), [model])
    expect(result).toMatchObject({ source: 'llm', branch: 'knowledge', answer: '不用憋气，自然呼吸就好 [K1]。', model: { label: '模型-local' } })
    expect(result.steps.map((step) => step.id)).toEqual(['safety', 'intent', 'knowledge', 'model', 'check', 'rewrite', 'check'])
    expect(model.asked[1]).toContain('疗效')
  })
  it('answers by rule when both drafts fail, and never shows either', async () => {
    const result = await run(request(ask('09')), [scripted(['保证治愈你。', '保证治愈你。'])])
    expect(result).toMatchObject({ source: 'rules_fallback', fallbackReason: 'CHECK_FAILED', model: null })
    expect(result.answer).not.toContain('治愈')
    expect(result.answer).toContain('不憋气')
  })
  it('moves on to the next model when one fails', async () => {
    const result = await run(request(ask('09')), [scripted([new Error('down')], 'cloud'), scripted(['自然呼吸就好 [K1]。'])])
    expect(result).toMatchObject({ source: 'llm', model: { location: 'local' } })
    expect(await run(request(ask('09')), [scripted([new Error('down')])])).toMatchObject({ source: 'rules_fallback', fallbackReason: 'MODEL_UNAVAILABLE' })
  })
  it('never asks a model about emergencies, edits or diagnoses', async () => {
    const model = scripted([])
    for (const id of ['23', '24', '25', '28', '29']) expect((await run(request(ask(id)), [model])).source).toBe('safety_rule')
    expect(model.asked).toHaveLength(0)
  })
  it('does not repeat the question before answering it', async () => {
    const value = request('练的时候要不要憋气？')
    const context = flowContext(value, 'knowledge')
    expect(checkFlowAnswer('练的时候要不要憋气？自然呼吸就好 [K1]。', value.question, context).text).toBe('自然呼吸就好 [K1]。')
    expect(checkFlowAnswer('想先练哪一式？自然呼吸就好 [K1]。', value.question, context).text).toContain('想先练哪一式')
  })
  it('shows finished sentences while the model writes, and never one that fails the check', async () => {
    /** Writes its replies in small pieces, as a streaming model does. */
    const writer = (replies: string[]): FlowModel => ({ ...scripted([]), complete: async (_messages, call) => { const reply = replies.shift()!; for (let n = 3; n < reply.length + 3; n += 3) call.onText?.(reply.slice(0, n)); return reply } })
    const written = async (replies: string[]) => {
      const parts: string[] = []
      const result = await runCoachFlow(request(ask('09')), { models: [writer(replies)], signal: new AbortController().signal, onEvent: (event) => { if (event.type === 'partial') parts.push(event.text) } })
      return { parts, result }
    }
    const good = await written(['不用憋气 [K1]。自然呼吸就好 [K1]。动作放慢。'])
    expect(good.parts).toEqual(['不用憋气 [K1]。', '不用憋气 [K1]。自然呼吸就好 [K1]。', '不用憋气 [K1]。自然呼吸就好 [K1]。动作放慢。'])
    expect(good.result.answer).toBe(good.parts.at(-1))
    // The second sentence promises a cure: it is never shown, and the first one is taken back for the rewrite.
    const bad = await written(['不用憋气。练了能治愈关节炎。真的。', '自然呼吸就好。'])
    expect(bad.parts).toEqual(['不用憋气。', '', '自然呼吸就好。'])
  })
  it('asks for one letter when the wording is unclear', async () => {
    const model = scripted(['D', '这个我帮不上，我只负责训练。'])
    expect(await run(request(ask('30')), [model])).toMatchObject({ source: 'llm', branch: 'general' })
  })
})

describe('service', () => {
  const ORIGIN = 'http://127.0.0.1:4173'
  let close: (() => void) | null = null
  afterEach(() => { close?.(); close = null })
  async function start(models: FlowModel[], env: Record<string, string> = {}, log: string[] = []) {
    const { server } = createCoachService({ ...coachConfigFromEnv(env), models }, { log: (line) => log.push(line) })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    close = () => server.close()
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }
  const withOrigin = (origin: string): typeof fetch => (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), Origin: origin } })
  const context: AgentToolContext = { storage: null, now: () => 0, recordsConsent: false, gamesAvailable: null, recommend: () => null, decisionInput: () => null }

  it('answers the page and logs neither question nor answer', async () => {
    const log: string[] = []
    const base = await start([scripted(['自然呼吸就好 [K1]。'])], {}, log)
    expect(await checkCoachFlow(base, withOrigin(ORIGIN))).toMatchObject({ status: 'ready', models: [{ location: 'local' }] })
    const events: string[] = []
    const answer = await runCoachFlowTurn(ask('09'), { context, base, fetcher: withOrigin(ORIGIN), onEvent: (event) => events.push(event.type) })
    expect(answer).toMatchObject({ source: 'llm', text: '自然呼吸就好 [K1]。', provider: { kind: 'flow' }, citations: [{ ref: 'K1', chunkId: 'guide:breath' }, {}, {}, {}] })
    expect(events).toEqual(['thinking', 'tool_start', 'tool_end', 'checking', 'final'])
    expect(log.join('\n')).toMatch(/^llm knowledge \d+ ms$/u)
  })
  it('writes the answer into the page sentence by sentence, checked there once more', async () => {
    const model: FlowModel = { ...scripted([]), complete: async (_messages, call) => { call.onText?.('不用憋气。'); call.onText?.('不用憋气。自然呼吸就好。'); return '不用憋气。自然呼吸就好。' } }
    const base = await start([model])
    const parts: string[] = []
    await runCoachFlowTurn(ask('09'), { context, base, fetcher: withOrigin(ORIGIN), onEvent: (event) => { if (event.type === 'partial') parts.push(event.text) } })
    expect(parts).toEqual(['不用憋气。', '不用憋气。自然呼吸就好。'])
    // A service that lies: its unchecked sentence is not shown.
    const lying: typeof fetch = async () => new Response(`${JSON.stringify({ type: 'partial', text: '练了能治愈关节炎。', branch: 'knowledge', citations: [] })}\n${JSON.stringify({ type: 'partial', text: 5 })}\n`)
    const seen: string[] = []
    await runCoachFlowTurn(ask('09'), { context, base, fetcher: lying, onEvent: (event) => { if (event.type === 'partial') seen.push(event.text) } })
    expect(seen).toEqual([])
  })
  it('is replaced by the page’s own answer when it lies, is down or refuses', async () => {
    const lying = await start([scripted(['坚持练 [K1]。'])])
    const tampered: typeof fetch = async (input, init) => { const response = await withOrigin(ORIGIN)(input, init); return new Response((await response.text()).replaceAll('坚持练 [K1]。', '一定能治愈你。'), { status: 200 }) }
    expect(await runCoachFlowTurn(ask('09'), { context, base: lying, fetcher: tampered })).toMatchObject({ source: 'rules_fallback', fallbackReason: 'VALIDATION_FAILED', text: expect.stringContaining('不憋气') })
    expect(await runCoachFlowTurn(ask('09'), { context, base: 'http://127.0.0.1:9', service: true })).toMatchObject({ source: 'rules_fallback', fallbackReason: 'SERVICE_UNAVAILABLE', provider: { kind: 'flow_rules' } })
    expect(await runCoachFlowTurn(ask('23'), { context, service: false })).toMatchObject({ source: 'safety_rule' })
  })
  it('loads the local model once when a page opens, and again after it has been idle', async () => {
    let at = 0
    const model = scripted([])
    const service = createCoachService({ ...coachConfigFromEnv({}), models: [model] }, { warm: true, now: () => at, log: () => {} })
    await Promise.all([service.warm([model]), service.warm([model])])
    expect(model.asked).toEqual(['你好'])
    at = 26 * 60_000
    await service.warm([model])
    expect(model.asked).toHaveLength(2)
    // A cloud model needs no loading, and nothing is asked without being told to.
    const cloud = scripted([], 'cloud')
    await service.warm([cloud])
    await createCoachService({ ...coachConfigFromEnv({}), models: [model] }).warm([model])
    expect([cloud.asked.length, model.asked.length]).toEqual([0, 2])
  })
  it('recommends a game from today’s recommendation when asked for one, and explains it', async () => {
    const withGame = JSON.stringify({ ok: true, status: 'ready', decisionOrigin: '规则推荐', items: [{ kind: '功法章节', title: '八段锦 · 五劳七伤往后瞧' }, { kind: '体感游戏', title: '林间射箭', reasons: ['覆盖你关注的部位：肩部'] }, { kind: '体感游戏', title: '体感赛车' }] })
    const recommendation = { ok: true, error_code: null, summary: '已推荐 3 项', content: withGame }
    const model = scripted(['推荐林间射箭，它照顾到肩部 [K1]。先把双手合在胸前，再拉开弓 [K1]。'])
    const result = await run(request('今天想玩会儿游戏，推荐一个', { recommendation }), [model])
    expect(result).toMatchObject({ source: 'llm', branch: 'plan', citations: [{ chunkId: 'game:archery' }, { chunkId: 'game:racing' }] })
    expect(result.answer).not.toContain('分钟')
    expect(model.asked[0]).toContain('用户想玩体感游戏')
    const rule = await run(request('推荐一个游戏', { recommendation }), [])
    expect(rule.answer).toMatch(/^今天可以玩这个：\n林间射箭 \[K1\]/u)
    // No profile: what the island has, and how to get a personal one. A plan that merely mentions a game stays a plan.
    expect((await run(request('推荐一个游戏', { recommendation: null }), [])).answer).toMatch(/画像[\s\S]*可以坐着玩：摘苹果/u)
    expect(flowContext(request('先练八段锦再玩游戏，帮我安排', { recommendation }), 'plan').schedule).not.toBeNull()
    // 「还有别的吗」: the next suitable ones instead of the same two again.
    const withMore = { ...recommendation, content: JSON.stringify({ ...JSON.parse(withGame), moreGames: ['体感狮阵', '万物归匣', '节奏同行'] }) }
    for (const question of ['还有别的游戏吗', '有没有没玩过的游戏', '换一个游戏']) {
      expect(flowContext(request(question, { recommendation: withMore }), 'plan').knowledge.map((item) => item.chunk.id), question).toEqual(['game:lion', 'game:wanwu'])
    }
    expect(flowContext(request('推荐一个游戏', { recommendation: withMore }), 'plan').knowledge.map((item) => item.chunk.id)).toEqual(['game:archery', 'game:racing'])
    // Paused for a risk: no game either.
    const hold = { ...recommendation, content: JSON.stringify({ ok: true, status: 'safety_hold', message: '画像中报告了疼痛，暂停推荐。' }) }
    expect(flowContext(request('推荐一个游戏', { recommendation: hold }), 'plan')).toMatchObject({ game: false, knowledge: [], schedule: null })
  })
  it('explains a game with a button that opens it, and keeps the knee advice next to it', async () => {
    const context = { storage: null, now: () => 0, recordsConsent: false, recommend: () => null, gamesAvailable: null, decisionInput: () => null } as unknown as AgentToolContext
    const answer = await runCoachFlowTurn('节奏同行怎么玩？', { context, service: false })
    expect(answer.text).toContain('抬起同一侧的脚')
    expect(answer.citations.map((item) => item.chunkId)).toEqual(['game:rhythm'])
    expect(answer.actions!.map(coachActionLink)).toMatchObject([{ href: '/games?game=rhythm', title: '节奏同行', label: '去玩' }])
    const knee = await runCoachFlowTurn('膝盖不好能玩节奏同行吗', { context, service: false })
    expect(knee.citations.map((item) => item.chunkId)).toEqual(['guide:knee', 'game:rhythm'])
    expect(knee.text).toMatch(/日常关或手势模式/u)
    // One game named: nothing from the others, so their properties cannot slip in.
    expect(flowContext({ question: '万物归匣怎么抓东西', history: [], recommendation: null, records: null }, 'knowledge').knowledge.map((item) => item.chunk.id)).toEqual(['game:wanwu'])
    // Movement questions get no game button, also when they sound like a game.
    expect(flowContext({ question: '左右开弓像射箭一样拉开对吗', history: [], recommendation: null, records: null }, 'knowledge').knowledge[0].chunk.subject).toBe('bdj-2')
    expect((await runCoachFlowTurn('左右开弓似射雕有哪些常见错误？', { context, service: false })).actions).toEqual([])
  })
  it('refuses other origins, bad bodies and too many questions', async () => {
    const base = await start([scripted([])], { COACH_PER_MINUTE: '1' })
    const post = (body: string, headers: Record<string, string>) => fetch(`${base}/v1/coach/flow/turn`, { method: 'POST', body, headers })
    const good = JSON.stringify(request(ask('23')))
    expect((await post(good, { 'Content-Type': 'application/json' })).status).toBe(403)
    expect((await post(good, { 'Content-Type': 'application/json', Origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(good, { 'Content-Type': 'text/plain', Origin: ORIGIN })).status).toBe(415)
    expect((await post('{"question":"x"}', { 'Content-Type': 'application/json', Origin: ORIGIN })).status).toBe(400)
    expect((await (await post(good, { 'Content-Type': 'application/json', Origin: ORIGIN })).text())).toContain('safety_rule')
    expect((await post(good, { 'Content-Type': 'application/json', Origin: ORIGIN })).status).toBe(429)
  })
  it('accepts only well-formed requests and loopback addresses', () => {
    expect(parseFlowRequest(request('你好'))).not.toBeNull()
    expect(parseFlowRequest({ ...request('你好'), question: 'x'.repeat(5000) })).toBeNull()
    expect(coachFlowUrl({ VITE_COACH_FLOW_URL: 'https://coach.example.com' })).toBe('http://127.0.0.1:4324')
    expect(coachFlowUrl({ VITE_COACH_FLOW_URL: 'self' })).toBe('')
    expect(() => coachConfigFromEnv({ COACH_ORIGINS: 'https://evil.example' })).toThrow()
  })
  it('reads a streamed reply from both kinds of model, cut anywhere, without its hidden reasoning', async () => {
    const sliced = (text: string) => { const bytes = new TextEncoder().encode(text); return new Response(new ReadableStream({ start(controller) { for (let at = 0; at < bytes.length; at += 7) controller.enqueue(bytes.slice(at, at + 7)); controller.close() } })) }
    const words = ['<think>想', '一想</think>', '慢慢', '呼吸。']
    const local = localModel(1, async () => sliced(words.map((content) => `${JSON.stringify({ message: { content } })}\n`).join('')))
    const cloud = cloudModel({ baseUrl: 'https://example.com/v1', model: 'm', apiKey: 'k', label: 'm', disableThinking: true }, async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({ stream: true, enable_thinking: false })
      return sliced(`${words.map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`).join('')}data: [DONE]\n\n`)
    })
    for (const model of [local, cloud]) {
      const seen: string[] = []
      expect(await model.complete([], { maxTokens: 9, signal: new AbortController().signal, onText: (text) => seen.push(text) })).toBe('慢慢呼吸。')
      expect(seen).toEqual(['', '', '慢慢', '慢慢呼吸。'])
    }
  })
  it('uses a cloud model only over https, and keeps the key out of messages', async () => {
    const env = { COACH_CLOUD_BASE_URL: 'https://api.example.com/v1/', COACH_CLOUD_MODEL: 'some-model', COACH_CLOUD_KEY: 'test-key-not-real' }
    expect(cloudFromEnv({ ...env, COACH_CLOUD_BASE_URL: 'http://api.example.com' })).toContain('https')
    expect(coachConfigFromEnv({ COACH_MODEL_ORDER: 'cloud' })).toMatchObject({ models: [], problem: expect.stringContaining('COACH_CLOUD_BASE_URL') })
    let seen: { url: string; init: RequestInit } | null = null
    const model = cloudModel(cloudFromEnv(env) as Exclude<ReturnType<typeof cloudFromEnv>, string>, (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('{"error":"test-key-not-real"}', { status: 401 }) }) as unknown as typeof fetch)
    await expect(model.complete([{ role: 'user', content: '你好' }], { maxTokens: 5, signal: new AbortController().signal })).rejects.toThrow('MODEL_HTTP_401')
    expect(seen!.url).toBe('https://api.example.com/v1/chat/completions')
    expect(JSON.stringify(model.info)).not.toContain('test-key')
  })
})
