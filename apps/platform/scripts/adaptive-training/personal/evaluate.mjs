// 因人而异 · 测试集只跑一次（SIMULATION，不联网）。门槛见 docs/adaptive-training/personal-plan.json。
//   node --experimental-transform-types scripts/adaptive-training/personal/evaluate.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VARIANTS } from '../sim/simulator.mjs'
import { range, runPolicy, compare, summarizeUsers, bySession, priorError } from './common.mjs'
import { PERSONAL_STRENGTH } from '../../../src/features/adaptiveTraining/personalSettings.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const dev = JSON.parse(readFileSync(resolve(root, 'docs/adaptive-training/personal-dev.json'), 'utf8'))
if (dev.chosenStrength !== PERSONAL_STRENGTH) throw new Error('personalSettings.ts does not match personal-dev.json')
if (PERSONAL_STRENGTH === null) { console.log('No eligible strength on dev: nothing to test.'); process.exit(0) }
const strength = PERSONAL_STRENGTH
const fmt = (d) => `${d.mean.toFixed(2)} [${d.lo.toFixed(2)}, ${d.hi.toFixed(2)}]`
const sets = {
  nominal: { persons: range(70000, 400), variant: VARIANTS.nominal, spread: 0.8 },
  typical: { persons: range(71000, 400), variant: VARIANTS.nominal, spread: 0 },
  noisy: { persons: range(72000, 400), variant: VARIANTS.noisy, spread: 0.8 },
  slow: { persons: range(72000, 400), variant: VARIANTS.slow, spread: 0.8 },
  mix: { persons: range(72000, 400), variant: VARIANTS.mix, spread: 0.8 },
  mild: { persons: range(73000, 400), variant: VARIANTS.nominal, spread: 0.4 },
}
const results = {}
for (const [name, { persons, variant, spread }] of Object.entries(sets)) {
  const v2 = runPolicy(persons, variant, spread, 'v2'), personal = runPolicy(persons, variant, spread, 'personal', strength), oracle = runPolicy(persons, variant, spread, 'oracle')
  results[name] = {
    persons: [persons[0], persons.at(-1)], spread, variant: variant.name,
    summary: { v2: summarizeUsers(v2), personal: summarizeUsers(personal), oracle: summarizeUsers(oracle) },
    personalVsV2: compare(personal, v2), oracleVsV2: compare(oracle, v2),
    bySession: { personalMinusV2: bySession(personal, v2), oracleMinusV2: bySession(oracle, v2) },
    priorError: priorError(personal, strength),
  }
  const r = results[name]
  console.log(name.padEnd(8), 'v2', r.summary.v2.perPersonCost, 'personal', r.summary.personal.perPersonCost, 'oracle', r.summary.oracle.perPersonCost,
    '| personal−v2', fmt(r.personalVsV2), '| oracle−v2', fmt(r.oracleVsV2), '| ECE', r.summary.personal.ece)
}
const n = results.nominal
const ratio = (k) => +(results[k].summary.personal.perPersonCost / results[k].summary.v2.perPersonCost).toFixed(4)
const fv2 = n.summary.v2.byNeed.FATIGUE, fp = n.summary.personal.byNeed.FATIGUE
const gates = {
  strength,
  P1_outcome: { nominal: n.personalVsV2, pass: n.personalVsV2.hi < 0 },
  P2_typical: { ratio: ratio('typical'), vsV2: results.typical.personalVsV2, pass: ratio('typical') <= 1.02 },
  P3_misspecified: { ratios: ['noisy', 'slow', 'mix'].map((k) => ({ variant: k, ratio: ratio(k) })), pass: ['noisy', 'slow', 'mix'].every((k) => ratio(k) <= 1.05) },
  P4_calibration: { ece: n.summary.personal.ece, pass: n.summary.personal.ece <= 0.1 },
  P5_fatigue: { v2: fv2, personal: fp, pass: fp.reachedRight >= fv2.reachedRight - 0.02 && fp.medianTimeToRight <= fv2.medianTimeToRight + 2 },
  P6_rules: { note: 'tests/personal-decision.test.ts (CI)', pass: null },
}
gates.ship = gates.P1_outcome.pass && gates.P2_typical.pass && gates.P3_misspecified.pass && gates.P4_calibration.pass && gates.P5_fatigue.pass
console.log(JSON.stringify(gates, null, 1))
if (process.argv.includes('--write')) writeFileSync(resolve(root, 'docs/adaptive-training/personal-test.json'), JSON.stringify({ plan: 'formpilot-personal-decision-plan-v1', split: 'test', label: 'SIMULATION', gates, results }, null, 1) + '\n')
