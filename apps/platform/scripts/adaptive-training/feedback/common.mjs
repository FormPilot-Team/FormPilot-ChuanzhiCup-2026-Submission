// 一键反馈评测的共用部分（SIMULATION）。计划见 docs/adaptive-training/feedback-plan.json。
import { simulateUser, summarize, pairedCi, ece } from '../sim/simulator.mjs'
import { PERSONAL_STRENGTH } from '../../../src/features/adaptiveTraining/personalSettings.ts'

/** 基线 = 现在的产品：v2 + 因人而异（开发集选定的强度） */
export const BASE_STRENGTH = PERSONAL_STRENGTH ?? 2
export const range = (from, n) => Array.from({ length: n }, (_, i) => from + i)
export const perPersonCost = (u) => u.sessions.reduce((a, s) => a + s.cost, 0) / u.sessions.length
export function run(persons, variant, spread, press, feedback) {
  return persons.map((p) => simulateUser(p, variant, { spread, policy: 'personal', strength: BASE_STRENGTH, feedback, press }))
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
/** 疲劳：得到休息（模型建议后用户接受，或用户自己点“累了”）的比例与从开始累到休息的中位时间 */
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
    tapsPerSession: { confused: +mean(sessions.map((x) => x.presses.confused)).toFixed(3), tired: +mean(sessions.map((x) => x.presses.tired)).toFixed(3) },
    userRests: +mean(sessions.map((x) => x.userPauses)).toFixed(3), fatigue: fatigue(users) }
}
/** 只看会点的人 */
export const tappers = (users) => users.filter((u) => u.presser)
