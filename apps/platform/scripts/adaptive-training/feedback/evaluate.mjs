// 一键反馈 · 测试集（只跑一次；SIMULATION，不联网）。F6 见 check-rules.mjs。
//   node --experimental-transform-types scripts/adaptive-training/feedback/evaluate.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VARIANTS, PRESS_VARIANTS } from '../sim/simulator.mjs'
import { range, run, compare, ratio, fatigue, summarizeUsers, tappers } from './common.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const plan = JSON.parse(readFileSync(resolve(root, 'docs/adaptive-training/feedback-plan.json'), 'utf8'))
const dev = JSON.parse(readFileSync(resolve(root, 'docs/adaptive-training/feedback-dev.json'), 'utf8'))
const fb = dev.chosen
if (!fb) throw new Error('dev chose nothing; nothing to test')
const pair = (persons, variant, spread, press) => {
  const b = run(persons, variant, spread, press), c = run(persons, variant, spread, press, fb)
  return { b, c, out: { baseline: summarizeUsers(b), feedback: summarizeUsers(c), vsBase: compare(c, b), ratio: ratio(c, b) } }
}
const results = {}
const nominal = pair(range(81000, 400), VARIANTS.nominal, 0.8, PRESS_VARIANTS.nominal)
results.nominal = { ...nominal.out, tappersOnly: { vsBase: compare(tappers(nominal.c), tappers(nominal.b)), ratio: ratio(tappers(nominal.c), tappers(nominal.b)), persons: tappers(nominal.c).length },
  bySession: Array.from({ length: 8 }, (_, k) => +(nominal.c.reduce((a, u, j) => a + u.sessions[k].cost - nominal.b[j].sessions[k].cost, 0) / nominal.c.length).toFixed(2)) }
const none = pair(range(81000, 400), VARIANTS.nominal, 0.8, PRESS_VARIANTS.none)
const identical = none.c.every((u, j) => u.sessions.every((s, k) => s.cost === none.b[j].sessions[k].cost && s.timeline === none.b[j].sessions[k].timeline))
results.noTaps = { ...none.out, identicalSessions: identical }
results.typical = pair(range(82000, 400), VARIANTS.nominal, 0, PRESS_VARIANTS.nominal).out
for (const v of ['noisy', 'late', 'everyone']) results[`taps-${v}`] = pair(range(83000, 400), VARIANTS.nominal, 0.8, PRESS_VARIANTS[v]).out
for (const v of ['noisy', 'slow', 'mix']) results[`sim-${v}`] = pair(range(84000, 400), VARIANTS[v], 0.8, PRESS_VARIANTS.nominal).out
results.mild = pair(range(85000, 400), VARIANTS.nominal, 0.4, PRESS_VARIANTS.nominal).out
for (const [k, r] of Object.entries(results)) console.log(k.padEnd(14), 'base', r.baseline.perPersonCost, 'fb', r.feedback.perPersonCost, 'Δ', JSON.stringify(r.vsBase), 'ratio', r.ratio)

const misspecified = ['typical', 'taps-noisy', 'taps-late', 'taps-everyone', 'sim-noisy', 'sim-slow', 'sim-mix']
const fb0 = nominal.out.baseline.fatigue, fb1 = nominal.out.feedback.fatigue
const gates = {
  handling: fb,
  F1_outcome: { vsBase: results.nominal.vsBase, pass: results.nominal.vsBase.hi < 0 },
  F2_noTaps: { identicalSessions: identical, pass: identical },
  F3_misspecified: { ratios: Object.fromEntries(misspecified.map((k) => [k, results[k].ratio])), pass: misspecified.every((k) => results[k].ratio <= 1.05) },
  F4_calibration: { ece: results.nominal.feedback.ece, pass: results.nominal.feedback.ece <= 0.10 },
  F5_fatigue: { baseline: fb0, feedback: fb1, pass: fb1.rested >= fb0.rested && (fb1.medianTimeToRest ?? Infinity) <= (fb0.medianTimeToRest ?? Infinity) },
}
console.log('gates', JSON.stringify(Object.fromEntries(Object.entries(gates).filter(([k]) => k.startsWith('F')).map(([k, v]) => [k, v.pass]))))
if (process.argv.includes('--write')) {
  writeFileSync(resolve(root, 'docs/adaptive-training/feedback-test.json'), JSON.stringify({ plan: plan.id, split: 'test', label: 'SIMULATION', runOnce: true, results, gates }, null, 1) + '\n')
  console.log('written feedback-test.json')
}
