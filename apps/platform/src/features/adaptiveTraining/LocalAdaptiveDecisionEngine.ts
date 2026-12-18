import { parseTrainingInput, STRATEGIES, type ErrorCode, type InterventionStrategy, type LocalDecisionExplanation, type LocalDecisionFeatures, type TrainingDecision, type TrainingDecisionInput, type UserStateEstimate } from './protocol.ts'
import { USER_STATE_PARAMS, UserStateFilter, type PersonalEvidence, type UserSignal, type UserStateParams } from './userStateModel.ts'
import { fuseStudent, studentProbabilities, type DecisionContext, type StudentFusionMode, type StudentWeights } from './teacherStudent.ts'
import { REST_FROM_SECONDS, personalFatigue, personalParams, profileEpisodes, type FatigueTiming, type PersonalProfile } from './personalProfile.ts'

export const LOCAL_POLICY = {
  windowMs: 30000, sampleMs: 1000, evaluationMs: 2000, warmupSamples: 4,
  holdMs: 8000, hysteresisMargin: 8,
  cooldownMs: { CONTINUE_STANDARD: 0, SWITCH_CUE: 12000, SHOW_DECOMPOSITION: 16000, SUGGEST_PAUSE: 30000 },
} as const
/** 决策引擎 v2 的选择规则：“需要帮助”的概率达到 interveneAbove 才干预（已在干预时降低 margin 再退出）；换另一种干预要高出 margin；低于 1 − interveneAbove 才算确定不需要，之间弃权；分数低于基线 scoreLowBy 算偏低 */
export const USER_STATE_POLICY = {
  interveneAbove: .8, margin: .3, scoreLowBy: 12, slowRepsRatio: 1.3, restedAfterMs: 10000,
}
export type UserStatePolicy = typeof USER_STATE_POLICY
export type LocalEngineVersion = 'v1' | 'v2' | 'v2-shadow'
/**
 * 产品训练页用哪一版：按 docs/adaptive-training/decision-v2-plan.json 的规则，
 * 仿真测试集 D2–D4 都通过才由 v2 选策略，否则 v1 选、v2 只估计（影子）。2026-12-17 测试集四项门槛均通过，
 * 改为 v2；回退只需改回 'v1' 或 'v2-shadow'。结果见 docs/adaptive-training/DECISION_ENGINE_V2.md。
 */
export const PRODUCT_LOCAL_ENGINE: LocalEngineVersion = 'v2'
/**
 * 是否加载蒸馏学生（老师 gemini-decision-2）。第一轮（distill-plan.json，full 融合）S3 未通过；
 * 第二轮（distill-r2-plan.json，学生只选干预种类）测试集门槛全部通过才打开，用 studentFusion.ts 的方式与权重；否则保持 v2。
 */
export const PRODUCT_USES_STUDENT: boolean = false
/**
 * 是否“因人而异”：训练结束时把本次的问题段记录存进本机画像，下次训练用它调整先验（见 personalProfile.ts、
 * docs/adaptive-training/personal-plan.json）。测试集 P1–P6 都通过才打开（2026-12-17 一次性测试全部通过，
 * 见 personal-test.json）。仍是模拟评测，未经真人验证。
 */
export const PRODUCT_PERSONALIZES: boolean = true
/**
 * 训练中一键反馈“没看懂 / 累了”：用户点了就立刻回应（没看懂 → 换说法或分解，由模型判断哪种；累了 → 由训练页直接暂停），
 * 同时作为用户状态模型的证据。用哪种处理方式见 feedbackSettings.ts（开发集选定）；测试集门槛 F1–F6 都通过才打开
 * （docs/adaptive-training/feedback-plan.json）。2026-12-18 一次性测试 F1–F6 全部通过（feedback-test.json），打开。
 * 不点时与不加反馈完全相同。仍是模拟评测，未经真人验证。
 */
export const PRODUCT_USER_FEEDBACK: boolean = true
/** escalate = 固定顺序（常规 → 换说法 → 分解），不进模型；model = 作为证据进模型，由概率选换说法还是分解 */
export type FeedbackHandling = 'escalate' | 'model'
/**
 * 疲劳时间因人而异：按这台设备上点“累了”时已练的秒数，调整疲劳先验的时间（并可放宽“练满 180 秒才建议休息”，最低 60 秒）。
 * 方式见 fatigueTimingSettings.ts（开发集选定）；测试集门槛 T1–T6 都通过才打开（docs/adaptive-training/timing-plan.json）。
 * 没点过“累了”时与不加这一项完全相同。2026-12-18 一次性测试 T1 未通过（−0.10 [−0.28, 0.05]，要求 ≤ −1.0），保持关闭，
 * 训练页也不保存点击时间。见 docs/adaptive-training/FATIGUE_TIMING.md。
 */
