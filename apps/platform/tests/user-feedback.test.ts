import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { LocalAdaptiveDecisionEngine, PRODUCT_USER_FEEDBACK, SIGNAL_TTL_MS } from '../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine'
import { UserStateFilter } from '../src/features/adaptiveTraining/userStateModel'
import { FEEDBACK_HANDLING } from '../src/features/adaptiveTraining/feedbackSettings'
import { NORMAL_INPUT } from '../src/features/adaptiveTraining/scenarios'
import { replayLocalScenario, LOCAL_EXPECTATIONS } from '../src/features/adaptiveTraining/localScenarioReplay'
import type { TrainingDecisionInput } from '../src/features/adaptiveTraining/protocol'
import { simulateSession, simulateUser, VARIANTS, PRESS_VARIANTS } from '../scripts/adaptive-training/sim/simulator.mjs'

const repeated: TrainingDecisionInput = {
  ...NORMAL_INPUT, score: 58, errors: [{ code: 'DEPTH_INSUFFICIENT', severity: 0.4 }], consecutiveErrors: 2,
  feedbackResponse: 'not_corrected', history: { ...NORMAL_INPUT.history, activeSeconds: 60 },
}
const feedback = { handling: 'model' as const, strength: 10 }

function run(engine: LocalAdaptiveDecisionEngine, seconds: number, taps: Record<number, 'confused' | 'tired'> = {}, input = repeated) {
  const out = []
  for (let t = 0; t <= seconds; t += 1) {
    if (taps[t]) engine.signal(taps[t], t * 1000)
    out.push(engine.decide(input, t * 1000))
  }
  return out
}

describe('一键反馈 · 证据', () => {
  const issueBelief = () => {
    const f = new UserStateFilter()
    f.startIssue()
    for (let t = 0; t < 4; t += 1) f.step({ issuePresent: true, scoreLow: null, slowReps: null, corrected: false, prompts: 0, applied: 'CONTINUE_STANDARD', appliedSeconds: 0, dt: 1 }, 60)
    return f
  }
  it('没看懂 under regular feedback raises both cue and skill needs by the same factor', () => {
    const f = issueBelief()
    const before = { ...f.state }
    f.signal('confused', 'CONTINUE_STANDARD', 10)
    expect(f.state.CUE / f.state.SKILL).toBeCloseTo(before.CUE / before.SKILL, 9)
    expect(f.state.CUE / f.state.TRANSIENT).toBeCloseTo(10 * before.CUE / before.TRANSIENT, 6)
  })
  it('没看懂 after a switched cue points to decomposition', () => {
    const f = issueBelief()
    const before = { ...f.state }
    f.signal('confused', 'SWITCH_CUE', 10)
    expect(f.state.SKILL / f.state.CUE).toBeCloseTo(10 * before.SKILL / before.CUE, 6)
  })
  it('累了 points to fatigue only', () => {
    const f = issueBelief()
    const before = { ...f.state }
    f.signal('tired', 'CONTINUE_STANDARD', 10)
    expect(f.state.FATIGUE / f.state.CUE).toBeCloseTo(10 * before.FATIGUE / before.CUE, 6)
    expect(f.state.CUE / f.state.SKILL).toBeCloseTo(before.CUE / before.SKILL, 9)
  })
})

