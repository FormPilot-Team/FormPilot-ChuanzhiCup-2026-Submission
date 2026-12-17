import { STRATEGIES, type InterventionStrategy } from './protocol.ts'

/**
 * 决策引擎 v2 · 老师—学生蒸馏。
 *
 * 引擎在每个决策时刻整理一份“决策情境”（只用引擎本来就看得到的量）。
 * 离线时把同一份情境写成文字交给云端老师（Gemini Decision 2）做四选一，得到每种指导的概率；
 * 学生是一个很小的多项逻辑回归，从情境特征学老师的概率，运行时完全本地、不联网。
 * 学生的概率与用户状态模型的概率按权重融合（见 LocalAdaptiveDecisionEngine 的 student 选项）。
 */
export interface DecisionContext {
  /** 有效训练时长（秒） */
  activeSeconds: number
  /** 本秒是否出现正在跟踪的问题 */
  issuePresent: boolean
  /** 近 30 秒内该问题出现的比例 0–1 */
  errorFrequency: number
  /** 近 30 秒内观察到该问题的秒数 */
  errorSeconds: number
  /** 同一问题连续确认的纠错提示次数 */
  prompts: number
  /** 问题已纠正（10 秒稳定） */
  corrected: boolean
  /** 分数比本人基线低多少分；未知为 null */
  scoreDrop: number | null
  /** 当前动作节奏 / 本练习开头的节奏；未知为 null */
  tempoRatio: number | null
  /** 当前显示的指导与已显示秒数 */
  shown: InterventionStrategy
  shownSeconds: number
  /** 本问题已试过的指导，距上次开始的秒数；没试过为 null */
  tried: Record<Exclude<InterventionStrategy, 'CONTINUE_STANDARD'>, number | null>
  /** 当前是否允许建议休息（现有守卫） */
  restAllowed: boolean
}

export const STUDENT_FEATURES = [
  'bias', 'issuePresent', 'errorFrequency', 'errorSecondsNorm', 'promptsNorm', 'corrected',
  'scoreDropNorm', 'scoreKnown', 'tempoExcess', 'tempoKnown', 'activeMinutesNorm',
  'shownCue', 'shownSteps', 'shownRest', 'shownSecondsNorm',
  'triedCue', 'cueStaleNorm', 'triedSteps', 'stepsStaleNorm', 'triedRest', 'restAllowed',
] as const

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** 学生的输入向量（与 STUDENT_FEATURES 一一对应，都缩放到约 0–1） */
export function contextFeatures(c: DecisionContext): number[] {
  const stale = (s: number | null) => s === null ? 0 : clamp01(s / 30)
  return [
    1,
    c.issuePresent ? 1 : 0,
    clamp01(c.errorFrequency),
    clamp01(c.errorSeconds / 30),
    clamp01(c.prompts / 10),
    c.corrected ? 1 : 0,
    c.scoreDrop === null ? 0 : Math.max(-0.5, Math.min(1.5, c.scoreDrop / 30)),
    c.scoreDrop === null ? 0 : 1,
    c.tempoRatio === null ? 0 : Math.max(-0.5, Math.min(1.5, c.tempoRatio - 1)),
    c.tempoRatio === null ? 0 : 1,
    clamp01(c.activeSeconds / 600),
    c.shown === 'SWITCH_CUE' ? 1 : 0,
    c.shown === 'SHOW_DECOMPOSITION' ? 1 : 0,
    c.shown === 'SUGGEST_PAUSE' ? 1 : 0,
    c.shown === 'CONTINUE_STANDARD' ? 0 : clamp01(c.shownSeconds / 30),
    c.tried.SWITCH_CUE === null ? 0 : 1,
    stale(c.tried.SWITCH_CUE),
    c.tried.SHOW_DECOMPOSITION === null ? 0 : 1,
    stale(c.tried.SHOW_DECOMPOSITION),
    c.tried.SUGGEST_PAUSE === null ? 0 : 1,
    c.restAllowed ? 1 : 0,
  ]
}

export interface StudentWeights {
  id: string
  features: readonly string[]
  /** 每种策略一行，长度 = features.length */
  weights: Record<InterventionStrategy, number[]>
}

