// 因人而异评测的共用部分（SIMULATION）
import { simulateUser, summarize, pairedCi, ece } from '../sim/simulator.mjs'
import { personalParams } from '../../../src/features/adaptiveTraining/personalProfile.ts'

export const range = (from, n) => Array.from({ length: n }, (_, i) => from + i)
export const perPersonCost = (u) => u.sessions.reduce((a, s) => a + s.cost, 0) / u.sessions.length
export function runPolicy(persons, variant, spread, policy, strength) {
  return persons.map((p) => simulateUser(p, variant, { spread, policy, strength }))
}
export function compare(a, b) {
  return pairedCi(a.map(perPersonCost), b.map(perPersonCost))
}
export function summarizeUsers(users) {
  const sessions = users.flatMap((u) => u.sessions)
  const s = summarize(sessions)
  return { ...s, persons: users.length, perPersonCost: +(users.reduce((a, u) => a + perPersonCost(u), 0) / users.length).toFixed(2),
    ece: +ece(sessions.flatMap((x) => x.calibration)).toFixed(4) }
}
export function bySession(a, b) {
  const k = a[0].sessions.length
  return Array.from({ length: k }, (_, i) => +(a.reduce((acc, u, j) => acc + u.sessions[i].cost - b[j].sessions[i].cost, 0) / a.length).toFixed(2))
}
export function priorError(users, strength) {
  const err = (u, prior) => {
    const t = u.mix.TRANSIENT + u.mix.CUE + u.mix.SKILL
    return Math.abs(prior.TRANSIENT - u.mix.TRANSIENT / t) + Math.abs(prior.CUE - u.mix.CUE / t) + Math.abs(prior.SKILL - u.mix.SKILL / t)
  }
  const mean = (xs) => +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(4)
  return { personalAfter8: mean(users.map((u) => err(u, personalParams(u.profile, strength).onsetPrior))), population: mean(users.map((u) => err(u, personalParams(null, strength).onsetPrior))) }
}
