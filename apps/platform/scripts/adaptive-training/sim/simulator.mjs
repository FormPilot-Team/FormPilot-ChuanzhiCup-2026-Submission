// 决策引擎闭环仿真（SIMULATION，不是真人数据）。
// 模拟用户有一个看不见的“需要”：没事 / 偶发 / 提示没听懂 / 动作不会 / 累了。
// 产品里的纠错提示、恢复事件按同样方式经过 TrainingDecisionObserver 交给引擎；
// 模拟用户对引擎显示的干预作出反应。同一个 seed 下两种引擎共用同一串随机数（逐秒哈希），便于配对比较。
import { LocalAdaptiveDecisionEngine } from '../../../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine.ts'
import { TrainingDecisionObserver } from '../../../src/features/adaptiveTraining/TrainingDecisionObserver.ts'
import { mergeEvidence } from '../../../src/features/adaptiveTraining/personalProfile.ts'
import { USER_STATE_PARAMS } from '../../../src/features/adaptiveTraining/userStateModel.ts'

export const NEEDS = ['FINE', 'TRANSIENT', 'CUE', 'SKILL', 'FATIGUE']
export const RIGHT_ACTION = { FINE: 'CONTINUE_STANDARD', TRANSIENT: 'CONTINUE_STANDARD', CUE: 'SWITCH_CUE', SKILL: 'SHOW_DECOMPOSITION', FATIGUE: 'SUGGEST_PAUSE' }

const EXERCISES = {
  squat: { phases: ['STANDING', 'DESCENDING', 'BOTTOM', 'ASCENDING'], errors: ['DEPTH_INSUFFICIENT', 'TORSO_LEAN', 'LEFT_RIGHT_ASYMMETRY'] },
  overhead_raise: { phases: ['START', 'RAISING', 'TOP', 'LOWERING'], errors: ['ARM_TOO_LOW', 'ELBOW_TOO_BENT_L', 'ASYMMETRY'] },
  lateral_raise: { phases: ['START', 'RAISING', 'TOP', 'LOWERING'], errors: ['ARMS_TOO_LOW', 'ELBOW_TOO_BENT_R', 'ARMS_UNSYNCED'] },
  shoulder_rotation: { phases: ['READY', 'ROTATING', 'ROTATING'], errors: ['MOTION_TOO_SMALL', 'TOO_FAST', 'ARMS_UNSYNCED'] },
  step_jack: { phases: ['CENTER', 'LEFT_OPENING', 'LEFT_OPEN', 'RETURNING_FROM_LEFT', 'CENTER', 'RIGHT_OPENING', 'RIGHT_OPEN', 'RETURNING_FROM_RIGHT'], errors: ['STEP_TOO_SMALL', 'ARM_LEG_UNSYNCED', 'ARM_TOO_LOW'] },
  knee_raise: { phases: ['STANDING', 'LEFT_RAISING', 'LEFT_TOP', 'LEFT_RETURNING', 'STANDING', 'RIGHT_RAISING', 'RIGHT_TOP', 'RIGHT_RETURNING'], errors: ['KNEE_TOO_LOW_L', 'KNEE_TOO_LOW_R', 'TORSO_LEAN'] },
}
const EXERCISE_IDS = Object.keys(EXERCISES)

export const NOMINAL = {
  name: 'nominal',
  seconds: 300,
  mix: { TRANSIENT: 0.45, CUE: 0.25, SKILL: 0.2, FATIGUE: 0.1 },
  fatigueAfter: 150,
  fineMean: 30, fineMin: 8,
  transientHazard: 0.15,
  effect: {
    CUE: { CONTINUE_STANDARD: 0.01, SWITCH_CUE: 0.2, SHOW_DECOMPOSITION: 0.1, SUGGEST_PAUSE: 0.01 },
    SKILL: { CONTINUE_STANDARD: 0.004, SWITCH_CUE: 0.02, SHOW_DECOMPOSITION: 0.12, SUGGEST_PAUSE: 0.004 },
  },
  effectScale: 1,
  delay: 2,
  observeIssue: 0.85, observeFatigue: 0.8,
  spurious: 0.06,
  scoreNoise: 3,
  invalidPose: 0.03,
  pauseAccept: 0.5, pauseSeconds: 20, restEnough: 15,
}
export const VARIANTS = {
  nominal: NOMINAL,
  noisy: { ...NOMINAL, name: 'noisy', spurious: NOMINAL.spurious * 3, scoreNoise: NOMINAL.scoreNoise * 2 },
  slow: { ...NOMINAL, name: 'slow', transientHazard: NOMINAL.transientHazard / 2, effectScale: 0.6 },
  mix: { ...NOMINAL, name: 'mix', mix: { TRANSIENT: 0.3, CUE: 0.25, SKILL: 0.35, FATIGUE: 0.1 } },
}

