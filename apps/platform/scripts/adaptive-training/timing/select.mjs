// 疲劳时间因人而异 · 开发集选择（SIMULATION，不联网）。计划见 docs/adaptive-training/timing-plan.json。
//   node --experimental-transform-types scripts/adaptive-training/timing/select.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VARIANTS, PRESS_VARIANTS } from '../sim/simulator.mjs'
import { range, run, compare, ratio, fatigue, summarizeUsers } from './common.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const plan = JSON.parse(readFileSync(resolve(root, 'docs/adaptive-training/timing-plan.json'), 'utf8'))
const persons = range(86000, 200)
const base = run(persons, VARIANTS.nominal, { press: PRESS_VARIANTS.nominal })
const baseNoisy = run(persons, VARIANTS.nominal, { press: PRESS_VARIANTS.noisy })
console.log('baseline', summarizeUsers(base).perPersonCost, 'fatigue', JSON.stringify(fatigue(base)))
const candidates = []
for (const timing of plan.candidates) {
  const r = run(persons, VARIANTS.nominal, { press: PRESS_VARIANTS.nominal, timing })
  const rn = run(persons, VARIANTS.nominal, { press: PRESS_VARIANTS.noisy, timing })
  const c = { ...timing, nominal: { cost: summarizeUsers(r).perPersonCost, vsBase: compare(r, base) }, noisy: { ratio: ratio(rn, baseNoisy) }, fatigue: fatigue(r) }
  c.eligible = c.noisy.ratio <= 1.05
  candidates.push(c)
  console.log(' ', JSON.stringify(timing), 'Δ', JSON.stringify(c.nominal.vsBase), 'noisy ratio', c.noisy.ratio, 'eligible', c.eligible)
}
const ok = candidates.filter((c) => c.eligible)
const best = ok.length ? ok.reduce((a, b) => b.nominal.vsBase.mean < a.nominal.vsBase.mean ? b : a) : null
const chosen = best ? { strength: best.strength, guard: best.guard } : null
console.log('chosen', JSON.stringify(chosen))
if (process.argv.includes('--write')) {
  writeFileSync(resolve(root, 'docs/adaptive-training/timing-dev.json'), JSON.stringify({ plan: plan.id, split: 'dev', label: 'SIMULATION',
    persons: [86000, 86199], baseline: { cost: summarizeUsers(base).perPersonCost, noisyCost: summarizeUsers(baseNoisy).perPersonCost, fatigue: fatigue(base) }, candidates, chosen }, null, 1) + '\n')
  writeFileSync(resolve(root, 'src/features/adaptiveTraining/fatigueTimingSettings.ts'),
    `import type { FatigueTiming } from './personalProfile'\n\n/** 疲劳时间因人而异：开发集选定的方式${chosen === null ? '；没有合格候选' : ''}。由 scripts/adaptive-training/timing/select.mjs 生成；是否上线看 PRODUCT_PERSONAL_FATIGUE。 */\nexport const FATIGUE_TIMING: FatigueTiming | null = ${JSON.stringify(chosen)}\n`)
  console.log('written timing-dev.json and fatigueTimingSettings.ts')
}
