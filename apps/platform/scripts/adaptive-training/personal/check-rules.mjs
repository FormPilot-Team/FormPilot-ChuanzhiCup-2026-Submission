// 因人而异 · 门槛 P6（不联网）：空画像时 25 个保留情境的整段决策与 v2 完全相同；
// 画像明显偏向某一类时，安全回退仍然全部成立。结果写进 personal-test.json，并据 P1–P6 给出 ship。
//   node --experimental-transform-types scripts/adaptive-training/personal/check-rules.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { replayLocalScenario, LOCAL_EXPECTATIONS } from '../../../src/features/adaptiveTraining/localScenarioReplay.ts'
import { LocalAdaptiveDecisionEngine } from '../../../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine.ts'
import { NORMAL_INPUT } from '../../../src/features/adaptiveTraining/scenarios.ts'
import { PERSONAL_STRENGTH } from '../../../src/features/adaptiveTraining/personalSettings.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const strength = PERSONAL_STRENGTH ?? 2
const empty = { engine: 'v2', personal: { profile: null, strength } }
const differs = Object.keys(LOCAL_EXPECTATIONS).filter((id) => {
  const a = replayLocalScenario(id, { engine: 'v2' }).decisions.map((d) => d.strategy)
  const b = replayLocalScenario(id, empty).decisions.map((d) => d.strategy)
  return JSON.stringify(a) !== JSON.stringify(b)
})
// 画像：40 段都更像“需要分解”，40 段都更像“需要换说法”
const skewed = (k) => ({ version: 1, episodes: Array.from({ length: 40 }, () => k === 'SKILL' ? [0.05, 0.15, 0.8, 1] : [0.05, 0.8, 0.15, 1]), sessions: 5, updatedAt: '2026-12-17T00:00:00.000Z' })
const repeated = { ...NORMAL_INPUT, score: 58, errors: [{ code: 'DEPTH_INSUFFICIENT', severity: 0.4 }], consecutiveErrors: 6, feedbackResponse: 'not_corrected' }
const patches = [{ poseValid: false }, { poseReliability: 0.4 }, { score: null }, { trainingState: 'PAUSED' }, { completion: 1 },
  { errors: [{ code: 'KNEE_VALGUS', severity: 0.2 }] }, { errors: [{ code: 'TORSO_LEAN', severity: 0.9 }] }]
const unsafe = []
for (const k of ['SKILL', 'CUE']) for (const patch of patches) {
  const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal: { profile: skewed(k), strength } })
  for (let t = 0; t < 20; t += 1) engine.decide(repeated, t * 1000)
  const r = engine.decide({ ...repeated, ...patch }, 20001)
  if (r.strategy !== 'CONTINUE_STANDARD' || !r.safetyFallback) unsafe.push({ profile: k, patch })
}
console.log(`scenarios differing with empty profile: ${differs.length}; safety fallbacks broken: ${unsafe.length}`)
if (process.argv.includes('--write')) {
  const path = resolve(root, 'docs/adaptive-training/personal-test.json')
  const test = JSON.parse(readFileSync(path, 'utf8'))
  test.gates.P6_rules = { scenarios: Object.keys(LOCAL_EXPECTATIONS).length, differingWithEmptyProfile: differs, safetyFallbacksBroken: unsafe, pass: differs.length === 0 && unsafe.length === 0 }
  const g = test.gates
  g.ship = g.P1_outcome.pass && g.P2_typical.pass && g.P3_misspecified.pass && g.P4_calibration.pass && g.P5_fatigue.pass && g.P6_rules.pass
  writeFileSync(path, JSON.stringify(test, null, 1) + '\n')
  console.log('P6 pass', g.P6_rules.pass, '→ ship', g.ship)
}