/**
 * 一键反馈（SIMULATION）：一部分人（share）会在训练中点“没看懂 / 累了”，其余的人从不点。下面是“会点的人”每秒点一下的概率，
 * 都是我们设定的，不是测出来的：
 *   没看懂：需要换说法或需要分解、问题已持续 after 秒、当前看到的指导不对路 → confused；指导对路但还没好 → confusedRight；
 *          偶发 / 疲劳 → confusedOther；没事 → confusedFine
 *   累了：  疲劳已持续 tiredAfter 秒 → tired；其他时候 → tiredFalse
 * 点过一次后 refractory 秒内不再点。
 */
export const PRESS_NOMINAL = {
  name: 'press-nominal', share: 0.5, after: 4,
  confused: 0.06, confusedRight: 0.01, confusedOther: 0.004, confusedFine: 0.0005,
  tired: 0.04, tiredAfter: 8, tiredFalse: 0.0003, refractory: 10,
}
export const PRESS_VARIANTS = {
  nominal: PRESS_NOMINAL,
  none: { ...PRESS_NOMINAL, name: 'press-none', share: 0 },
  everyone: { ...PRESS_NOMINAL, name: 'press-everyone', share: 1 },
  noisy: { ...PRESS_NOMINAL, name: 'press-noisy', confusedRight: 0.03, confusedOther: 0.02, confusedFine: 0.0025, tiredFalse: 0.0015 },
  late: { ...PRESS_NOMINAL, name: 'press-late', after: 8, confused: 0.02, tired: 0.013, tiredAfter: 20 },
}

// 逐秒哈希的随机数：同一 seed、同一秒、同一用途，两种引擎拿到同一个数
function hashU(seed, t, channel) {
  let h = (Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(t + 7, 0x85ebca77) ^ Math.imul(channel + 13, 0xc2b2ae3d)) >>> 0
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16
  return ((h >>> 0) + 0.5) / 4294967296
}
const normal = (seed, t, channel) => Math.sqrt(-2 * Math.log(hashU(seed, t, channel))) * Math.cos(2 * Math.PI * hashU(seed, t, channel + 1))
const CH = { exercise: 1, base: 2, period: 3, drop: 4, type: 10, code: 11, fine: 12, resolve: 20, observe: 21, spurious: 22, spuriousCode: 23, severity: 24, score: 25, pose: 27, accept: 28, person: 40,
  pressConfused: 60, pressTired: 61, presser: 62, fatigueTiming: 70 }

const ACTION_DELAY_WINDOW = 3 // 最近 3 秒内显示过的干预，用户算“正在接受”

/**
 * 跑一节 300 秒的模拟训练。
 * engineOptions：传给 LocalAdaptiveDecisionEngine，例如 { engine: 'v1' } / { engine: 'v2' }
 * press：这个人会不会点、按什么概率点（见 PRESS_NOMINAL）；不给 = 不点。引擎开了 feedback 才会回应：
 *   “没看懂”交给 engine.signal()；“累了”由训练页直接暂停（这里按暂停处理，不是疲劳时也计一次错误休息）。
 */