export const PRODUCT_PERSONAL_FATIGUE: boolean = false
/** 点一下的回应在这段时间内有效（等到这一秒有已确认的问题、不在安全回退中） */
export const SIGNAL_TTL_MS = 3000
export interface LocalEngineOptions {
  /** v1 = 规则选策略；v2 = 用户状态模型选策略；v2-shadow = v1 选、v2 只估计 */
  engine?: LocalEngineVersion
  userStateParams?: Readonly<UserStateParams>
  policy?: Partial<UserStatePolicy>
  /**
   * 因人而异：这台设备上的个人问题画像与先验强度（见 personalProfile.ts）。只在 v2 / v2-shadow 下生效；
   * profile 为空时与 v2 完全相同。同时给了 userStateParams 时，以其为全体先验再个人化。
   */
  personal?: { profile: PersonalProfile | null; strength: number; timing?: FatigueTiming }
  /** 一键反馈的处理方式与证据强度（相对似然）；只在 v2 下生效。不给 = 忽略用户反馈 */
  feedback?: { handling: FeedbackHandling; strength: number }
  /** 蒸馏出的学生模型、融合权重（0 = 不用）与参与方式（默认 full）；只在 v2 / v2-shadow 下生效 */
  student?: { model: StudentWeights; weight: number; mode?: StudentFusionMode }
}
const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))
const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
const resting = (phase: TrainingDecisionInput['phase']) => ['START', 'CENTER', 'STANDING', 'READY', 'COMPLETE'].includes(phase)
// Score trends compare the same phase, rather than an idle score with a movement peak.
const phaseKey = (input: TrainingDecisionInput) => input.phase

interface Sample { at: number; phase: string; score: number | null; issue?: ErrorCode; valid: boolean }
interface Intervention { strategy: InterventionStrategy; activeAt: number; quality: number | null; phase: string; failed: boolean }

export function localSafetyReason(input: TrainingDecisionInput): string | undefined {
  if (input.trainingState !== 'ACTIVE' || input.completion >= 1) return '当前未在有效训练中，保留原有反馈。'
  // Reuses the training page's existing reliability boundary; no new pose or anatomical thresholds.
  if (!input.poseValid || (input.poseReliability !== undefined && input.poseReliability < .65)
    || input.errors.some(e => e.code === 'POSE_LOW_CONFIDENCE' || e.code === 'BODY_OUT_OF_FRAME')) return '姿态识别不可靠，暂不据此判断动作错误。'
  if (input.score === null && input.exerciseId !== 'shoulder_rotation') return '动作评分数据不足，保留原有反馈。'
  if (input.errors.some(e => e.severity >= .8 || e.code === 'KNEE_VALGUS')) return '当前纠错优先级较高，沿用原有安全反馈。'
  return undefined
}

/** restFromSeconds：建议休息至少要练满的秒数，默认 180；只有疲劳时间因人而异时才会更早（最低 60） */
export function guardLocalStrategy(input: TrainingDecisionInput, strategy: InterventionStrategy, restFromSeconds = REST_FROM_SECONDS): InterventionStrategy {
  if (localSafetyReason(input) || input.errors.length === 0 || input.feedbackResponse === 'corrected') return 'CONTINUE_STANDARD'
  if (strategy === 'SUGGEST_PAUSE' && (!resting(input.phase) || input.consecutiveErrors < 6
    || (input.history.activeSeconds ?? input.elapsedSeconds) < Math.min(REST_FROM_SECONDS, restFromSeconds))) return 'CONTINUE_STANDARD'
  return strategy
}

