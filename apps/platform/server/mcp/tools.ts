import { runCoachDecision } from '../../src/features/coachAgent/runDecision'
import type { CoachProfile } from '../../src/features/coachAgent/recommendation/types'
import { buildSchedule, recommendedItems, scheduleText } from '../../src/features/coachLlm/flow/schedule'
import { COACH_FLOW_PROTOCOL, type FlowRecommendation } from '../../src/features/coachLlm/flow/protocol'
import { buildRecommendationEnvelope } from '../../src/features/coachLlm/recommendationEnvelope'
import { executeAgentTool, type AgentToolContext } from '../../src/features/coachLlm/tools'
import { ISLAND_HOW_TO_PLAY } from '../../src/features/island/howToPlay'
import { ISLAND_GAMES } from '../../src/features/island/session'
import { runCoachFlow } from '../coachFlow/flow'
import type { FlowModel } from '../coachFlow/models'

/**
 * FormPilot as MCP tools. Each one calls the code the product itself runs: the same knowledge search, the same decision
 * engine with its safety rules, the same coaching workflow with its answer check. Read-only, and without any access to
 * training records: those stay in the user's browser.
 */
export interface McpTool {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  run(args: Record<string, unknown>, signal: AbortSignal): Promise<McpToolResult>
}
export interface McpToolResult { ok: boolean; text: string; data?: Record<string, unknown> }

const list = (values: readonly string[], description: string) => ({ type: 'array', items: { type: 'string', enum: values }, minItems: 1, uniqueItems: true, description })
const PROFILE = {
  goals: list(['mobility', 'upper_limb', 'daily', 'rehab_support'], '目标：肩颈活动、上肢功能练习、日常锻炼、康复辅助'),
  difficulties: list(['stiffness', 'reach_difficulty', 'soreness', 'sedentary', 'none'], '目前的困难：僵硬、抬手困难、酸痛、久坐、没有（none 不与其他同选）'),
  regions: list(['shoulders', 'neck', 'arms', 'trunk', 'legs'], '想练的部位'),
  preference: { type: 'string', enum: ['routine', 'game', 'mixed'], description: '功法、游戏或都可以' },
  risk: { type: 'string', enum: ['none', 'acute_pain', 'dizziness', 'recent_injury'], description: '今天有没有急性疼痛、头晕或近期受伤；要先问用户，不能替用户填 none' },
}
const PROFILE_KEYS = ['goals', 'difficulties', 'regions', 'preference', 'risk'] as const

const profileOf = (args: Record<string, unknown>): CoachProfile => ({ version: 1, ...Object.fromEntries(PROFILE_KEYS.map((key) => [key, args[key]])), acknowledged: true }) as unknown as CoachProfile
/** The runtime of the competition build: model ranking inside the rule-made safety pool. */
const decide = (args: Record<string, unknown>) => runCoachDecision(profileOf(args), 'profile_only', { mode: 'active', allowExperimentalModel: true, source: 'competition_build' }, null)

async function recommend(args: Record<string, unknown>): Promise<FlowRecommendation | null> {
  const { input } = decide(args)
  const envelope = await buildRecommendationEnvelope(input ? { ...input } : null, { mode: 'active', allowExperimentalModel: true })
  return envelope && { ok: envelope.ok, error_code: envelope.error_code, summary: envelope.summary, content: envelope.content }
}

