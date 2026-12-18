// 疲劳时间因人而异 · 校准“典型的人点‘累了’时已练的秒数”（几何平均）。SIMULATION，不联网。
// 校准人 50000–50199：问题比例与疲劳时间都与全体相同（spread 0、fatigueSpread 0），一半人会点，现在的产品配置，各练 8 次。
//   node --experimental-transform-types scripts/adaptive-training/timing/calibrate-reference.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VARIANTS, PRESS_VARIANTS } from '../sim/simulator.mjs'
import { range, run } from './common.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const users = run(range(50000, 200), VARIANTS.nominal, { spread: 0, fatigueSpread: 0, press: PRESS_VARIANTS.nominal })
const taps = users.flatMap((u) => u.sessions.flatMap((s) => s.personalEvidence?.tired ?? [])).filter((t) => t >= 1)
const geo = Math.exp(taps.reduce((a, t) => a + Math.log(t), 0) / taps.length)
const reference = Math.round(geo)
console.log(`taps ${taps.length} from ${users.filter((u) => u.presser).length} tappers; geometric mean ${geo.toFixed(1)} s → ${reference}`)
if (process.argv.includes('--write')) {
  const path = resolve(root, 'src/features/adaptiveTraining/personalReference.ts')
  const src = readFileSync(path, 'utf8').replace(/\/\*\* 典型的人点“累了”[^\n]*\n export const PERSONAL_TIRED_REFERENCE_SECONDS = \d+/, '')
  const kept = src.split('\n').filter((l) => !l.includes('PERSONAL_TIRED_REFERENCE_SECONDS') && !l.includes('典型的人点“累了”')).join('\n').trimEnd()
  writeFileSync(path, `${kept}\n/** 典型的人点“累了”时已有效训练的秒数（几何平均）：校准人 50000–50199（各练 8 次，共 ${taps.length} 次点击），由 scripts/adaptive-training/timing/calibrate-reference.mjs 生成。 */\nexport const PERSONAL_TIRED_REFERENCE_SECONDS = ${reference}\n`)
  console.log('written personalReference.ts')
}