/** In-memory, deterministic policy. Scores are engineering utilities, not probabilities or learned confidences. */
export class LocalAdaptiveDecisionEngine {
  private samples: Sample[] = []
  private exerciseId?: string
  private issue?: ErrorCode
  private memoryIssue?: ErrorCode
  private lastSampleAt = -Infinity
  private lastEvaluationAt = -Infinity
  private lastNow = -Infinity
  private activeMs = 0
  private previousActive = false
  private selected: InterventionStrategy = 'CONTINUE_STANDARD'
  private selectedAt = 0
  private activations = new Map<InterventionStrategy, number>()
  private failures = new Map<InterventionStrategy, number>()
  private intervention?: Intervention
  private lastDecision?: TrainingDecision
  private readonly version: LocalEngineVersion
  private readonly filter?: UserStateFilter
  private readonly policy: UserStatePolicy
  private filterActiveMs = 0
  private scoreBaseline?: number
  private repTimes: number[] = []
  private repBaselineMs?: number
  private lastReps = 0
  private pausedSince?: number
  private estimate?: UserStateEstimate
  private context?: DecisionContext
  private readonly student?: { model: StudentWeights; weight: number; mode?: StudentFusionMode }
  private readonly personalEpisodes: number
  private readonly restFrom: number = REST_FROM_SECONDS
  private readonly personalFatigueAfter?: number
  private readonly personalTiredTaps: number = 0
  private tiredTimes: number[] = []
  private lastActiveSeconds = 0
  private readonly feedback?: { handling: FeedbackHandling; strength: number }
  private pendingSignal?: { kind: UserSignal; at: number }
  /** 按用户反馈选的指导，至少保持到这个有效训练时刻（毫秒） */
  private userUntil = -Infinity

  constructor(options: LocalEngineOptions = {}) {
    this.version = options.engine ?? 'v1'
    this.policy = { ...USER_STATE_POLICY, ...options.policy }
    const population = options.userStateParams ?? USER_STATE_PARAMS
    let params: UserStateParams = options.personal ? personalParams(options.personal.profile, options.personal.strength, population) : population
    if (options.personal?.timing && this.version !== 'v1') {
      const timing = personalFatigue(options.personal.profile, options.personal.timing, population)
      if (timing.taps > 0) {
        params = { ...params, fatigueAfterSeconds: timing.fatigueAfterSeconds }
        this.restFrom = timing.restFromSeconds
        this.personalFatigueAfter = timing.fatigueAfterSeconds
        this.personalTiredTaps = timing.taps
      }
    }
    if (this.version !== 'v1') this.filter = new UserStateFilter(params)
    this.personalEpisodes = options.personal ? profileEpisodes(options.personal.profile) : 0
    if (options.student && options.student.weight > 0) this.student = options.student
    if (options.feedback && this.version === 'v2') this.feedback = options.feedback
  }

  reset(): void {
    this.samples = []; this.exerciseId = undefined; this.issue = undefined; this.memoryIssue = undefined
    this.lastSampleAt = -Infinity; this.lastEvaluationAt = -Infinity; this.lastNow = -Infinity
    this.activeMs = 0; this.previousActive = false; this.selected = 'CONTINUE_STANDARD'; this.selectedAt = 0
    this.activations.clear(); this.failures.clear(); this.intervention = undefined; this.lastDecision = undefined
    this.filter?.reset(); this.filterActiveMs = 0; this.scoreBaseline = undefined; this.repTimes = []; this.repBaselineMs = undefined; this.lastReps = 0
    this.pausedSince = undefined; this.estimate = undefined; this.context = undefined
    this.pendingSignal = undefined; this.userUntil = -Infinity
  }

  /**
   * 用户点了“没看懂”或“累了”。没开反馈（feedback 未给或不是 v2）时什么也不做。
   * model 方式下立刻作为证据更新用户状态；“没看懂”在下一次 decide()（SIGNAL_TTL_MS 内）换指导。
   * “累了”不在这里换策略：训练页直接暂停。
   */
  signal(kind: UserSignal, now = performance.now()): void {
    if (!this.feedback) return
    if (kind === 'tired') this.tiredTimes.push(this.lastActiveSeconds)
    if (this.feedback.handling === 'model' && this.filter && this.memoryIssue !== undefined) {
      this.filter.signal(kind, this.selected, this.feedback.strength)
      this.refreshEstimate()
    }
    this.pendingSignal = kind === 'confused' ? { kind, at: now } : undefined
  }