export function createMcpTools(models: () => Promise<readonly FlowModel[]>): McpTool[] {
  const context: AgentToolContext = { storage: null, now: () => Date.now(), recordsConsent: false, gamesAvailable: null, recommend: () => null }
  const parsed = (content: string) => JSON.parse(content) as Record<string, unknown>
  return [
    {
      name: 'search_knowledge', title: '查功法知识库',
      description: '检索八段锦、太极拳、五禽戏、易筋经、热身动作和训练常识的知识库，返回带编号和出处的条目。没有足够相关的条目时会直说。',
      inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string', maxLength: 200, description: '例如“左右开弓似射雕 常见错误”' }, topic: { type: 'string', enum: ['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing', 'warmup', 'any'] } }, additionalProperties: false },
      async run(args) {
        const result = await executeAgentTool({ name: 'search_knowledge', arguments: args }, context)
        return { ok: result.ok, text: result.citations.map((item) => `[${item.ref}] ${item.title}\n${item.text}\n出处：${item.source}`).join('\n\n') || result.summary, data: parsed(result.content) }
      },
    },
    {
      name: 'get_catalog', title: '看有哪些内容',
      description: '列出 FormPilot 的功法与每一式、热身动作和海岛上的体感游戏。',
      inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['routines', 'warmup', 'games', 'all'] } }, additionalProperties: false },
      async run(args) {
        const data = parsed((await executeAgentTool({ name: 'get_catalog', arguments: args }, context)).content)
        delete data.gameService
        return { ok: true, text: JSON.stringify(data), data }
      },
    },
    {
      name: 'explain_game', title: '讲一个体感游戏怎么玩',
      description: '返回海岛上某个体感游戏的玩法、会动到哪里和注意事项。',
      inputSchema: { type: 'object', required: ['game'], properties: { game: { type: 'string', enum: ISLAND_GAMES.map((game) => game.title) } }, additionalProperties: false },
      async run(args) {
        const game = ISLAND_GAMES.find((item) => item.title === args.game)
        const guide = game && ISLAND_HOW_TO_PLAY[game.id]
        if (!guide) return { ok: false, text: '没有这个游戏。先用 get_catalog 看看岛上有哪些。' }
        return { ok: true, text: [game.title, guide.play, `会动到：${guide.body}`, ...(guide.advice ? [guide.advice] : [])].join('\n'), data: { title: game.title, ...guide } }
      },
    },
    {
      name: 'recommend_training', title: '按情况推荐训练',
      description: '用 FormPilot 的决策模型和安全规则，按一个人的目标、困难和部位推荐功法与游戏；给出可用时间就排成时间表。报告了疼痛、头晕或近期受伤时会暂停推荐。',
      inputSchema: { type: 'object', required: [...PROFILE_KEYS], properties: { ...PROFILE, minutes: { type: 'number', minimum: 3, maximum: 60, description: '今天有多少分钟' } }, additionalProperties: false },
      async run(args) {
        const found = await recommend(args)
        if (!found) return { ok: false, text: '画像不完整或选项不对：困难里的 none 不能和其他同选，每一项至少选一个。' }
        const data = parsed(found.content)
        const slate = (data.items as Array<{ kind: string; title: string }> | undefined) ?? []
        const schedule = typeof args.minutes === 'number' ? buildSchedule(recommendedItems(slate), args.minutes) : null
        const text = data.status === 'safety_hold' ? String(data.message) : [found.summary, ...slate.map((item) => `· ${item.kind}「${item.title}」`), ...(schedule ? [scheduleText(schedule)] : [])].join('\n')
        return { ok: found.ok, text, data: { ...data, ...(schedule ? { schedule: { minutes: schedule.total, lines: schedule.lines } } : {}) } }
      },
    },
    {
      name: 'ask_coach', title: '问 AI 教练',
      description: '把一个问题交给 FormPilot 的完整教练流程：安全检查 → 判断类型 → 查知识库 → 大模型回答 → 核对出处和医疗表述。没有可用模型时用规则和知识库回答。',
      inputSchema: { type: 'object', required: ['question'], properties: { question: { type: 'string', minLength: 1, maxLength: 2000 } }, additionalProperties: false },
      async run(args, signal) {
        const result = await runCoachFlow({ protocol: COACH_FLOW_PROTOCOL, question: String(args.question).trim(), history: [], recommendation: null, records: null }, { models: await models(), signal })
        return { ok: true, text: result.answer, data: { source: result.source, model: result.model?.label ?? null, steps: result.steps, citations: result.citations } }
      },
    },
  ]
}
