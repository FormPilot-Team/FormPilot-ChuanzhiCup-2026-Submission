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

/**
 * 因人而异：一段问题（从“有问题的概率过半”到“没事”的概率回到 EPISODE_CLOSE，或训练结束 / 换问题）留下的记录：
 * [偶发, 需要换说法, 需要分解] 三类各自对这段经历的相对似然（和为 1，已除去当时用的先验），以及这段不是疲劳的权重。
 * 只存似然而不存“按当时先验算出的归类”，这样以后能用全部记录重新估计这个人的比例，早期记录不会一直被全体先验拉向平均。
 */
/** 训练中用户一键反馈：没看懂 / 累了 */
export type UserSignal = 'confused' | 'tired'

export type PersonalEpisode = readonly [transient: number, cue: number, skill: number, weight: number]
/** tired：本次训练每次点“累了”时已有效训练的秒数（只在开了一键反馈时记录） */
export interface PersonalEvidence { episodes: PersonalEpisode[]; tired?: number[] }
export const EPISODE_OPEN = 0.5
export const EPISODE_CLOSE = 0.9
export type PersonalShares = { TRANSIENT: number; CUE: number; SKILL: number }
const PERSONAL_TYPES = ['TRANSIENT', 'CUE', 'SKILL'] as const

/**
 * 由问题段记录估计这个人被计成三类的比例（EM，狄利克雷先验：strength 段典型比例 reference）。没有记录时返回 reference。
 */
export function estimatePersonalShares(episodes: readonly PersonalEpisode[], strength: number, reference: Readonly<PersonalShares>): PersonalShares {
  const refTotal = PERSONAL_TYPES.reduce((a, k) => a + reference[k], 0)
  const ref = PERSONAL_TYPES.map((k) => reference[k] / refTotal)
  const n = episodes.reduce((a, e) => a + e[3], 0)
  let w = [...ref]
  if (n > 0) {
    for (let iter = 0; iter < 200; iter += 1) {
      const c = [0, 0, 0]
      for (const e of episodes) {
        const z = w[0] * e[0] + w[1] * e[1] + w[2] * e[2]
        if (!(z > 0)) continue
        for (let k = 0; k < 3; k += 1) c[k] += e[3] * w[k] * e[k] / z
      }
      const next = c.map((ck, k) => (strength * ref[k] + ck) / (strength + n))
      const change = Math.abs(next[0] - w[0]) + Math.abs(next[1] - w[1]) + Math.abs(next[2] - w[2])
      w = next
      if (change < 1e-9) break
    }
  }
  return { TRANSIENT: w[0], CUE: w[1], SKILL: w[2] }
}

/**
 * 这个人的问题刚出现时的先验 ∝ 全体先验 × 个人计数比例 / 典型的人的计数比例（reference）。
 * 除以 reference 是为了抵消计数本身的偏差（很短的偶发问题常常还没确认就好了，会被漏计）：
 * 没有记录、或与典型的人一样时，就是全体先验。reference 缺省 = 全体先验（不纠偏）。
 */
export function personalOnsetPrior(
  population: UserStateParams['onsetPrior'], episodes: readonly PersonalEpisode[], strength: number, reference?: Readonly<PersonalShares>,
): UserStateParams['onsetPrior'] {
  const total = PERSONAL_TYPES.reduce((a, k) => a + population[k], 0)
  if (!episodes.length || !(total > 0)) return { ...population }
  const ref = reference ?? population
  const refTotal = PERSONAL_TYPES.reduce((a, k) => a + ref[k], 0)
  const shares = estimatePersonalShares(episodes, strength, ref)
  const raw = PERSONAL_TYPES.map((k) => population[k] * shares[k] / (ref[k] / refTotal))
  const sum = raw.reduce((a, b) => a + b, 0)
  return { TRANSIENT: total * raw[0] / sum, CUE: total * raw[1] / sum, SKILL: total * raw[2] / sum }
}

/**
 * 这个人一般练多久会累：按点“累了”时已练的秒数估计。和“因人而异”一样按典型的人纠偏：
 * 典型的人点“累了”的时间（几何平均）为 reference 秒时，全体用 population 秒；这个人的 log 时间均值
 * 与 strength 个“典型的点击”合并（收缩）后，按比例换算。没有点击时就是 population。
 */
export function personalFatigueAfter(tired: readonly number[], strength: number, reference: number, population: number): number {
  const xs = tired.filter((t) => Number.isFinite(t) && t >= 1)
  if (!xs.length || !(reference > 0) || !(population > 0)) return population
  const logRef = Math.log(reference)
  const shrunk = (xs.reduce((a, t) => a + Math.log(t), 0) + strength * logRef) / (xs.length + strength)
  return population * Math.exp(shrunk - logRef)
}

function normalize(belief: Belief): Belief {
  const total = USER_STATES.reduce((sum, s) => sum + belief[s], 0)
  if (!(total > 0) || !Number.isFinite(total)) return { FINE: 1, TRANSIENT: 0, CUE: 0, SKILL: 0, FATIGUE: 0 }
  return Object.fromEntries(USER_STATES.map((s) => [s, belief[s] / total])) as Belief
}

export class UserStateFilter {
  private belief: Belief = { FINE: 1, TRANSIENT: 0, CUE: 0, SKILL: 0, FATIGUE: 0 }
  private episodeOpen = false
  private evidence: PersonalEpisode[] = []

