// 因人而异 · 开发集选择（SIMULATION，不联网）。计划见 docs/adaptive-training/personal-plan.json。
//   node --experimental-transform-types scripts/adaptive-training/personal/select.mjs [--write]
import { writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VARIANTS } from '../sim/simulator.mjs'
import { range, runPolicy, compare, summarizeUsers } from './common.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const hetero = range(60000, 200), typical = range(61000, 200)
const v2H = runPolicy(hetero, VARIANTS.nominal, 0.8, 'v2'), v2T = runPolicy(typical, VARIANTS.nominal, 0, 'v2')
const v2HCost = summarizeUsers(v2H).perPersonCost, v2TCost = summarizeUsers(v2T).perPersonCost
console.log('v2 heterogeneous', v2HCost, 'typical', v2TCost)
const candidates = []
for (const strength of [2, 4, 8, 16]) {
  const h = runPolicy(hetero, VARIANTS.nominal, 0.8, 'personal', strength), t = runPolicy(typical, VARIANTS.nominal, 0, 'personal', strength)
  const sh = summarizeUsers(h), st = summarizeUsers(t)
  const typicalRatio = +(st.perPersonCost / v2TCost).toFixed(4)
  candidates.push({ strength, heterogeneous: { cost: sh.perPersonCost, vsV2: compare(h, v2H), ece: sh.ece }, typical: { cost: st.perPersonCost, ratio: typicalRatio, vsV2: compare(t, v2T) }, eligible: typicalRatio <= 1.02 })
  console.log('  strength', strength, 'hetero', sh.perPersonCost, 'typical ratio', typicalRatio)
}
const ok = candidates.filter((c) => c.eligible && c.heterogeneous.cost < v2HCost)
const chosen = ok.length ? ok.reduce((a, b) => b.heterogeneous.cost < a.heterogeneous.cost ? b : a).strength : null
console.log('chosen strength', chosen)
if (process.argv.includes('--write')) {
  writeFileSync(resolve(root, 'docs/adaptive-training/personal-dev.json'), JSON.stringify({ plan: 'formpilot-personal-decision-plan-v1', split: 'dev', label: 'SIMULATION',
    persons: { heterogeneous: [60000, 60199], typical: [61000, 61199] }, v2: { heterogeneous: v2HCost, typical: v2TCost }, candidates, chosenStrength: chosen }, null, 1) + '\n')
  writeFileSync(resolve(root, 'src/features/adaptiveTraining/personalSettings.ts'),
    `/** 因人而异：开发集选定的先验强度（全体先验相当于多少段问题记录）${chosen === null ? '；没有合格候选，产品不个人化' : ''}。由 scripts/adaptive-training/personal/select.mjs 生成。 */\nexport const PERSONAL_STRENGTH: number | null = ${chosen}\n`)
  console.log('written personal-dev.json and personalSettings.ts')
}