export function studentProbabilities(model: StudentWeights, c: DecisionContext): Record<InterventionStrategy, number> {
  const x = contextFeatures(c)
  const logits = STRATEGIES.map((s) => model.weights[s].reduce((sum, w, i) => sum + w * x[i], 0))
  const max = Math.max(...logits)
  const exp = logits.map((l) => Math.exp(l - max))
  const total = exp.reduce((a, b) => a + b, 0)
  return Object.fromEntries(STRATEGIES.map((s, i) => [s, exp[i] / total])) as Record<InterventionStrategy, number>
}

/** 用户状态模型与学生的几何融合：weight = 0 时就是 v2 */
export function fuseProbabilities(
  filter: Record<InterventionStrategy, number>, student: Record<InterventionStrategy, number>, weight: number,
): Record<InterventionStrategy, number> {
  const raw = STRATEGIES.map((s) => Math.max(1e-9, filter[s]) ** (1 - weight) * Math.max(1e-9, student[s]) ** weight)
  const total = raw.reduce((a, b) => a + b, 0)
  return Object.fromEntries(STRATEGIES.map((s, i) => [s, raw[i] / total])) as Record<InterventionStrategy, number>
}

/**
 * 学生怎样参与（蒸馏第二轮，见 docs/adaptive-training/distill-r2-plan.json）：
 * - full：四种策略整体几何融合（第一轮，会改变“要不要干预”，S3 未通过）
 * - split：“继续”和“休息”的概率保持 v2 原值，只按融合后的比例重新分配“换提示 / 分解步骤”之间的概率
 * - rank：概率数值全部用 v2 的，学生只决定“换提示 / 分解步骤”谁排在前面
 * split / rank 下“需要帮助”的概率与 v2 完全相同，所以要不要干预、要不要弃权都不变。
 */
export type StudentFusionMode = 'full' | 'split' | 'rank'
export const STUDENT_FUSION_MODES: readonly StudentFusionMode[] = ['full', 'split', 'rank']

/** 换提示在“换提示 + 分解步骤”里所占的比例：v2 与学生按权重几何融合 */
export function fusedCueShare(filter: Record<InterventionStrategy, number>, student: Record<InterventionStrategy, number>, weight: number): number | null {
  const fc = filter.SWITCH_CUE + filter.SHOW_DECOMPOSITION
  const sc = student.SWITCH_CUE + student.SHOW_DECOMPOSITION
  if (!(fc > 0) || !(sc > 0)) return null
  const rf = Math.min(1 - 1e-9, Math.max(1e-9, filter.SWITCH_CUE / fc))
  const rs = Math.min(1 - 1e-9, Math.max(1e-9, student.SWITCH_CUE / sc))
  const a = rf ** (1 - weight) * rs ** weight
  const b = (1 - rf) ** (1 - weight) * (1 - rs) ** weight
  return a / (a + b)
}

export function fuseStudent(
  filter: Record<InterventionStrategy, number>, student: Record<InterventionStrategy, number>, weight: number, mode: StudentFusionMode = 'full',
): Record<InterventionStrategy, number> {
  if (mode === 'full') return fuseProbabilities(filter, student, weight)
  const share = fusedCueShare(filter, student, weight)
  if (share === null) return { ...filter }
  if (mode === 'split') {
    const mass = filter.SWITCH_CUE + filter.SHOW_DECOMPOSITION
    return { ...filter, SWITCH_CUE: mass * share, SHOW_DECOMPOSITION: mass * (1 - share) }
  }
  const cueFirst = filter.SWITCH_CUE >= filter.SHOW_DECOMPOSITION
  if (share === .5 || (share > .5) === cueFirst) return { ...filter }
  return { ...filter, SWITCH_CUE: filter.SHOW_DECOMPOSITION, SHOW_DECOMPOSITION: filter.SWITCH_CUE }
}

const GUIDANCE_TEXT: Record<InterventionStrategy, string> = {
  CONTINUE_STANDARD: 'no extra guidance (standard demo and correction prompts only)',
  SWITCH_CUE: 'an alternative wording of the correction cue',
  SHOW_DECOMPOSITION: 'a step-by-step breakdown of the movement',
  SUGGEST_PAUSE: 'a suggestion to take a short rest',
}

