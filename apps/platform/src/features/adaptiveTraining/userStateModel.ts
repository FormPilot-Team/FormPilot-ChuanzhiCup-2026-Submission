import { STRATEGIES, type InterventionStrategy } from './protocol.ts'

/**
 * 决策引擎 v2 · 用户状态模型。
 *
 * 不直接给策略打分，而是每秒推断“这个问题更像哪一种”，再换算成每种干预合适的概率：
 *   FINE       没有持续问题            → 常规反馈
 *   TRANSIENT  偶发，不管也会自己好    → 常规反馈
 *   CUE        提示没听懂，换个说法会好 → 换一种提示
 *   SKILL      动作还不会，要拆开练    → 分解指导
 *   FATIGUE    累了，越做越差          → 建议休息
 * 这些是“哪种干预可能有用”的工程标签，不是医学判断。
 *
 * 推断是一个离散隐状态滤波：先按“当前在用的干预”推进状态（例如换提示后，CUE 会较快变成 FINE；
 * 如果换了提示问题还在，CUE 的可能就随之下降），再用本秒的观测（问题在不在、分数是否偏低、
 * 动作是否变慢、是否已纠正、同一问题是否已连续提示多次）更新。只有“动作变慢”指向疲劳；
 * 问题刚出现时分数掉下来的“质量下降”对每类问题都一样，不当作疲劳证据。
 * 先验和转移率按仿真的名义设定取值（结构就是照它设计的），证据幂次与选择阈值在仿真开发集上挑选。参数见 docs/adaptive-training/DECISION_ENGINE_V2.md。
 */
export const USER_STATES = ['FINE', 'TRANSIENT', 'CUE', 'SKILL', 'FATIGUE'] as const
export type UserState = typeof USER_STATES[number]
export type Belief = Record<UserState, number>

type ByAction = Record<InterventionStrategy, number>
type ByState = Record<UserState, number>

export interface UserStateParams {
  /** 新问题刚出现时的先验（FATIGUE 另按训练时长加入） */
  onsetPrior: { TRANSIENT: number; CUE: number; SKILL: number }
  /** 训练满 fatigueAfterSeconds 后，新问题是疲劳的先验份额（之前为 0，之间线性增加） */
  fatigueShare: number
  fatigueAfterSeconds: number
  /** 每秒从 FINE 出现新问题的概率 */
  newIssueRate: number
  /** 每秒“好转”为 FINE 的概率，按当前在用的干预 */
  resolve: { TRANSIENT: number; CUE: ByAction; SKILL: ByAction; FATIGUE: ByAction }
  /** 干预需要生效的时间（秒）：这之前按“没有干预”推进 */
  actionDelaySeconds: number
  /** 冷启动时，每次已确认的纠错提示约等于问题已持续多少秒 */
  promptSeconds: number
  /** P(本秒出现该问题 | 状态) */
  issue: ByState
  /** P(分数明显低于自己的基线 | 状态) */
  scoreLow: ByState
  /** P(动作节奏明显变慢 | 状态) */
  slowReps: ByState
  /** P(已纠正 | 状态)：只在“已纠正”时计入 */
  corrected: ByState
  /** P(同一问题已连续提示 ≥ persistentPrompts 次 | 状态)：只在成立时计入 */
  persistent: ByState
  persistentPrompts: number
  /**
   * “分数偏低”“节奏变慢”“已纠正”“连续提示”都是按时间窗口或累计算的，相邻几秒几乎是同一个证据，
   * 不能当成每秒独立的观测：似然取这个幂次；windowedOneSided 时，前两项“没出现”不计入。
   */
  windowedPower: number
  windowedOneSided: boolean
  /** 概率温度：> 1 更保守 */
  temperature: number
}

const action = (none: number, cue: number, steps: number, pause: number): ByAction =>
  ({ CONTINUE_STANDARD: none, SWITCH_CUE: cue, SHOW_DECOMPOSITION: steps, SUGGEST_PAUSE: pause })
