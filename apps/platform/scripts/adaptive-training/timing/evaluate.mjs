// 疲劳时间因人而异 · 测试集（只跑一次；SIMULATION，不联网）。T6 见 check-rules.mjs。
//   node --experimental-transform-types scripts/adaptive-training/timing/evaluate.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VARIANTS, PRESS_VARIANTS } from '../sim/simulator.mjs'
import { range, run, compare, ratio, summarizeUsers, tappers, timingError } from './common.mjs'
import { personalFatigue } from '../../../src/features/adaptiveTraining/personalProfile.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const plan = JSON.parse(readFileSync(resolve(root, 'docs/adaptive-training/timing-plan.json'), 'utf8'))
const dev = JSON.parse(readFileSync(resolve(root, 'docs/adaptive-training/timing-dev.json'), 'utf8'))
const timing = dev.chosen
if (!timing) throw new Error('dev chose nothing; nothing to test')
const pair = (persons, variant, opts) => {
  const b = run(persons, variant, opts), c = run(persons, variant, { ...opts, timing })
  return { b, c, out: { baseline: summarizeUsers(b), timing: summarizeUsers(c), vsBase: compare(c, b), ratio: ratio(c, b) } }
}
const results = {}
const nominal = pair(range(87000, 400), VARIANTS.nominal, { press: PRESS_VARIANTS.nominal })
results.nominal = { ...nominal.out, tappersOnly: { vsBase: compare(tappers(nominal.c), tappers(nominal.b)), persons: tappers(nominal.c).length },
  estimate: { personal: timingError(nominal.c, (p) => personalFatigue(p, timing).fatigueAfterSeconds * 150 / 180), population: timingError(nominal.c, () => 150) },
  restLowered: nominal.c.filter((u) => personalFatigue(u.profile, timing).restFromSeconds < 180).length }
const none = pair(range(87000, 400), VARIANTS.nominal, { press: PRESS_VARIANTS.none })
const identical = none.c.every((u, j) => u.sessions.every((s, k) => s.timeline === none.b[j].sessions[k].timeline))
results.noTaps = { ...none.out, identicalSessions: identical }
results.typicalTiming = pair(range(88000, 400), VARIANTS.nominal, { press: PRESS_VARIANTS.nominal, fatigueSpread: 0 }).out
for (const v of ['noisy', 'late']) results[`taps-${v}`] = pair(range(89000, 400), VARIANTS.nominal, { press: PRESS_VARIANTS[v] }).out
for (const v of ['noisy', 'slow', 'mix']) results[`sim-${v}`] = pair(range(90000, 400), VARIANTS[v], { press: PRESS_VARIANTS.nominal }).out
results.wideTiming = pair(range(91000, 400), VARIANTS.nominal, { press: PRESS_VARIANTS.nominal, fatigueSpread: 0.7 }).out
for (const [k, r] of Object.entries(results)) console.log(k.padEnd(14), 'base', r.baseline.perPersonCost, 'timing', r.timing.perPersonCost, 'Δ', JSON.stringify(r.vsBase), 'ratio', r.ratio)
console.log('estimate', JSON.stringify(results.nominal.estimate), 'rest rule lowered for', results.nominal.restLowered)

const f0 = nominal.out.baseline.fatigue, f1 = nominal.out.timing.fatigue
const gates = {
  timing,
  T1_outcome: { vsBase: results.nominal.vsBase, pass: results.nominal.vsBase.hi < 0 && results.nominal.vsBase.mean <= -1 },
  T2_noTaps: { identicalSessions: identical, pass: identical },
  T3_misspecified: { ratios: Object.fromEntries(['typicalTiming', 'taps-noisy', 'taps-late', 'sim-noisy', 'sim-slow', 'sim-mix'].map((k) => [k, results[k].ratio])),
    pass: results.typicalTiming.ratio <= 1.02 && ['taps-noisy', 'taps-late', 'sim-noisy', 'sim-slow', 'sim-mix'].every((k) => results[k].ratio <= 1.05) },
  T4_calibration: { ece: results.nominal.timing.ece, pass: results.nominal.timing.ece <= 0.10 },
  T5_fatigue: { baseline: f0, timing: f1, pass: f1.rested >= f0.rested && (f1.medianTimeToRest ?? Infinity) <= (f0.medianTimeToRest ?? Infinity) },
}
console.log('gates', JSON.stringify(Object.fromEntries(Object.entries(gates).filter(([k]) => k.startsWith('T')).map(([k, v]) => [k, v.pass]))))
if (process.argv.includes('--write')) {
  writeFileSync(resolve(root, 'docs/adaptive-training/timing-test.json'), JSON.stringify({ plan: plan.id, split: 'test', label: 'SIMULATION', runOnce: true, results, gates }, null, 1) + '\n')
  console.log('written timing-test.json')
}