export function simulateSession(seed, variant = NOMINAL, engineOptions = {}, onSecond = undefined, press = undefined) {
  const engine = new LocalAdaptiveDecisionEngine(engineOptions)
  const observer = new TrainingDecisionObserver()
  const exerciseId = EXERCISE_IDS[Math.floor(hashU(seed, 0, CH.exercise) * EXERCISE_IDS.length)]
  const exercise = EXERCISES[exerciseId]
  const base = 78 + 14 * hashU(seed, 0, CH.base)
  const period = 2.5 + 1.5 * hashU(seed, 0, CH.period)

  let need = 'FINE'
  let episode = -1
  let episodeStart = 0
  let fineUntil = Math.max(variant.fineMin, -variant.fineMean * Math.log(hashU(seed, 0, CH.fine)))
  let code
  let drop = 0
  let repProgress = 0
  let reps = 0
  let pausedUntil = -1
  let pausedAt = -1
  let feedbackId = 0
  let pendingRecovery = false
  let shown = { strategy: 'CONTINUE_STANDARD', since: -Infinity, last: -Infinity }
  let issueSeconds = 0, wrongInterventions = 0, wrongPauses = 0, pauses = 0, userPauses = 0
  let lastPress = -Infinity
  const presses = { confused: 0, tired: 0 }
  const responds = Boolean(engineOptions.feedback)
  const wrongByNeed = { FINE: 0, TRANSIENT: 0, CUE: 0, SKILL: 0, FATIGUE: 0 }
  const episodes = []
  const calibration = []
  const timeline = []

  const startEpisode = (t) => {
    episode += 1
    const u = hashU(seed, episode, CH.type)
    const mix = { ...variant.mix }
    if (t < variant.fatigueAfter) mix.FATIGUE = 0
    const total = mix.TRANSIENT + mix.CUE + mix.SKILL + mix.FATIGUE
    let acc = 0
    need = 'TRANSIENT'
    for (const k of ['TRANSIENT', 'CUE', 'SKILL', 'FATIGUE']) { acc += mix[k] / total; if (u < acc) { need = k; break } }
    code = exercise.errors[Math.floor(hashU(seed, episode, CH.code) * exercise.errors.length)]
    drop = 14 + 12 * hashU(seed, episode, CH.drop)
    episodeStart = t
    episodes.push({ need, start: t, end: null, firstRight: null, firstRest: null, interventions: [] })
  }
  const endEpisode = (t) => {
    episodes.at(-1).end = t
    need = 'FINE'
    fineUntil = t + Math.max(variant.fineMin, -variant.fineMean * Math.log(hashU(seed, episode + 1000, CH.fine)))
  }

  for (let t = 0; t < variant.seconds; t += 1) {
    const paused = t < pausedUntil
    if (!paused && pausedAt >= 0) {
      // 刚恢复训练：休息够久，疲劳缓解
      if (need === 'FATIGUE' && pausedUntil - pausedAt >= variant.restEnough) endEpisode(t)
      pausedAt = -1
    }
    if (!paused && need === 'FINE' && t >= fineUntil) startEpisode(t)

    // 用户“正在接受”的干预
    const experienced = t - shown.last <= ACTION_DELAY_WINDOW ? shown.strategy : 'CONTINUE_STANDARD'
    const experiencedFor = experienced === 'CONTINUE_STANDARD' ? 0 : t - shown.since
    const effective = experiencedFor >= variant.delay ? experienced : 'CONTINUE_STANDARD'

    // 问题是否自己好了 / 被干预解决了（暂停时不变化）
    if (!paused && need !== 'FINE' && need !== 'FATIGUE') {
      const hazard = need === 'TRANSIENT' ? variant.transientHazard
        : effective === 'CONTINUE_STANDARD' ? variant.effect[need].CONTINUE_STANDARD
        : variant.effect[need][effective] * variant.effectScale
      if (t - episodeStart >= 2 && hashU(seed, t, CH.resolve) < hazard) endEpisode(t)
    }

    // 动作节奏：累了越来越慢
    const fatigueFor = need === 'FATIGUE' ? t - episodeStart : 0
    const repPeriod = period * (1 + Math.min(0.8, fatigueFor / 60))
    let repCompleted = false
    if (!paused) {
      repProgress += 1 / repPeriod
      if (repProgress >= 1) { repProgress -= 1; reps += 1; repCompleted = true }
    }
    const phase = paused ? exercise.phases[0] : exercise.phases[Math.min(exercise.phases.length - 1, Math.floor(repProgress * exercise.phases.length))]

    // 观测
    const poseValid = paused || hashU(seed, t, CH.pose) >= variant.invalidPose
    let errors = []
    if (!paused && poseValid) {
      if (need !== 'FINE') {
        const p = need === 'FATIGUE' ? variant.observeFatigue : variant.observeIssue
        if (hashU(seed, t, CH.observe) < p) errors = [{ code, severity: 0.3 + 0.3 * hashU(seed, t, CH.severity) }]
      } else if (hashU(seed, t, CH.spurious) < variant.spurious) {
        errors = [{ code: exercise.errors[Math.floor(hashU(seed, t, CH.spuriousCode) * exercise.errors.length)], severity: 0.3 + 0.3 * hashU(seed, t, CH.severity) }]
      }
    }
    let score = null
    if (!paused && poseValid) {
      const fatigueDrop = need === 'FATIGUE' ? Math.min(30, 8 + 0.4 * fatigueFor) : 0
      const issueDrop = need === 'CUE' || need === 'SKILL' || need === 'TRANSIENT' ? (errors.length ? drop : drop * 0.4) : 0
      score = Math.round(Math.min(100, Math.max(0, base - issueDrop - fatigueDrop + variant.scoreNoise * normal(seed, t, CH.score))))
    }
    // 产品里的纠错提示：完成一次动作时，若这一秒有错误，给出一次确认的纠错；之后完成一次没有错误的动作给出恢复事件
    let feedback
    if (repCompleted && !paused && poseValid) {
      if (errors.length) { feedbackId += 1; feedback = { id: `c${feedbackId}`, kind: 'correction', code: errors[0].code }; pendingRecovery = true }
      else if (pendingRecovery) { feedbackId += 1; feedback = { id: `r${feedbackId}`, kind: 'recovery' }; pendingRecovery = false }
    }

    // 一键反馈：会点的人按概率点一下
    if (press && !paused && t - lastPress >= press.refractory) {
      const age = t - episodeStart
      const rc = need === 'CUE' || need === 'SKILL' ? (age >= press.after ? (experienced === RIGHT_ACTION[need] ? press.confusedRight : press.confused) : 0)
        : need === 'TRANSIENT' || need === 'FATIGUE' ? (age >= press.after ? press.confusedOther : 0)
        : press.confusedFine
      const rt = need === 'FATIGUE' ? (fatigueFor >= press.tiredAfter ? press.tired : 0) : press.tiredFalse
      const kind = hashU(seed, t, CH.pressTired) < rt ? 'tired' : hashU(seed, t, CH.pressConfused) < rc ? 'confused' : undefined
      if (kind) {
        lastPress = t
        presses[kind] += 1
        if (responds) {
          engine.signal(kind, t * 1000)
          if (kind === 'tired') {
            pauses += 1; userPauses += 1
            if (need !== 'FATIGUE') wrongPauses += 1
            if (need !== 'FINE' && episodes.at(-1).firstRest === null) episodes.at(-1).firstRest = t - episodeStart
            pausedAt = t + 1
            pausedUntil = t + 1 + variant.pauseSeconds
          }
        }
      }
    }

    const input = observer.observe({
      exerciseId, phase, trainingState: paused ? 'PAUSED' : 'ACTIVE', poseValid, score, errors,
      ...(feedback ? { feedback } : {}),
      elapsedSeconds: t, completion: Math.min(0.95, t / variant.seconds), completedReps: reps,
    }, t * 1000)
    const decision = engine.decide(input, t * 1000)
    const strategy = decision.strategy
    onSecond?.({ t, need, paused, decision, engine, exerciseId, code })

    // 记账
    if (need !== 'FINE' && !paused) issueSeconds += 1
    if (strategy !== 'CONTINUE_STANDARD') {
      const onset = experienced !== strategy
      if (onset) {
        shown = { strategy, since: t, last: t }
        const right = RIGHT_ACTION[need] === strategy
        if (!right) { wrongInterventions += 1; wrongByNeed[need] += 1 }
        const ep = need !== 'FINE' ? episodes.at(-1) : undefined
        if (ep) { ep.interventions.push(strategy); if (right && ep.firstRight === null) ep.firstRight = t - ep.start }
      } else shown.last = t
      // 建议休息：用户可能按暂停
      if (strategy === 'SUGGEST_PAUSE' && !paused && hashU(seed, t, CH.accept) < variant.pauseAccept) {
        pauses += 1
        if (need !== 'FATIGUE') wrongPauses += 1
        if (need !== 'FINE' && episodes.at(-1).firstRest === null) episodes.at(-1).firstRest = t - episodeStart
        pausedAt = t + 1
        pausedUntil = t + 1 + variant.pauseSeconds
      }
    }
    const model = decision.local?.model
    if (model && !decision.safetyFallback) {
      const top = Object.entries(model.probabilities).reduce((a, b) => b[1] > a[1] ? b : a)
      calibration.push([top[1], top[0] === RIGHT_ACTION[need] ? 1 : 0, need, top[0]])
    }
    timeline.push(need[0] + (strategy === 'CONTINUE_STANDARD' ? '.' : strategy[1]))
  }
  if (episodes.length && episodes.at(-1).end === null) episodes.at(-1).end = variant.seconds
  const cost = issueSeconds + 10 * wrongInterventions + 20 * wrongPauses
  return { seed, exerciseId, cost, issueSeconds, wrongInterventions, wrongByNeed, wrongPauses, pauses, userPauses, presses, episodes, calibration, timeline: timeline.join(' '),
    personalEvidence: engine.takePersonalEvidence(true) }
}