describe('一键反馈 · 引擎', () => {
  it('without the feedback option a tap does nothing', () => {
    const a = run(new LocalAdaptiveDecisionEngine({ engine: 'v2' }), 30).map(d => d.strategy)
    const b = run(new LocalAdaptiveDecisionEngine({ engine: 'v2' }), 30, { 6: 'confused', 12: 'tired' }).map(d => d.strategy)
    expect(b).toEqual(a)
  })
  it('only v2 responds; v1 and shadow ignore taps', () => {
    for (const engine of ['v1', 'v2-shadow'] as const) {
      const a = run(new LocalAdaptiveDecisionEngine({ engine }), 30).map(d => d.strategy)
      const b = run(new LocalAdaptiveDecisionEngine({ engine, feedback }), 30, { 6: 'confused' }).map(d => d.strategy)
      expect(b).toEqual(a)
    }
  })
  it('没看懂 during regular feedback gets help at once, kept for the hold time', () => {
    const d = run(new LocalAdaptiveDecisionEngine({ engine: 'v2', feedback }), 14, { 6: 'confused' })
    expect(d[5].strategy).toBe('CONTINUE_STANDARD')
    expect(['SWITCH_CUE', 'SHOW_DECOMPOSITION']).toContain(d[6].strategy)
    expect(d[6].local?.selection).toBe('user')
    expect(d[6].local?.reasons[0]).toMatch(/^你点了“没看懂”/)
    for (let t = 7; t <= 13; t += 1) expect(d[t].strategy).toBe(d[6].strategy)
  })
  it('没看懂 after a switched cue gives decomposition', () => {
    const d = run(new LocalAdaptiveDecisionEngine({ engine: 'v2', feedback }), 13, { 12: 'confused' })
    expect(d[11].strategy).toBe('SWITCH_CUE')
    expect(d[12].strategy).toBe('SHOW_DECOMPOSITION')
    expect(d[12].local?.reasons[0]).toContain('改成分解步骤')
  })
  it('escalate follows regular → cue → decomposition', () => {
    const d = run(new LocalAdaptiveDecisionEngine({ engine: 'v2', feedback: { handling: 'escalate', strength: 1 } }), 30, { 5: 'confused', 20: 'confused' })
    expect(d[5].strategy).toBe('SWITCH_CUE')
    expect(['SHOW_DECOMPOSITION']).toContain(d[20].strategy)
  })
  it('a tap waits at most SIGNAL_TTL_MS for a confirmed problem', () => {
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', feedback })
    const calm = { ...NORMAL_INPUT, history: { ...NORMAL_INPUT.history, activeSeconds: 60 } }
    for (let t = 0; t < 10; t += 1) engine.decide(calm, t * 1000)
    engine.signal('confused', 10000)
    const later = SIGNAL_TTL_MS / 1000 + 2
    for (let t = 10; t < 10 + later; t += 1) engine.decide(calm, t * 1000)
    const after = [] as string[]
    for (let t = 10 + later; t < 20 + later; t += 1) after.push(engine.decide(repeated, t * 1000).local?.selection ?? '')
    expect(after).not.toContain('user')
  })
  it('a tap never overrides a safety fallback and never becomes a rest', () => {
    const patches: Partial<TrainingDecisionInput>[] = [{ poseValid: false }, { poseReliability: 0.4 }, { score: null }, { trainingState: 'PAUSED' },
      { completion: 1 }, { errors: [{ code: 'KNEE_VALGUS', severity: 0.2 }] }, { errors: [{ code: 'TORSO_LEAN', severity: 0.9 }] }]
    for (const patch of patches) {
      const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', feedback })
      run(engine, 19)
      engine.signal('confused', 20000)
      const r = engine.decide({ ...repeated, ...patch }, 20001)
      expect(r.strategy).toBe('CONTINUE_STANDARD')
      expect(r.safetyFallback).toBe(true)
    }
    const tired = { ...repeated, consecutiveErrors: 8, history: { ...repeated.history, activeSeconds: 400 } }
    const taps = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [4 * i + 2, 'confused' as const]))
    const d = run(new LocalAdaptiveDecisionEngine({ engine: 'v2', feedback }), 60, taps, tired)
    expect(d.filter(x => x.local?.selection === 'user' && x.strategy === 'SUGGEST_PAUSE')).toHaveLength(0)
  })
  it('with feedback on and no taps the 25 retained scenarios are unchanged', () => {
    for (const id of Object.keys(LOCAL_EXPECTATIONS)) {
      const a = replayLocalScenario(id, { engine: 'v2' }).decisions.map(d => d.strategy)
      const b = replayLocalScenario(id, { engine: 'v2', feedback }).decisions.map(d => d.strategy)
      expect(b, id).toEqual(a)
    }
  })
})

describe('一键反馈 · 模拟器', () => {
  it('people who never tap get exactly the same session', () => {
    for (const seed of [1, 2, 3]) {
      const a = simulateSession(seed, VARIANTS.nominal, { engine: 'v2' })
      const b = simulateSession(seed, VARIANTS.nominal, { engine: 'v2', feedback })
      expect(b.timeline).toBe(a.timeline)
    }
    // share 0 = nobody is a tapper
    const users = [11, 12].map(p => [simulateUser(p, VARIANTS.nominal, { sessions: 2, policy: 'personal', strength: 2, press: PRESS_VARIANTS.none }),
      simulateUser(p, VARIANTS.nominal, { sessions: 2, policy: 'personal', strength: 2, press: PRESS_VARIANTS.none, feedback })])
    for (const [a, b] of users) expect(b.sessions.map(s => s.timeline)).toEqual(a.sessions.map(s => s.timeline))
  })
  it('a 累了 tap pauses the session', () => {
    const always = { ...PRESS_VARIANTS.nominal, tiredFalse: 1, refractory: 1000 }
    const s = simulateSession(5, VARIANTS.nominal, { engine: 'v2', feedback }, undefined, always)
    expect(s.presses.tired).toBe(1)
    expect(s.userPauses).toBe(1)
  })
})

describe('一键反馈 · 上线规则', () => {
  const doc = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '../docs/adaptive-training', name), 'utf8'))
  it('the product uses the dev-chosen handling and ships only if the one-time test passed every gate', () => {
    const dev = doc('feedback-dev.json'), test = doc('feedback-test.json')
    expect(FEEDBACK_HANDLING).toEqual(dev.chosen)
    expect(test.gates.handling).toEqual(dev.chosen)
    expect(PRODUCT_USER_FEEDBACK).toBe(test.gates.ship)
    expect(test.label).toBe('SIMULATION')
  })
})