  constructor(readonly params: Readonly<UserStateParams> = USER_STATE_PARAMS) {}

  reset(): void {
    this.closeOpenEpisode()
    this.belief = { FINE: 1, TRANSIENT: 0, CUE: 0, SKILL: 0, FATIGUE: 0 }
  }

  /**
   * 取走本次累计的问题段软计数并清零。includeOpen：还没结束的那段也按当前判断计入（训练结束时用）。
   * 一段问题按“它更像哪一类”分摊；分给疲劳的部分不计入（疲劳另有时长先验）。
   */
  takeEvidence(includeOpen = false): PersonalEvidence {
    if (includeOpen) this.closeOpenEpisode()
    const episodes = this.evidence
    this.evidence = []
    return { episodes }
  }

  /** weights = 这段经历归到各类的后验（含当时的先验）；除以当时的先验得到相对似然 */
  private addEpisode(weights: Record<'TRANSIENT' | 'CUE' | 'SKILL' | 'FATIGUE', number>): void {
    const total = weights.TRANSIENT + weights.CUE + weights.SKILL + weights.FATIGUE
    const tcs = weights.TRANSIENT + weights.CUE + weights.SKILL
    if (!(total > 0) || !(tcs > 0)) return
    const prior = this.params.onsetPrior
    const ratio = PERSONAL_TYPES.map((k) => prior[k] > 0 ? weights[k] / prior[k] : 0)
    const z = ratio[0] + ratio[1] + ratio[2]
    if (!(z > 0)) return
    this.evidence.push([ratio[0] / z, ratio[1] / z, ratio[2] / z, tcs / total])
  }

  /** 问题没有好转就结束（换了问题、训练结束）：按当前判断分摊 */
  private closeOpenEpisode(): void {
    if (!this.episodeOpen) return
    this.episodeOpen = false
    const b = this.belief
    this.addEpisode({ TRANSIENT: b.TRANSIENT, CUE: b.CUE, SKILL: b.SKILL, FATIGUE: b.FATIGUE })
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
    this.episodeOpen = false
    const seconds = Math.min(60, Math.max(0, priorPrompts - 1) * this.params.promptSeconds)
    for (let k = 0; k < seconds; k += 1) {
      this.step({ issuePresent: true, scoreLow: null, slowReps: null, corrected: false, prompts: 0, applied: 'CONTINUE_STANDARD', appliedSeconds: 0, dt: 1 }, activeSeconds)
    }
  }

  /**
   * 用户自己点了“没看懂”或“累了”：只在点了的那一刻计入（没点不算证据，大多数人不点）。
   * 没看懂：当前显示的指导不是这一类需要的（需要换说法却还是常规反馈 / 分解；需要分解却还是常规反馈 / 换说法），
   *        相对似然为 strength，其余为 1。累了：疲劳为 strength，其余为 1。
   */
  signal(kind: UserSignal, shown: InterventionStrategy, strength: number): void {
    const k = Math.max(1, strength)
    const factor: ByState = kind === 'tired'
      ? state(1, 1, 1, 1, k)
      : state(1, 1, shown === 'SWITCH_CUE' ? 1 : k, shown === 'SHOW_DECOMPOSITION' ? 1 : k, 1)
    this.belief = normalize(Object.fromEntries(USER_STATES.map((s) => [s, this.belief[s] * factor[s]])) as Belief)
    if (!this.episodeOpen && 1 - this.belief.FINE >= EPISODE_OPEN) this.episodeOpen = true
  }

  /** 休息（暂停）足够久后回来：疲劳多半已缓解 */
  rested(): void {
    const moved = this.belief.FATIGUE * 0.8
    this.belief = normalize({ ...this.belief, FATIGUE: this.belief.FATIGUE - moved, FINE: this.belief.FINE + moved })
  }

  step(obs: UserStateObservation, activeSeconds: number): void {
    const p = this.params
    const dt = Math.min(3, Math.max(0, obs.dt))
    const before = this.belief
    const effective = obs.appliedSeconds >= p.actionDelaySeconds ? obs.applied : 'CONTINUE_STANDARD'
    const rate = (h: number) => 1 - (1 - h) ** dt
    /** 归因用：至少按 1 秒计，dt = 0 时也能比较各类好转的速度 */
    const resolveRate = (h: number) => 1 - (1 - h) ** Math.max(dt, 1)
    if (dt > 0) {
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
    // 问题段：有问题的概率过半算开始；“没事”回到 EPISODE_CLOSE 算好转结束，
    // 按“结束前各类的可能 × 当前干预下各类好转的速度”判断是哪一类好转了
    if (!this.episodeOpen && 1 - this.belief.FINE >= EPISODE_OPEN) this.episodeOpen = true
    else if (this.episodeOpen && this.belief.FINE >= EPISODE_CLOSE) {
      this.episodeOpen = false
      this.addEpisode({
        TRANSIENT: before.TRANSIENT * resolveRate(p.resolve.TRANSIENT),
        CUE: before.CUE * resolveRate(p.resolve.CUE[effective]),
        SKILL: before.SKILL * resolveRate(p.resolve.SKILL[effective]),
        FATIGUE: before.FATIGUE * resolveRate(p.resolve.FATIGUE[effective]),
      })
    }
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
