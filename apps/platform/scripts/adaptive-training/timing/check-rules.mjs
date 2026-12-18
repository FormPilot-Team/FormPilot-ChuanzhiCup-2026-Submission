// 疲劳时间因人而异 · 门槛 T6（不联网）：没有点击记录时 25 个保留情境不变；建议休息从不早于 60 秒、规则从不高于 180 秒。
// 结果写进 timing-test.json，并据 T1–T6 给出 ship。
//   node --experimental-transform-types scripts/adaptive-training/timing/check-rules.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { replayLocalScenario, LOCAL_EXPECTATIONS } from '../../../src/features/adaptiveTraining/localScenarioReplay.ts'
import { LocalAdaptiveDecisionEngine } from '../../../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine.ts'
import { NORMAL_INPUT } from '../../../src/features/adaptiveTraining/scenarios.ts'
import { personalFatigue } from '../../../src/features/adaptiveTraining/personalProfile.ts'
import { FATIGUE_TIMING } from '../../../src/features/adaptiveTraining/fatigueTimingSettings.ts'
import { BASE } from './common.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const timing = FATIGUE_TIMING ?? { strength: 1, guard: true }
const empty = { version: 1, episodes: [], sessions: 1, updatedAt: '2026-12-18T00:00:00.000Z' }
const differs = Object.keys(LOCAL_EXPECTATIONS).filter((id) => {
  const a = replayLocalScenario(id, { engine: 'v2', personal: { profile: empty, strength: BASE.strength }, feedback: BASE.feedback }).decisions.map((d) => d.strategy)
  const b = replayLocalScenario(id, { engine: 'v2', personal: { profile: empty, strength: BASE.strength, timing }, feedback: BASE.feedback }).decisions.map((d) => d.strategy)
  return JSON.stringify(a) !== JSON.stringify(b)
})
const bounds = []
for (const taps of [[1], [10, 12, 15], [40], [400, 500], [86400]]) {
  const t = personalFatigue({ ...empty, tired: taps }, { ...timing, guard: true })
  if (t.restFromSeconds < 60 || t.restFromSeconds > 180) bounds.push({ taps, restFrom: t.restFromSeconds })
}
// 很早就点“累了”的人：60 秒前不会建议休息
const early = { ...empty, tired: Array.from({ length: 30 }, () => 5) }
const tooEarly = []
const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal: { profile: early, strength: BASE.strength, timing: { ...timing, guard: true } } })
const input = (t) => ({ ...NORMAL_INPUT, score: 58, errors: [{ code: 'DEPTH_INSUFFICIENT', severity: 0.4 }], consecutiveErrors: 8, feedbackResponse: 'not_corrected', history: { ...NORMAL_INPUT.history, activeSeconds: t } })
for (let t = 0; t < 60; t += 1) if (engine.decide(input(t), t * 1000).strategy === 'SUGGEST_PAUSE') tooEarly.push(t)
console.log(`scenarios differing with no tap times: ${differs.length}; rest rule out of 60-180 s: ${bounds.length}; rests before 60 s: ${tooEarly.length}`)
if (process.argv.includes('--write')) {
  const path = resolve(root, 'docs/adaptive-training/timing-test.json')
  const test = JSON.parse(readFileSync(path, 'utf8'))
  test.gates.T6_rules = { scenarios: Object.keys(LOCAL_EXPECTATIONS).length, differingWithNoTapTimes: differs, restRuleOutOfBounds: bounds, restsBefore60s: tooEarly, pass: !differs.length && !bounds.length && !tooEarly.length }
  const g = test.gates
  g.ship = g.T1_outcome.pass && g.T2_noTaps.pass && g.T3_misspecified.pass && g.T4_calibration.pass && g.T5_fatigue.pass && g.T6_rules.pass
  writeFileSync(path, JSON.stringify(test, null, 1) + '\n')
  console.log('T6 pass', g.T6_rules.pass, '→ ship', g.ship)
}
