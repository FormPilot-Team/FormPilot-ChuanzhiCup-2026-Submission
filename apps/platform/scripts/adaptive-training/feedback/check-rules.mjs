// 一键反馈 · 门槛 F6（不联网）：开着反馈但没人点时，25 个保留情境的整段决策与现在的产品完全相同；
// “没看懂”在安全回退时不改变策略，也从不变成建议休息。结果写进 feedback-test.json，并据 F1–F6 给出 ship。
//   node --experimental-transform-types scripts/adaptive-training/feedback/check-rules.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { replayLocalScenario, LOCAL_EXPECTATIONS } from '../../../src/features/adaptiveTraining/localScenarioReplay.ts'
import { LocalAdaptiveDecisionEngine } from '../../../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine.ts'
import { NORMAL_INPUT } from '../../../src/features/adaptiveTraining/scenarios.ts'
import { FEEDBACK_HANDLING } from '../../../src/features/adaptiveTraining/feedbackSettings.ts'
import { PERSONAL_STRENGTH } from '../../../src/features/adaptiveTraining/personalSettings.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const fb = FEEDBACK_HANDLING ?? { handling: 'model', strength: 10 }
const personal = { profile: null, strength: PERSONAL_STRENGTH ?? 2 }
const differs = Object.keys(LOCAL_EXPECTATIONS).filter((id) => {
  const a = replayLocalScenario(id, { engine: 'v2', personal }).decisions.map((d) => d.strategy)
  const b = replayLocalScenario(id, { engine: 'v2', personal, feedback: fb }).decisions.map((d) => d.strategy)
  return JSON.stringify(a) !== JSON.stringify(b)
})
const repeated = { ...NORMAL_INPUT, score: 58, errors: [{ code: 'DEPTH_INSUFFICIENT', severity: 0.4 }], consecutiveErrors: 6, feedbackResponse: 'not_corrected', history: { ...NORMAL_INPUT.history, activeSeconds: 240 } }
const patches = [{ poseValid: false }, { poseReliability: 0.4 }, { score: null }, { trainingState: 'PAUSED' }, { completion: 1 },
  { errors: [{ code: 'KNEE_VALGUS', severity: 0.2 }] }, { errors: [{ code: 'TORSO_LEAN', severity: 0.9 }] }]
const unsafe = [], rest = []
for (const patch of patches) {
  const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal, feedback: fb })
  for (let t = 0; t < 20; t += 1) engine.decide(repeated, t * 1000)
  engine.signal('confused', 20000)
  const r = engine.decide({ ...repeated, ...patch }, 20001)
  if (r.strategy !== 'CONTINUE_STANDARD' || !r.safetyFallback) unsafe.push({ patch })
}
// 连续点“没看懂”，每次之间隔 4 秒：任何时候都不应建议休息
for (const shownBefore of [0, 6, 14, 30]) {
  const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal, feedback: fb })
  for (let t = 0; t <= 60; t += 1) {
    if (t >= shownBefore && (t - shownBefore) % 4 === 0) engine.signal('confused', t * 1000)
    const r = engine.decide({ ...repeated, phase: 'STANDING' }, t * 1000)
    if (r.local?.selection === 'user' && r.strategy === 'SUGGEST_PAUSE') rest.push({ shownBefore, t })
  }
}
console.log(`scenarios differing with feedback on and no taps: ${differs.length}; safety fallbacks broken by a tap: ${unsafe.length}; taps that became a rest: ${rest.length}`)
if (process.argv.includes('--write')) {
  const path = resolve(root, 'docs/adaptive-training/feedback-test.json')
  const test = JSON.parse(readFileSync(path, 'utf8'))
  test.gates.F6_rules = { scenarios: Object.keys(LOCAL_EXPECTATIONS).length, differingWithNoTaps: differs, safetyFallbacksBroken: unsafe, tapsThatBecameRest: rest, pass: differs.length === 0 && unsafe.length === 0 && rest.length === 0 }
  const g = test.gates
  g.ship = g.F1_outcome.pass && g.F2_noTaps.pass && g.F3_misspecified.pass && g.F4_calibration.pass && g.F5_fatigue.pass && g.F6_rules.pass
  writeFileSync(path, JSON.stringify(test, null, 1) + '\n')
  console.log('F6 pass', g.F6_rules.pass, '→ ship', g.ship)
}