  decide(summary: TrainingDecisionInput, now = performance.now()): TrainingDecision {
    const started = performance.now()
    let input: TrainingDecisionInput
    try {
      input = parseTrainingInput(summary)
      if (!Number.isFinite(now) || now < this.lastNow) throw new Error('Invalid clock')
    } catch {
      this.reset()
      return this.result(this.emptyFeatures(), ['状态数据不完整或时间无效，保留原有反馈。'], 'safety', true, started)
    }
    if (this.exerciseId !== input.exerciseId) { this.reset(); this.exerciseId = input.exerciseId }
    this.lastActiveSeconds = input.history.activeSeconds ?? input.elapsedSeconds
    const safeReason = localSafetyReason(input)
    const valid = !safeReason
    if (valid && this.previousActive && Number.isFinite(this.lastNow)) this.activeMs += clamp(now - this.lastNow, 0, 2000)
    this.previousActive = valid
    this.lastNow = now
    let sampled = false
    if (now - this.lastSampleAt >= LOCAL_POLICY.sampleMs) {
      sampled = true
      this.lastSampleAt = now
      this.samples.push({ at: now, phase: phaseKey(input), score: valid ? input.score : null, issue: valid ? input.errors[0]?.code : undefined, valid })
      this.samples = this.samples.filter(s => now - s.at <= LOCAL_POLICY.windowMs).slice(-31)
    }
    const issue = valid ? input.errors[0]?.code : undefined
    if (issue !== this.issue) {
      this.issue = issue
    }
    if (issue && issue !== this.memoryIssue) {
      const coldStart = this.memoryIssue === undefined
      this.memoryIssue = issue; this.intervention = undefined; this.failures.clear(); this.activations.clear()
      this.selected = 'CONTINUE_STANDARD'; this.lastDecision = undefined
      this.filter?.startIssue(coldStart ? input.consecutiveErrors : 0, input.history.activeSeconds ?? input.elapsedSeconds)
      this.filterActiveMs = this.activeMs
    }
    const features = this.features(input, now)
    if (this.filter) this.observeUserState(input, features, valid, sampled, now)
    if (safeReason) {
      this.selected = 'CONTINUE_STANDARD'; this.intervention = undefined
      return this.result(features, [safeReason], 'safety', true, started)
    }
    if (!issue || input.feedbackResponse === 'corrected' || features.trend === 'improving') {
      // Leaving a judged phase is not proof of correction. Retain intervention memory across brief return phases.
      if (input.feedbackResponse === 'corrected' || features.trend === 'improving' || features.stableSeconds >= 8) {
        this.selected = 'CONTINUE_STANDARD'; this.failures.clear(); this.intervention = undefined
      }
      return this.result(features, [input.feedbackResponse === 'corrected' || features.trend === 'improving'
        ? '近期动作已经改善，减少重复干预。' : '暂无持续的已确认问题，继续常规训练。'], 'score', false, started,
        undefined, undefined, 'CONTINUE_STANDARD')
    }
    const pending = this.pendingSignal
    if (pending && now - pending.at > SIGNAL_TTL_MS) this.pendingSignal = undefined
    else if (pending?.kind === 'confused') {
      const choice = this.confusedChoice()
      if (guardLocalStrategy(input, choice, this.restFrom) === choice) {
        this.pendingSignal = undefined
        const before = this.selected
        if (choice !== this.selected) {
          this.selected = choice
          this.activations.set(choice, this.activeMs)
          this.intervention = { strategy: choice, activeAt: this.activeMs, quality: features.qualityScore, phase: phaseKey(input), failed: false }
        }
        this.selectedAt = this.activeMs
        this.userUntil = this.activeMs + LOCAL_POLICY.holdMs
        this.lastEvaluationAt = now
        const scores = this.score(features)
        const eligible = [...new Set([...this.eligible(input, features, true), choice])]
        const said = choice === 'SWITCH_CUE' ? '你点了“没看懂”，换一种说法。'
          : before === 'SHOW_DECOMPOSITION' ? '你点了“没看懂”：按下面的步骤慢一点做，一次只关注一处。'
          : '你点了“没看懂”，改成分解步骤，一次只练一处。'
        return this.result(features, [said, ...this.reasons(features, 'user')], 'user', false, started, scores, eligible)
      }
    }
    const userHold = this.activeMs < this.userUntil && this.selected !== 'CONTINUE_STANDARD' && guardLocalStrategy(input, this.selected, this.restFrom) === this.selected
    if (features.reliableSamples < LOCAL_POLICY.warmupSamples && !userHold) {
      this.selected = 'CONTINUE_STANDARD'
      return this.result(features, ['正在收集近期可靠状态，避免对偶发错误过早干预。'], 'collecting', false, started)
    }
    if (now - this.lastEvaluationAt < LOCAL_POLICY.evaluationMs && this.lastDecision) {
      const guarded = guardLocalStrategy(input, this.lastDecision.strategy, this.restFrom)
      if (guarded !== this.lastDecision.strategy) return this.result(features, ['当前阶段不执行该干预，保留原有反馈。'], 'safety', true,
        started, this.lastDecision.local!.strategyScores, ['CONTINUE_STANDARD'], guarded)
      return { ...this.lastDecision, latencyMs: performance.now() - started,
        local: { ...this.lastDecision.local!, features, selection: 'sampling' } }
    }
    this.lastEvaluationAt = now
    if (this.intervention && !this.intervention.failed && this.activeMs - this.intervention.activeAt >= LOCAL_POLICY.holdMs
      && features.interventionEffect === 'ineffective') {
      this.intervention.failed = true
      this.failures.set(this.intervention.strategy, (this.failures.get(this.intervention.strategy) ?? 0) + 1)
    }
    features.ineffectiveInterventions = [...this.failures.values()].reduce((sum, n) => sum + n, 0)
    const scores = this.score(features)
    const selecting = this.version === 'v2' && this.estimate !== undefined
    const eligible = this.eligible(input, features, selecting)
    let candidate: InterventionStrategy
    let selection: LocalDecisionExplanation['selection'] = 'score'
    if (selecting && userHold) {
      // 用户刚点了“没看懂”：按用户的反馈保持一段时间（安全守卫仍然有效）
      candidate = this.selected; selection = 'user'
    } else if (selecting) {
      // v2：先看“需要帮助”的概率（1 − 常规反馈），够高才干预，再在允许的干预里取概率最高的
      const p = this.estimate!.probabilities
      const needHelp = 1 - p.CONTINUE_STANDARD
      const intervening = this.selected !== 'CONTINUE_STANDARD' && eligible.includes(this.selected)
      const threshold = intervening ? this.policy.interveneAbove - this.policy.margin : this.policy.interveneAbove
      const best = eligible.filter(s => s !== 'CONTINUE_STANDARD').reduce<InterventionStrategy | undefined>((b, s) => b === undefined || p[s] > p[b] ? s : b, undefined)
      candidate = best && needHelp >= threshold ? best : 'CONTINUE_STANDARD'
      if (needHelp < threshold && needHelp >= 1 - this.policy.interveneAbove) {
        // 既不能确定需要干预，也不能确定不需要：弃权，保持常规反馈
        selection = 'abstain'
        this.estimate = { ...this.estimate!, abstained: true }
      }
      if (candidate !== this.selected && eligible.includes(this.selected) && this.selected !== 'CONTINUE_STANDARD') {
        if (this.activeMs - this.selectedAt < LOCAL_POLICY.holdMs) { candidate = this.selected; selection = 'cooldown' }
        else if (candidate !== 'CONTINUE_STANDARD' && p[candidate] < p[this.selected] + this.policy.margin) { candidate = this.selected; selection = 'hysteresis' }
      }
    } else {
      candidate = eligible.reduce((best, strategy) => scores[strategy] > scores[best] ? strategy : best, 'CONTINUE_STANDARD' as InterventionStrategy)
      if (candidate !== this.selected && eligible.includes(this.selected)) {
        if (this.selected !== 'CONTINUE_STANDARD' && this.activeMs - this.selectedAt < LOCAL_POLICY.holdMs) { candidate = this.selected; selection = 'cooldown' }
        else if (scores[candidate] < scores[this.selected] + LOCAL_POLICY.hysteresisMargin) { candidate = this.selected; selection = 'hysteresis' }
      }
    }
    if (candidate !== this.selected) {
      this.selected = candidate; this.selectedAt = this.activeMs
      this.activations.set(candidate, this.activeMs)
      this.intervention = candidate === 'CONTINUE_STANDARD' ? undefined : { strategy: candidate, activeAt: this.activeMs, quality: features.qualityScore, phase: phaseKey(input), failed: false }
    }
    const reasons = this.reasons(features, selection)
    return this.result(features, reasons, selection, false, started, scores, eligible)
  }