/**
 * 因人而异（SIMULATION）：每个模拟的人有自己的问题比例（偶发 / 需要换说法 / 需要分解），疲劳份额不变。
 * 个人比例 = softmax(log 全体比例 + spread × 标准正态)，spread = 0 即“典型的人”，与全体完全相同。
 * 这是我们设定的“人与人不同”的方式，不是测出来的。
 */
export function personalMix(userSeed, variant = NOMINAL, spread = 0.8) {
  const keys = ['TRANSIENT', 'CUE', 'SKILL']
  const total = keys.reduce((a, k) => a + variant.mix[k], 0)
  const logits = keys.map((k, i) => Math.log(variant.mix[k] / total) + spread * normal(userSeed, 0, CH.person + 2 * i))
  const max = Math.max(...logits)
  const w = logits.map((l) => Math.exp(l - max))
  const sum = w.reduce((a, b) => a + b, 0)
  return { ...Object.fromEntries(keys.map((k, i) => [k, total * w[i] / sum])), FATIGUE: variant.mix.FATIGUE }
}

/**
 * 同一个人连续练 sessions 次。policy：
 *   v2       不个人化
 *   personal 每次训练结束把引擎的问题段计数并入画像，下次训练用它（strength 见 personalProfile.ts）
 *   oracle   直接用这个人真实的比例当先验（只作上限参考，产品里做不到）
 * 第 k 次训练的种子 = userSeed × 16 + k；三种策略共用同一串随机数。
 */
