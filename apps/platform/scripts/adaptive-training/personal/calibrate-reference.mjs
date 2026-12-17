// 因人而异 · 计数参考比例（SIMULATION，不联网）：典型的人（问题比例 = 全体，spread 0）用 v2 练 8 次，
// 引擎把问题段计成三类的比例。校准种子：人 50000–50199（训练种子 = 人 × 16 + k），不与开发 / 测试重叠。
//   node --experimental-transform-types scripts/adaptive-training/personal/calibrate-reference.mjs [--write]
import { writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { simulateUser, VARIANTS } from '../sim/simulator.mjs'
import { estimatePersonalShares } from '../../../src/features/adaptiveTraining/userStateModel.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
// 典型的人的全部问题段合在一起，用与产品相同的估计（EM，不加先验）得出“典型的人被计成三类的比例”
const episodes = []
for (let u = 50000; u < 50200; u += 1) {
  for (const run of simulateUser(u, VARIANTS.nominal, { spread: 0, policy: 'v2' }).sessions) episodes.push(...run.personalEvidence.episodes)
}
const shares = estimatePersonalShares(episodes, 0, { TRANSIENT: 1 / 3, CUE: 1 / 3, SKILL: 1 / 3 })
const ref = { TRANSIENT: +shares.TRANSIENT.toFixed(4), CUE: +shares.CUE.toFixed(4), SKILL: +shares.SKILL.toFixed(4) }
const n = episodes.reduce((a, e) => a + e[3], 0)
console.log('episodes', n.toFixed(1), 'reference', JSON.stringify(ref))
if (process.argv.includes('--write')) {
  writeFileSync(resolve(root, 'src/features/adaptiveTraining/personalReference.ts'),
    `/** 典型的人被计成三类问题段的比例：校准种子（人 50000–50199，各练 8 次，共 ${n.toFixed(0)} 段，EM 估计），由 scripts/adaptive-training/personal/calibrate-reference.mjs 生成。 */\nexport const PERSONAL_COUNT_REFERENCE = { TRANSIENT: ${ref.TRANSIENT}, CUE: ${ref.CUE}, SKILL: ${ref.SKILL} } as const\n`)
  console.log('written personalReference.ts')
}