/** 交给老师的文字描述（英文；只含合成训练状态，没有任何个人数据） */
export function describeContext(c: DecisionContext, exercise: string, issue: string): string {
  const lines = [
    'A home exercise app watches a user through a camera and gives real-time form feedback.',
    'Besides its standard demo and short correction prompts, every few seconds it may add one kind of extra guidance.',
    '',
    `Exercise: ${exercise}. Active training time so far: ${(c.activeSeconds / 60).toFixed(1)} minutes.`,
    `Form issue being tracked: "${issue}". It is ${c.issuePresent ? 'present' : 'not present'} at this moment, and was seen in ${Math.round(c.errorFrequency * 100)}% of the last 30 seconds (about ${Math.round(c.errorSeconds)} s).`,
    c.corrected
      ? 'The issue has been absent long enough that the app considers it corrected.'
      : `The app has given ${c.prompts} correction prompt${c.prompts === 1 ? '' : 's'} in a row for this issue without the user correcting it.`,
    c.scoreDrop === null ? 'Movement quality relative to this user\'s usual level: not known yet.'
      : `Movement quality score: ${Math.abs(Math.round(c.scoreDrop))} points ${c.scoreDrop >= 0 ? 'below' : 'above'} this user's usual level.`,
    c.tempoRatio === null ? 'Repetition tempo compared with the start of this exercise: not known yet.'
      : `Repetition tempo: each repetition takes ${c.tempoRatio.toFixed(2)}x as long as at the start of this exercise.`,
    c.shown === 'CONTINUE_STANDARD' ? 'Extra guidance currently shown: none.'
      : `Extra guidance currently shown: ${GUIDANCE_TEXT[c.shown]}, for ${Math.round(c.shownSeconds)} s.`,
  ]
  const tried = (['SWITCH_CUE', 'SHOW_DECOMPOSITION', 'SUGGEST_PAUSE'] as const).filter((s) => c.tried[s] !== null)
    .map((s) => `${GUIDANCE_TEXT[s]} (started ${Math.round(c.tried[s]!)} s ago)`)
  lines.push(tried.length ? `Already tried for this issue: ${tried.join('; ')}.` : 'No extra guidance has been tried for this issue yet.')
  lines.push(`A rest suggestion is ${c.restAllowed ? '' : 'not '}allowed at this moment by the app's safety rules.`)
  return lines.join('\n')
}

/** 老师的两道选择题；选项 ID 与本地策略、隐状态的对应 */
export const TEACHER_QUESTIONS = {
  guidance: {
    type: 'choice',
    instructions: 'Which extra guidance should the app show right now to help this user most, while avoiding unnecessary interruptions?',
    criteria: {
      continue: 'No extra guidance: keep the standard demo and correction prompts. Best when the issue is occasional, improving, or likely to resolve by itself.',
      cue: 'Switch to an alternative wording of the correction cue. Best when the user seems not to understand the current cue.',
      steps: 'Show a step-by-step breakdown of the movement. Best when the user has not mastered the movement pattern and cues alone are not working.',
      rest: 'Suggest a short voluntary rest. Best when the user seems tired, for example slower repetitions and dropping quality later in the session.',
    },
  },
  cause: {
    type: 'choice',
    instructions: 'What is the most likely reason behind the current situation?',
    criteria: {
      fine: 'There is no ongoing problem.',
      occasional: 'An occasional slip that will most likely resolve by itself.',
      cue: 'The user does not understand the current correction cue.',
      skill: 'The user has not yet mastered the movement pattern.',
      fatigue: 'The user is getting tired.',
    },
  },
} as const

export const TEACHER_GUIDANCE_TO_STRATEGY: Record<keyof typeof TEACHER_QUESTIONS.guidance.criteria, InterventionStrategy> = {
  continue: 'CONTINUE_STANDARD', cue: 'SWITCH_CUE', steps: 'SHOW_DECOMPOSITION', rest: 'SUGGEST_PAUSE',
}
export const TEACHER_CAUSE_TO_STATE = { fine: 'FINE', occasional: 'TRANSIENT', cue: 'CUE', skill: 'SKILL', fatigue: 'FATIGUE' } as const
