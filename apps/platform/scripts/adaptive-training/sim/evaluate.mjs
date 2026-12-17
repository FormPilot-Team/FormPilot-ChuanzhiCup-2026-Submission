// 决策引擎 v2 仿真评测（SIMULATION）。
//   node --experimental-transform-types scripts/adaptive-training/sim/evaluate.mjs --split dev  [--write]
//   node --experimental-transform-types scripts/adaptive-training/sim/evaluate.mjs --split test [--write]   ← 只跑一次
// 计划冻结在 docs/adaptive-training/decision-v2-plan.json。
import { writeFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { simulateSession, summarize, pairedCi, reliabilityTable, ece, VARIANTS } from './simulator.mjs'
import { USER_STATE_POLICY } from '../../../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine.ts'
import { USER_STATE_PARAMS } from '../../../src/features/adaptiveTraining/userStateModel.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const args = process.argv.slice(2)
const split = args.includes('--split') ? args[args.indexOf('--split') + 1] : 'dev'
const write = args.includes('--write')
const plan = JSON.parse(readFileSync(resolve(root, 'docs/adaptive-training/decision-v2-plan.json'), 'utf8'))
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i)
const started = Date.now()

function run(seeds, variant, options) {
  return seeds.map((seed) => simulateSession(seed, variant, options))
}
function compare(seeds, variant) {
  const v1 = run(seeds, variant, { engine: 'v1' })
  const v2 = run(seeds, variant, { engine: 'v2' })
  const shadow = run(seeds, variant, { engine: 'v2-shadow' })
  const pairs = v2.flatMap((s) => s.calibration)
  const shadowPairs = shadow.flatMap((s) => s.calibration)
  return {
    variant: variant.name,
    seeds: [seeds[0], seeds.at(-1)],
    v1: summarize(v1),
    v2: summarize(v2),
    difference: {
      cost: pairedCi(v2.map((s) => s.cost), v1.map((s) => s.cost)),
      issueSeconds: pairedCi(v2.map((s) => s.issueSeconds), v1.map((s) => s.issueSeconds)),
      wrongInterventions: pairedCi(v2.map((s) => s.wrongInterventions), v1.map((s) => s.wrongInterventions)),
      wrongPauses: pairedCi(v2.map((s) => s.wrongPauses), v1.map((s) => s.wrongPauses)),
    },
    calibration: { ece: +ece(pairs).toFixed(4), table: reliabilityTable(pairs) },
    shadowCalibration: { ece: +ece(shadowPairs).toFixed(4), note: 'v1 选策略时，v2 只估计的校准（影子模式）' },
    exampleTimeline: { legend: '每秒：隐藏需要首字母 + 显示的策略第 2 个字母（. = 常规，W = 换提示，H = 分解，U = 休息）', v1: v1[0].timeline, v2: v2[0].timeline },
  }
}
const round = (o) => JSON.parse(JSON.stringify(o, (k, v) => typeof v === 'number' ? +v.toFixed(4) : v))
const fmt = (d) => `${d.mean.toFixed(2)} [${d.lo.toFixed(2)}, ${d.hi.toFixed(2)}]`

if (split === 'dev') {
  const seeds = range(0, 300)
  const nominal = compare(seeds, VARIANTS.nominal)
  const sweep = []
  for (const interveneAbove of [0.6, 0.7, 0.8, 0.85, 0.9]) {
    for (const margin of [0.1, 0.2, 0.3]) {
      const s = summarize(run(seeds, VARIANTS.nominal, { engine: 'v2', policy: { interveneAbove, margin } }))
      sweep.push({ interveneAbove, margin, cost: s.cost, issueSeconds: s.issueSeconds, wrongInterventions: s.wrongInterventions, wrongPauses: s.wrongPauses, ece: s.ece })
    }
  }
  const out = round({
    plan: plan.id, split: 'dev', label: 'SIMULATION', params: USER_STATE_PARAMS, policy: USER_STATE_POLICY,
    selection: '在成本最低值 2 以内的设置里，取问题秒数最接近 v1（帮助不变慢）的一组：interveneAbove 0.8, margin 0.3',
    nominal, sweep, seconds: (Date.now() - started) / 1000,
  })
  console.log('dev nominal  v1 cost', nominal.v1.cost, ' v2 cost', nominal.v2.cost, ' Δ', fmt(nominal.difference.cost))
  console.log('             wrong Δ', fmt(nominal.difference.wrongInterventions), ' issue Δ', fmt(nominal.difference.issueSeconds), ' ECE', nominal.calibration.ece, ' shadow ECE', nominal.shadowCalibration.ece)
  for (const r of sweep) console.log('  sweep', r.interveneAbove, r.margin, r.cost, r.issueSeconds, r.wrongInterventions, r.ece)
  if (write) writeFileSync(resolve(root, 'docs/adaptive-training/decision-v2-dev.json'), JSON.stringify(out, null, 1) + '\n')
} else if (split === 'test') {
  const results = {
    nominal: compare(range(10000, 400), VARIANTS.nominal),
    noisy: compare(range(20000, 400), VARIANTS.noisy),
    slow: compare(range(20000, 400), VARIANTS.slow),
    mix: compare(range(20000, 400), VARIANTS.mix),
  }
  const n = results.nominal
  const misspecified = ['noisy', 'slow', 'mix'].map((k) => ({ variant: k, v1: results[k].v1.cost, v2: results[k].v2.cost, ratio: results[k].v2.cost / results[k].v1.cost }))
  const gates = {
    D1_calibration: { ece: n.calibration.ece, pass: n.calibration.ece <= 0.1 },
    D2_outcome: { nominal: n.difference.cost, misspecified, pass: n.difference.cost.hi < 0 && misspecified.every((m) => m.ratio <= 1.05) },
    D3_nagging: { nominal: n.difference.wrongInterventions, pass: n.difference.wrongInterventions.hi < 0 },
    D4_rules: { note: '见单元测试 tests/decision-engine-v2.test.ts 与 tests/local-adaptive-decision.test.ts（CI）', pass: null },
  }
  const out = round({ plan: plan.id, split: 'test', label: 'SIMULATION', params: USER_STATE_PARAMS, policy: USER_STATE_POLICY, gates, results, seconds: (Date.now() - started) / 1000 })
  for (const [k, r] of Object.entries(results)) {
    console.log(k.padEnd(8), 'v1', r.v1.cost, 'v2', r.v2.cost, 'Δcost', fmt(r.difference.cost), 'Δwrong', fmt(r.difference.wrongInterventions), 'Δissue', fmt(r.difference.issueSeconds), 'ECE', r.calibration.ece)
  }
  console.log(JSON.stringify(round(gates), null, 1))
  if (write) writeFileSync(resolve(root, 'docs/adaptive-training/decision-v2-test.json'), JSON.stringify(out, null, 1) + '\n')
} else throw new Error(`unknown split ${split}`)
