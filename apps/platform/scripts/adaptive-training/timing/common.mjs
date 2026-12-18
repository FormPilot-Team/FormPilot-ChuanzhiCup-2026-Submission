// 疲劳时间因人而异评测的共用部分（SIMULATION）。计划见 docs/adaptive-training/timing-plan.json。
import { simulateUser, summarize, pairedCi, ece } from '../sim/simulator.mjs'
import { PERSONAL_STRENGTH } from '../../../src/features/adaptiveTraining/personalSettings.ts'
import { FEEDBACK_HANDLING } from '../../../src/features/adaptiveTraining/feedbackSettings.ts'

/** 基线 = 现在的产品：v2 + 因人而异 + 一键反馈 */
export const BASE = { strength: PERSONAL_STRENGTH ?? 2, feedback: FEEDBACK_HANDLING ?? { handling: 'model', strength: 10 } }
export const range = (from, n) => Array.from({ length: n }, (_, i) => from + i)
export const perPersonCost = (u) => u.sessions.reduce((a, s) => a + s.cost, 0) / u.sessions.length
/** options: spread（问题比例差异）、fatigueSpread（疲劳时间差异）、press（点击模型）、timing（候选；不给 = 基线） */
export function run(persons, variant, { spread = 0.8, fatigueSpread = 0.4, press, timing } = {}) {
  return persons.map((p) => simulateUser(p, variant, { spread, fatigueSpread, policy: 'personal', strength: BASE.strength, feedback: BASE.feedback, press, timing }))
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const median = (xs) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
export function compare(a, b) {
  const ci = pairedCi(a.map(perPersonCost), b.map(perPersonCost))
  return { mean: +ci.mean.toFixed(3), lo: +ci.lo.toFixed(3), hi: +ci.hi.toFixed(3) }
}
export const ratio = (a, b) => +(mean(a.map(perPersonCost)) / mean(b.map(perPersonCost))).toFixed(4)
export function fatigue(users) {
  const eps = users.flatMap((u) => u.sessions.flatMap((s) => s.episodes.filter((e) => e.need === 'FATIGUE')))
  return { episodes: eps.length, rested: +(eps.filter((e) => e.firstRest !== null).length / eps.length).toFixed(3),
    medianTimeToRest: median(eps.filter((e) => e.firstRest !== null).map((e) => e.firstRest)) }
}
export function summarizeUsers(users) {
  const sessions = users.flatMap((u) => u.sessions)
  const s = summarize(sessions)
  return { ...s, persons: users.length, tappers: users.filter((u) => u.presser).length,
    perPersonCost: +mean(users.map(perPersonCost)).toFixed(2), ece: +ece(sessions.flatMap((x) => x.calibration)).toFixed(4),
    modelRests: +mean(sessions.map((x) => x.pauses - x.userPauses)).toFixed(3), userRests: +mean(sessions.map((x) => x.userPauses)).toFixed(3),
    fatigue: fatigue(users) }
}
export const tappers = (users) => users.filter((u) => u.presser)
/** 估计误差：这个人估计的疲劳时间 / 真实开始会累的时间（log 绝对误差的均值），只看有点击记录的人 */
export function timingError(users, estimate) {
  const xs = users.filter((u) => u.profile?.tired?.length).map((u) => Math.abs(Math.log(estimate(u.profile) / u.fatigueAfter)))
  return xs.length ? { persons: xs.length, meanAbsLogRatio: +mean(xs).toFixed(3) } : null
}