  /** 每个新的 1 Hz 有效样本推进一次用户状态模型 */
  private observeUserState(input: TrainingDecisionInput, f: LocalDecisionFeatures, valid: boolean, sampled: boolean, now: number): void {
    const filter = this.filter!
    if (!valid) {
      if (input.trainingState === 'PAUSED') this.pausedSince ??= now
      return
    }
    if (this.pausedSince !== undefined) {
      if (now - this.pausedSince >= this.policy.restedAfterMs) filter.rested()
      this.pausedSince = undefined
    }
    if (input.history.completedReps > this.lastReps) {
      this.repTimes = this.repTimes.length < 5 ? [...this.repTimes, this.activeMs] : [...this.repTimes.slice(0, 5), ...this.repTimes.slice(5).slice(-6), this.activeMs]
      this.lastReps = input.history.completedReps
    }
    if (!sampled) return
    const code = input.errors[0]?.code
    if (!code && input.score !== null) this.scoreBaseline = this.scoreBaseline === undefined ? input.score : this.scoreBaseline + .1 * (input.score - this.scoreBaseline)
    if (this.memoryIssue !== undefined) {
      filter.step({
        issuePresent: code !== undefined && code === this.memoryIssue,
        scoreLow: input.score === null || this.scoreBaseline === undefined ? null : input.score < this.scoreBaseline - this.policy.scoreLowBy,
        slowReps: this.slowReps(),
        corrected: input.feedbackResponse === 'corrected',
        prompts: input.consecutiveErrors,
        applied: this.selected,
        appliedSeconds: (this.activeMs - this.selectedAt) / 1000,
        dt: (this.activeMs - this.filterActiveMs) / 1000,
      }, input.history.activeSeconds ?? input.elapsedSeconds)
    }
    this.filterActiveMs = this.activeMs
    this.context = this.memoryIssue === undefined ? undefined : this.buildContext(input, f, code)
    this.refreshEstimate()
  }
  private refreshEstimate(): void {
    const filter = this.filter!
    let probabilities = filter.strategyProbabilities()
    if (this.student && this.context) probabilities = fuseStudent(probabilities, studentProbabilities(this.student.model, this.context), this.student.weight, this.student.mode)
    const confidence = Math.max(...STRATEGIES.map(s => probabilities[s]))
    this.estimate = { engine: 'user-state-v2', mode: this.version === 'v2' ? 'select' : 'shadow', probabilities, confidence, abstained: false, userState: { ...filter.state },
      ...(this.personalEpisodes > 0 || this.personalTiredTaps > 0 ? { personal: { episodes: this.personalEpisodes, onsetPrior: { ...filter.params.onsetPrior },
        ...(this.personalFatigueAfter !== undefined ? { fatigueAfter: this.personalFatigueAfter, tiredTaps: this.personalTiredTaps } : {}) } } : {}) }
  }
  /**
   * “没看懂”之后换成哪种指导：刚换过说法还没看懂 → 分解；escalate 固定按“常规 → 换说法 → 分解”；
   * model 在换说法与分解之间取概率高的（已含这次点击的证据）。不会因为“没看懂”建议休息。
   */
  private confusedChoice(): InterventionStrategy {
    const shown = this.selected
    if (shown === 'SWITCH_CUE') return 'SHOW_DECOMPOSITION'
    if (this.feedback!.handling === 'escalate') return shown === 'SHOW_DECOMPOSITION' ? 'SHOW_DECOMPOSITION' : 'SWITCH_CUE'
    const p = this.estimate?.probabilities
    if (!p) return shown === 'SHOW_DECOMPOSITION' ? 'SHOW_DECOMPOSITION' : 'SWITCH_CUE'
    return p.SWITCH_CUE > p.SHOW_DECOMPOSITION ? 'SWITCH_CUE' : 'SHOW_DECOMPOSITION'
  }
  /**
   * 因人而异：取走本次训练累计的问题段软计数（取后清零），由调用方合并进个人画像。
   * includeOpen = 训练结束时，还没结束的那段也按当前判断计入。v1 没有用户状态模型，返回 null。
   */
  takePersonalEvidence(includeOpen = false): PersonalEvidence | null {
    if (!this.filter) return null
    const evidence = this.filter.takeEvidence(includeOpen)
    const tired = this.tiredTimes
    this.tiredTimes = []
    return tired.length ? { ...evidence, tired } : evidence
  }
  /** 最近一次采样时的决策情境（给蒸馏用；没有跟踪中的问题时为 undefined） */
  decisionContext(): DecisionContext | undefined {
    return this.context
  }
  private buildContext(input: TrainingDecisionInput, f: LocalDecisionFeatures, code: ErrorCode | undefined): DecisionContext {
    const since = (s: InterventionStrategy) => {
      const at = this.activations.get(s)
      return at === undefined ? null : (this.activeMs - at) / 1000
    }
    return {
      activeSeconds: input.history.activeSeconds ?? input.elapsedSeconds,
      issuePresent: code !== undefined && code === this.memoryIssue,
      errorFrequency: f.errorFrequency,
      errorSeconds: f.errorDurationSeconds,
      prompts: input.consecutiveErrors,
      corrected: input.feedbackResponse === 'corrected',
      scoreDrop: input.score === null || this.scoreBaseline === undefined ? null : this.scoreBaseline - input.score,
      tempoRatio: this.tempoRatio(),
      shown: this.selected,
      shownSeconds: this.selected === 'CONTINUE_STANDARD' ? 0 : (this.activeMs - this.selectedAt) / 1000,
      tried: { SWITCH_CUE: since('SWITCH_CUE'), SHOW_DECOMPOSITION: since('SHOW_DECOMPOSITION'), SUGGEST_PAUSE: since('SUGGEST_PAUSE') },
      restAllowed: guardLocalStrategy(input, 'SUGGEST_PAUSE', this.restFrom) === 'SUGGEST_PAUSE',
    }
  }
  /** 动作节奏：最近 3 次动作间隔的平均（或正在进行的这一次，取更久的）比本练习开头 4 次间隔的中位数慢 slowRepsRatio 倍以上 */
  private slowReps(): boolean | null {
    const ratio = this.tempoRatio()
    return ratio === null ? null : ratio >= this.policy.slowRepsRatio
  }
  private tempoRatio(): number | null {
    const times = this.repTimes
    if (this.repBaselineMs === undefined && times.length >= 5) {
      const early = times.slice(1, 5).map((t, i) => t - times[i]).sort((a, b) => a - b)
      this.repBaselineMs = (early[1] + early[2]) / 2
    }
    if (this.repBaselineMs === undefined || !(this.repBaselineMs > 0) || times.length < 4) return null
    const gaps = times.slice(-4).slice(1).map((t, i) => t - times.slice(-4)[i])
    const current = Math.max(mean(gaps)!, this.activeMs - times.at(-1)!)
    return current / this.repBaselineMs
  }
  private emptyFeatures(): LocalDecisionFeatures {
    return { windowSeconds: 30, reliableSamples: 0, poseReliability: 0, qualityScore: null, errorFrequency: 0,
      errorDurationSeconds: 0, repeatedPrompts: 0, scoreTrend: null, trend: 'insufficient', previousStrategy: this.selected,
      interventionEffect: 'none', ineffectiveInterventions: 0, stableSeconds: 0, activeSeconds: 0 }
  }
  private features(input: TrainingDecisionInput, now: number): LocalDecisionFeatures {
    const valid = this.samples.filter(s => s.valid)
    const aligned = valid.filter(s => s.phase === phaseKey(input) && s.score !== null).map(s => s.score!)
    const midpoint = Math.floor(aligned.length / 2)
    const scoreTrend = aligned.length >= 4 ? (mean(aligned.slice(midpoint))! - mean(aligned.slice(0, midpoint))!) : null
    const qualityScore = mean(aligned.slice(-4)) ?? input.score ?? input.history.averageScore
    const trend = scoreTrend === null ? 'insufficient' : scoreTrend >= 8 ? 'improving' : scoreTrend <= -8 ? 'worsening' : 'steady'
    const recent = valid.filter(s => now - s.at <= 15000)
    const errorFrequency = recent.length ? recent.filter(s => s.issue === this.issue && this.issue !== undefined).length / recent.length : 0
    let effect: LocalDecisionFeatures['interventionEffect'] = this.intervention ? 'observing' : 'none'
    if (this.intervention) {
      const improved = this.intervention.phase === phaseKey(input)
        && (trend === 'improving' || (qualityScore !== null && this.intervention.quality !== null && qualityScore - this.intervention.quality >= 8))
      if (improved || input.feedbackResponse === 'corrected') effect = 'effective'
      else if (this.activeMs - this.intervention.activeAt >= LOCAL_POLICY.holdMs && errorFrequency >= .4) effect = 'ineffective'
    }
    return { windowSeconds: 30, reliableSamples: valid.length, poseReliability: input.poseReliability ?? (input.poseValid ? 1 : 0),
      // 1 Hz observation estimate accumulated within the window, including repeated issues across movement cycles.
      qualityScore, errorFrequency, errorDurationSeconds: this.issue === undefined ? 0 : Math.min(30, valid.filter(s => s.issue === this.issue).length),
      repeatedPrompts: input.consecutiveErrors, scoreTrend, trend, previousStrategy: this.selected, interventionEffect: effect,
      ineffectiveInterventions: [...this.failures.values()].reduce((sum, n) => sum + n, 0),
      stableSeconds: input.history.stableSeconds, activeSeconds: input.history.activeSeconds ?? input.elapsedSeconds }
  }
  private score(f: LocalDecisionFeatures): Record<InterventionStrategy, number> {
    const deficit = f.qualityScore === null ? .3 : clamp((85 - f.qualityScore) / 45)
    const frequency = f.errorFrequency, repetition = clamp(f.repeatedPrompts / 6), duration = clamp(f.errorDurationSeconds / 12)
    const worsening = f.trend === 'worsening' ? 1 : 0, improving = f.trend === 'improving' ? 1 : 0
    const failedCue = Math.min(1, this.failures.get('SWITCH_CUE') ?? 0)
    const failedSteps = Math.min(1, this.failures.get('SHOW_DECOMPOSITION') ?? 0)
    const raw = {
      CONTINUE_STANDARD: 65 - 22 * deficit - 16 * frequency - 10 * repetition - 12 * duration + 30 * improving + (f.stableSeconds >= 8 ? 20 : 0),
      SWITCH_CUE: 5 + 25 * deficit + 25 * frequency + 15 * repetition + 15 * duration + 10 * worsening - 35 * improving - 20 * failedCue,
      SHOW_DECOMPOSITION: 20 * deficit + 20 * frequency + 20 * repetition + 20 * duration + 35 * failedCue - 30 * failedSteps - 40 * improving,
      SUGGEST_PAUSE: 20 * deficit + 15 * frequency + 15 * repetition + 15 * duration + 10 * worsening
        + 20 * Math.min(2, f.ineffectiveInterventions) + (f.activeSeconds >= 180 ? 25 : 0) - 40 * improving,
    }
    return Object.fromEntries(STRATEGIES.map(s => [s, Math.round(clamp(raw[s], 0, 100) * 10) / 10])) as Record<InterventionStrategy, number>
  }
  /** relaxed（v2）：保留守卫、冷却与最低证据量，去掉“先换提示、再分解、再休息”的固定顺序，由概率决定 */
  private eligible(input: TrainingDecisionInput, f: LocalDecisionFeatures, relaxed = false): InterventionStrategy[] {
    return STRATEGIES.filter(s => {
      if (s === 'CONTINUE_STANDARD') return true
      if (guardLocalStrategy(input, s, this.restFrom) !== s) return false
      if (s !== this.selected && this.activeMs - (this.activations.get(s) ?? -Infinity) < LOCAL_POLICY.cooldownMs[s]) return false
      if (f.errorFrequency < .4 || f.errorDurationSeconds < 3) return false
      if (s === 'SWITCH_CUE' || relaxed) return true
      if (s === 'SHOW_DECOMPOSITION') return f.errorDurationSeconds >= 8 && (Boolean(this.failures.get('SWITCH_CUE')) || f.repeatedPrompts >= 3)
      return f.errorDurationSeconds >= 12 && Boolean(this.failures.get('SHOW_DECOMPOSITION')) && f.activeSeconds >= 180
    })
  }
  private reasons(f: LocalDecisionFeatures, selection: LocalDecisionExplanation['selection']): string[] {
    const reasons = [`近期同类问题占 ${Math.round(f.errorFrequency * 100)}%，窗口内约观察到 ${Math.round(f.errorDurationSeconds)} 秒。`]
    if (f.qualityScore !== null) reasons.push(`近期同阶段质量分约 ${Math.round(f.qualityScore)} 分。`)
    if (f.ineffectiveInterventions > 0) reasons.push('此前提示尚未产生明确改善，调整指导方式。')
    if (selection === 'cooldown') reasons.push('保持当前指导一段时间，给调整留下时间。')
    if (selection === 'hysteresis') reasons.push('候选策略差距较小，保持当前指导。')
    if (selection === 'user') reasons.push('按你的反馈保持这个指导一会儿。')
    const model = this.version === 'v2' ? this.estimate : undefined
    if (model) {
      const needHelp = Math.round((1 - model.probabilities.CONTINUE_STANDARD) * 100)
      if (selection === 'abstain') reasons.push(`还不能确定是否需要额外指导（需要帮助的估计约 ${needHelp}%），先保持常规反馈。`)
      else if (this.selected !== 'CONTINUE_STANDARD') reasons.push(`需要帮助的估计约 ${needHelp}%，其中这种指导最可能有用（约 ${Math.round(model.probabilities[this.selected] * 100)}%）。`)
    }
    if (this.selected === 'SUGGEST_PAUSE') reasons.push(model ? '问题持续、其他指导未见改善，当前已回到可暂停位置。' : '连续干预仍未改善，当前已回到可暂停位置。')
    return reasons
  }
  private result(features: LocalDecisionFeatures, reasons: string[], selection: LocalDecisionExplanation['selection'], safetyFallback: boolean,
    started: number, scores = this.score(features), eligible: InterventionStrategy[] = ['CONTINUE_STANDARD'], strategy = this.selected): TrainingDecision {
    const decision: TrainingDecision = { strategy, baseline: 'CONTINUE_STANDARD', source: 'local', reason: 'local',
      latencyMs: Math.max(0, performance.now() - started), safetyFallback,
      local: { strategyScores: scores, eligibleStrategies: eligible, features, reasons, selection, ...(this.estimate ? { model: this.estimate } : {}),
        ...(this.restFrom !== REST_FROM_SECONDS ? { restFromSeconds: this.restFrom } : {}) } }
    this.lastDecision = decision
    return decision
  }
}