const state = (fine: number, transient: number, cue: number, skill: number, fatigue: number): ByState =>
  ({ FINE: fine, TRANSIENT: transient, CUE: cue, SKILL: skill, FATIGUE: fatigue })

export const USER_STATE_PARAMS: Readonly<UserStateParams> = Object.freeze({
  onsetPrior: { TRANSIENT: 0.5, CUE: 0.28, SKILL: 0.22 },
  fatigueShare: 0.12,
  fatigueAfterSeconds: 180,
  newIssueRate: 0.033,
  resolve: {
    TRANSIENT: 0.15,
    CUE: action(0.01, 0.2, 0.1, 0.01),
    SKILL: action(0.004, 0.02, 0.12, 0.004),
    FATIGUE: action(0.01, 0.01, 0.01, 0.01),
  },
  actionDelaySeconds: 2,
  promptSeconds: 3,
  issue: state(0.06, 0.8, 0.8, 0.8, 0.8),
  scoreLow: state(0.1, 0.55, 0.55, 0.55, 0.55),
  slowReps: state(0.05, 0.05, 0.05, 0.05, 0.6),
  corrected: state(0.5, 0.05, 0.02, 0.02, 0.02),
  persistent: state(0.05, 0.15, 0.6, 0.6, 0.6),
  persistentPrompts: 3,
  windowedPower: 0.15,
  windowedOneSided: true,
  temperature: 1,
})

export interface UserStateObservation {
  /** 本秒是否出现正在跟踪的问题 */
  issuePresent: boolean
  /** 分数是否明显低于用户自己的基线；未知为 null */
  scoreLow: boolean | null
  /** 动作节奏是否明显变慢；未知为 null */
  slowReps: boolean | null
  corrected: boolean
  /** 同一问题连续确认的纠错提示次数 */
  prompts: number
  /** 当前在用的干预与已生效时长（秒） */
  applied: InterventionStrategy
  appliedSeconds: number
  /** 距上次观测（秒，有效训练时间） */
  dt: number
}

const STRATEGY_OF: Record<UserState, InterventionStrategy> = {
  FINE: 'CONTINUE_STANDARD', TRANSIENT: 'CONTINUE_STANDARD', CUE: 'SWITCH_CUE', SKILL: 'SHOW_DECOMPOSITION', FATIGUE: 'SUGGEST_PAUSE',
}

function normalize(belief: Belief): Belief {
  const total = USER_STATES.reduce((sum, s) => sum + belief[s], 0)
  if (!(total > 0) || !Number.isFinite(total)) return { FINE: 1, TRANSIENT: 0, CUE: 0, SKILL: 0, FATIGUE: 0 }
  return Object.fromEntries(USER_STATES.map((s) => [s, belief[s] / total])) as Belief
}

export class UserStateFilter {
  private belief: Belief = { FINE: 1, TRANSIENT: 0, CUE: 0, SKILL: 0, FATIGUE: 0 }

  constructor(readonly params: Readonly<UserStateParams> = USER_STATE_PARAMS) {}

  reset(): void {
    this.belief = { FINE: 1, TRANSIENT: 0, CUE: 0, SKILL: 0, FATIGUE: 0 }
  }

  get state(): Readonly<Belief> {
    return this.belief
  }

  private onset(activeSeconds: number): Belief {
    const p = this.params
    const fatigue = p.fatigueShare * Math.min(1, Math.max(0, activeSeconds / p.fatigueAfterSeconds))
    const rest = 1 - fatigue
    return { FINE: 0, TRANSIENT: p.onsetPrior.TRANSIENT * rest, CUE: p.onsetPrior.CUE * rest, SKILL: p.onsetPrior.SKILL * rest, FATIGUE: fatigue }
  }