/**
 * 疲劳时间因人而异（SIMULATION）：这个人开始会累的时间 = 全体（variant.fatigueAfter）× exp(fatigueSpread × 标准正态)，
 * 限制在 40–600 秒。fatigueSpread = 0 即与全体相同。这是我们设定的，不是测出来的。
 */
export function personalFatigueStart(userSeed, variant = NOMINAL, fatigueSpread = 0) {
  if (!fatigueSpread) return variant.fatigueAfter
  return Math.min(600, Math.max(40, variant.fatigueAfter * Math.exp(fatigueSpread * normal(userSeed, 0, CH.fatigueTiming))))
}

export function simulateUser(userSeed, variant = NOMINAL, { sessions = 8, spread = 0.8, policy = 'v2', strength = 6, feedback = undefined, press = undefined, fatigueSpread = 0, timing = undefined } = {}) {
  const mix = personalMix(userSeed, variant, spread)
  const fatigueAfter = personalFatigueStart(userSeed, variant, fatigueSpread)
  // 一键反馈：这个人是不是“会点的人”（与策略无关，同一个人在各策略下相同）
  const userPress = press && hashU(userSeed, 0, CH.presser) < press.share ? press : undefined
  const personVariant = { ...variant, mix, fatigueAfter }
  const tcs = mix.TRANSIENT + mix.CUE + mix.SKILL
  const oracleParams = { ...USER_STATE_PARAMS, onsetPrior: { TRANSIENT: mix.TRANSIENT / tcs, CUE: mix.CUE / tcs, SKILL: mix.SKILL / tcs } }
  let profile = null
  const results = []
  for (let k = 0; k < sessions; k += 1) {
    const base = policy === 'personal' ? { engine: 'v2', personal: { profile, strength, ...(timing ? { timing } : {}) } }
      : policy === 'oracle' ? { engine: 'v2', userStateParams: oracleParams }
      : { engine: 'v2' }
    const options = feedback ? { ...base, feedback } : base
    const run = simulateSession(userSeed * 16 + k, personVariant, options, undefined, userPress)
    if (policy === 'personal') profile = mergeEvidence(profile, run.personalEvidence)
    results.push(run)
  }
  return { userSeed, mix, fatigueAfter, profile, presser: Boolean(userPress), sessions: results }
}

