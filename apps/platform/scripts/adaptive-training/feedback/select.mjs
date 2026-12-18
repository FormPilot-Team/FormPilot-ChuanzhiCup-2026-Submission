// 一键反馈 · 开发集选择（SIMULATION，不联网）。计划见 docs/adaptive-training/feedback-plan.json。
//   node --experimental-transform-types scripts/adaptive-training/feedback/select.mjs [--write]
import { writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VARIANTS, PRESS_VARIANTS } from '../sim/simulator.mjs'
import { range, run, compare, ratio, fatigue, summarizeUsers } from './common.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const plan = JSON.parse((await import('node:fs')).readFileSync(resolve(root, 'docs/adaptive-training/feedback-plan.json'), 'utf8'))
const persons = range(80000, 200)
const base = run(persons, VARIANTS.nominal, 0.8, PRESS_VARIANTS.nominal)
const baseNoisy = run(persons, VARIANTS.nominal, 0.8, PRESS_VARIANTS.noisy)
const baseFatigue = fatigue(base)
console.log('baseline', summarizeUsers(base).perPersonCost, 'fatigue', JSON.stringify(baseFatigue))
const candidates = []
for (const fb of plan.candidates) {
  const r = run(persons, VARIANTS.nominal, 0.8, PRESS_VARIANTS.nominal, fb)
  const rn = run(persons, VARIANTS.nominal, 0.8, PRESS_VARIANTS.noisy, fb)
  const f = fatigue(r)
  const c = { ...fb, nominal: { cost: summarizeUsers(r).perPersonCost, vsBase: compare(r, base), ece: summarizeUsers(r).ece }, noisy: { ratio: ratio(rn, baseNoisy), vsBase: compare(rn, baseNoisy) }, fatigue: f }
  c.eligible = c.noisy.ratio <= 1.05 && f.rested >= baseFatigue.rested
  candidates.push(c)
  console.log(' ', fb.handling, fb.strength, 'Δ', JSON.stringify(c.nominal.vsBase), 'noisy ratio', c.noisy.ratio, 'rested', f.rested, 'eligible', c.eligible)
}
const ok = candidates.filter((c) => c.eligible)
const best = ok.length ? ok.reduce((a, b) => b.nominal.vsBase.mean < a.nominal.vsBase.mean ? b : a) : null
const chosen = best ? { handling: best.handling, strength: best.strength } : null
console.log('chosen', JSON.stringify(chosen))
if (process.argv.includes('--write')) {
  writeFileSync(resolve(root, 'docs/adaptive-training/feedback-dev.json'), JSON.stringify({ plan: plan.id, split: 'dev', label: 'SIMULATION',
    persons: [80000, 80199], baseline: { cost: summarizeUsers(base).perPersonCost, noisyCost: summarizeUsers(baseNoisy).perPersonCost, fatigue: baseFatigue }, candidates, chosen }, null, 1) + '\n')
  writeFileSync(resolve(root, 'src/features/adaptiveTraining/feedbackSettings.ts'),
    `import type { FeedbackHandling } from './LocalAdaptiveDecisionEngine'\n\n/** 一键反馈：开发集选定的处理方式与证据强度${chosen === null ? '；没有合格候选，产品不显示按钮' : ''}。由 scripts/adaptive-training/feedback/select.mjs 生成。 */\nexport const FEEDBACK_HANDLING: { handling: FeedbackHandling; strength: number } | null = ${JSON.stringify(chosen)}\n`)
  console.log('written feedback-dev.json and feedbackSettings.ts')
}