  /**
   * 跟踪的问题换了（或第一次出现）：从“没事”重新开始，由每秒的观测决定它是不是真问题。
   * priorPrompts > 1 只在冷启动时传入（引擎刚建立或刚重置，没看到之前的训练）：这些已确认的提示
   * 说明问题已持续一段时间，按“没有干预、问题一直在”补上这段历史。换问题时旧问题的计数不算数。
   */
  startIssue(priorPrompts = 0, activeSeconds = 0): void {
    this.reset()
    const seconds = Math.min(60, Math.max(0, priorPrompts - 1) * this.params.promptSeconds)
    for (let k = 0; k < seconds; k += 1) {
      this.step({ issuePresent: true, scoreLow: null, slowReps: null, corrected: false, prompts: 0, applied: 'CONTINUE_STANDARD', appliedSeconds: 0, dt: 1 }, activeSeconds)
    }
  }

  /** 休息（暂停）足够久后回来：疲劳多半已缓解 */
  rested(): void {
    const moved = this.belief.FATIGUE * 0.8
    this.belief = normalize({ ...this.belief, FATIGUE: this.belief.FATIGUE - moved, FINE: this.belief.FINE + moved })
  }

  step(obs: UserStateObservation, activeSeconds: number): void {
    const p = this.params
    const dt = Math.min(3, Math.max(0, obs.dt))
    if (dt > 0) {
      const effective = obs.appliedSeconds >= p.actionDelaySeconds ? obs.applied : 'CONTINUE_STANDARD'
      const rate = (h: number) => 1 - (1 - h) ** dt
      const b = this.belief
      const toFine = {
        TRANSIENT: b.TRANSIENT * rate(p.resolve.TRANSIENT),
        CUE: b.CUE * rate(p.resolve.CUE[effective]),
        SKILL: b.SKILL * rate(p.resolve.SKILL[effective]),
        FATIGUE: b.FATIGUE * rate(p.resolve.FATIGUE[effective]),
      }
      const leaving = b.FINE * rate(p.newIssueRate)
      const onset = this.onset(activeSeconds)
      this.belief = {
        FINE: b.FINE - leaving + toFine.TRANSIENT + toFine.CUE + toFine.SKILL + toFine.FATIGUE,
        TRANSIENT: b.TRANSIENT - toFine.TRANSIENT + leaving * onset.TRANSIENT,
        CUE: b.CUE - toFine.CUE + leaving * onset.CUE,
        SKILL: b.SKILL - toFine.SKILL + leaving * onset.SKILL,
        FATIGUE: b.FATIGUE - toFine.FATIGUE + leaving * onset.FATIGUE,
      }
    }
    const likelihood = (table: ByState, seen: boolean, power = 1) => (s: UserState) => (seen ? table[s] : 1 - table[s]) ** power
    const terms: Array<(s: UserState) => number> = [likelihood(p.issue, obs.issuePresent)]
    const windowed = (table: ByState, seen: boolean | null, oneSided = p.windowedOneSided) => {
      if (seen === null || (!seen && oneSided)) return
      terms.push(likelihood(table, seen, p.windowedPower))
    }
    windowed(p.scoreLow, obs.scoreLow)
    windowed(p.slowReps, obs.slowReps)
    windowed(p.corrected, obs.corrected, true)
    windowed(p.persistent, obs.prompts >= p.persistentPrompts, true)
    this.belief = normalize(Object.fromEntries(USER_STATES.map((s) => [s, this.belief[s] * terms.reduce((acc, f) => acc * f(s), 1)])) as Belief)
  }

  /** 每种干预“合适”的概率（温度校正后），和为 1 */
  strategyProbabilities(): Record<InterventionStrategy, number> {
    const raw = Object.fromEntries(STRATEGIES.map((s) => [s, 0])) as Record<InterventionStrategy, number>
    for (const s of USER_STATES) raw[STRATEGY_OF[s]] += this.belief[s]
    const t = this.params.temperature
    const scaled = STRATEGIES.map((s) => Math.max(1e-9, raw[s]) ** (1 / t))
    const total = scaled.reduce((a, b) => a + b, 0)
    return Object.fromEntries(STRATEGIES.map((s, i) => [s, scaled[i] / total])) as Record<InterventionStrategy, number>
  }
}

export { STRATEGY_OF as USER_STATE_STRATEGY }