export function ece(pairs, bins = 10) {
  if (!pairs.length) return null
  const sums = Array.from({ length: bins }, () => [0, 0, 0])
  for (const [p, y] of pairs) {
    const b = Math.min(bins - 1, Math.floor(p * bins))
    sums[b][0] += 1; sums[b][1] += p; sums[b][2] += y
  }
  return sums.reduce((acc, [n, p, y]) => acc + (n ? (n / pairs.length) * Math.abs(p / n - y / n) : 0), 0)
}

export function reliabilityTable(pairs, bins = 10) {
  const sums = Array.from({ length: bins }, () => [0, 0, 0])
  for (const [p, y] of pairs) {
    const b = Math.min(bins - 1, Math.floor(p * bins))
    sums[b][0] += 1; sums[b][1] += p; sums[b][2] += y
  }
  return sums.map(([n, p, y], i) => ({ bin: `${(i / bins).toFixed(1)}–${((i + 1) / bins).toFixed(1)}`, n, meanProbability: n ? +(p / n).toFixed(3) : null, hitRate: n ? +(y / n).toFixed(3) : null }))
}

/** 配对差的均值与 95% bootstrap 区间（按会话重采样） */
export function pairedCi(a, b, resamples = 2000, seed = 7) {
  const d = a.map((x, i) => x - b[i])
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
  const means = []
  for (let r = 0; r < resamples; r += 1) {
    let s = 0
    for (let i = 0; i < d.length; i += 1) s += d[Math.floor(hashU(seed + r, i, 99) * d.length)]
    means.push(s / d.length)
  }
  means.sort((x, y) => x - y)
  return { mean: mean(d), lo: means[Math.floor(0.025 * resamples)], hi: means[Math.floor(0.975 * resamples)] }
}

export function summarize(sessions) {
  const mean = (xs) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null
  const helpEpisodes = sessions.flatMap((s) => s.episodes.filter((e) => e.need !== 'TRANSIENT'))
  const byNeed = {}
  for (const need of ['CUE', 'SKILL', 'FATIGUE', 'TRANSIENT']) {
    const eps = sessions.flatMap((s) => s.episodes.filter((e) => e.need === need))
    byNeed[need] = {
      episodes: eps.length,
      reachedRight: eps.length ? +(eps.filter((e) => e.firstRight !== null).length / eps.length).toFixed(3) : null,
      medianTimeToRight: median(eps.filter((e) => e.firstRight !== null).map((e) => e.firstRight)),
      meanDuration: +mean(eps.map((e) => e.end - e.start)).toFixed(1),
      wrongPerEpisode: eps.length ? +(eps.reduce((s, e) => s + e.interventions.filter((x) => x !== RIGHT_ACTION[need]).length, 0) / eps.length).toFixed(3) : null,
    }
  }
  const pairs = sessions.flatMap((s) => s.calibration)
  return {
    sessions: sessions.length,
    cost: +mean(sessions.map((s) => s.cost)).toFixed(2),
    issueSeconds: +mean(sessions.map((s) => s.issueSeconds)).toFixed(2),
    wrongInterventions: +mean(sessions.map((s) => s.wrongInterventions)).toFixed(3),
    wrongPauses: +mean(sessions.map((s) => s.wrongPauses)).toFixed(3),
    wrongByNeed: Object.fromEntries(NEEDS.map((n) => [n, +mean(sessions.map((s) => s.wrongByNeed[n])).toFixed(3)])),
    pauses: +mean(sessions.map((s) => s.pauses)).toFixed(3),
    helpEpisodes: helpEpisodes.length,
    byNeed,
    ece: pairs.length ? +ece(pairs).toFixed(4) : null,
    calibrationSeconds: pairs.length,
  }
}

function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
