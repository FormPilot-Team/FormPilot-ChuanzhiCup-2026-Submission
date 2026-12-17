import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { LocalAdaptiveDecisionEngine, PRODUCT_LOCAL_ENGINE, USER_STATE_POLICY } from '../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine'
import { replayLocalScenario, LOCAL_EXPECTATIONS } from '../src/features/adaptiveTraining/localScenarioReplay'
import { NORMAL_INPUT } from '../src/features/adaptiveTraining/scenarios'
import { STRATEGIES, type TrainingDecisionInput } from '../src/features/adaptiveTraining/protocol'
import { USER_STATE_PARAMS, USER_STATES, UserStateFilter } from '../src/features/adaptiveTraining/userStateModel'
import { simulateSession, NOMINAL } from '../scripts/adaptive-training/sim/simulator.mjs'

const repeated: TrainingDecisionInput = { ...NORMAL_INPUT, score: 58, errors: [{ code: 'DEPTH_INSUFFICIENT', severity: .4 }], consecutiveErrors: 3, feedbackResponse: 'not_corrected' }
const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0)
const step = (filter: UserStateFilter, patch: Partial<Parameters<UserStateFilter['step']>[0]> = {}, active = 60) =>
  filter.step({ issuePresent: true, scoreLow: null, slowReps: null, corrected: false, prompts: 0, applied: 'CONTINUE_STANDARD', appliedSeconds: 0, dt: 1, ...patch }, active)

describe('decision engine v2 · user-state filter', () => {
  it('keeps a proper distribution and maps states to strategies', () => {
    const filter = new UserStateFilter()
    for (let t = 0; t < 30; t++) step(filter)
    expect(sum(filter.state)).toBeCloseTo(1, 9)
    const p = filter.strategyProbabilities()
    expect(Object.keys(p)).toEqual([...STRATEGIES])
    expect(sum(p)).toBeCloseTo(1, 9)
    for (const s of USER_STATES) expect(filter.state[s]).toBeGreaterThanOrEqual(0)
  })
  it('a short blip stays “continue”, a persistent issue needs help', () => {
    const filter = new UserStateFilter()
    step(filter)
    expect(filter.strategyProbabilities().CONTINUE_STANDARD).toBeGreaterThan(.5)
    for (let t = 0; t < 20; t++) step(filter)
    expect(1 - filter.strategyProbabilities().CONTINUE_STANDARD).toBeGreaterThan(USER_STATE_POLICY.interveneAbove)
  })
  it('a cue that does not work shifts belief from “cue” to “skill”', () => {
    const filter = new UserStateFilter()
    for (let t = 0; t < 12; t++) step(filter)
    const before = filter.strategyProbabilities()
    for (let t = 0; t < 12; t++) step(filter, { applied: 'SWITCH_CUE', appliedSeconds: 2 + t })
    const after = filter.strategyProbabilities()
    expect(after.SWITCH_CUE).toBeLessThan(before.SWITCH_CUE)
    expect(after.SHOW_DECOMPOSITION).toBeGreaterThan(before.SHOW_DECOMPOSITION)
  })
  it('only slower reps point to fatigue, and only late in training', () => {
    const early = new UserStateFilter(), late = new UserStateFilter(), slow = new UserStateFilter()
    for (let t = 0; t < 20; t++) { step(early, {}, 30); step(late, {}, 240); step(slow, { slowReps: true }, 240) }
    expect(early.state.FATIGUE).toBeLessThan(late.state.FATIGUE)
    expect(slow.state.FATIGUE).toBeGreaterThan(late.state.FATIGUE * 2)
  })
  it('the issue going away brings it back to “fine”, including after fatigue', () => {
    const filter = new UserStateFilter()
    for (let t = 0; t < 40; t++) step(filter, { slowReps: true }, 300)
    expect(filter.state.FATIGUE).toBeGreaterThan(.3)
    for (let t = 0; t < 15; t++) step(filter, { issuePresent: false }, 300)
    expect(filter.state.FINE).toBeGreaterThan(.9)
  })
  it('a long rest moves fatigue to fine', () => {
    const filter = new UserStateFilter()
    for (let t = 0; t < 40; t++) step(filter, { slowReps: true }, 300)
    const before = filter.state.FATIGUE
    filter.rested()
    expect(filter.state.FATIGUE).toBeLessThan(before * .3)
  })
  it('cold-start prompts count as history; parameters are frozen', () => {
    const fresh = new UserStateFilter(), warm = new UserStateFilter()
    fresh.startIssue(0, 60); warm.startIssue(4, 60)
    expect(warm.strategyProbabilities().CONTINUE_STANDARD).toBeLessThan(fresh.strategyProbabilities().CONTINUE_STANDARD)
    expect(Object.isFrozen(USER_STATE_PARAMS)).toBe(true)
  })
})

describe('decision engine v2 · engine', () => {
  it.each(Object.entries(LOCAL_EXPECTATIONS))('keeps the retained scenario expectation: %s → %s', (id, expected) => {
    expect(replayLocalScenario(id, { engine: 'v2' }).decision.strategy).toBe(expected)
  })
  it('reports probabilities, confidence and abstain like a choice answer', () => {
    const { decisions } = replayLocalScenario('decomposition', { engine: 'v2' })
    const model = decisions.at(-1)!.local!.model!
    expect(model.engine).toBe('user-state-v2')
    expect(model.mode).toBe('select')
    expect(sum(model.probabilities)).toBeCloseTo(1, 9)
    expect(model.confidence).toBeCloseTo(Math.max(...Object.values(model.probabilities)), 9)
    const occasional = replayLocalScenario('occasional', { engine: 'v2' }).decisions
    expect(occasional.every(d => d.strategy === 'CONTINUE_STANDARD')).toBe(true)
  })
  it('abstains in the uncertain zone instead of intervening', () => {
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2' })
    const input = { ...repeated, consecutiveErrors: 1 }
    const decisions = Array.from({ length: 12 }, (_, t) => engine.decide({ ...input, elapsedSeconds: 60 + t, history: { ...input.history, activeSeconds: 60 + t } }, t * 1000))
    const abstained = decisions.filter(d => d.local?.selection === 'abstain')
    expect(abstained.length).toBeGreaterThan(0)
    for (const d of abstained) { expect(d.strategy).toBe('CONTINUE_STANDARD'); expect(d.local!.model!.abstained).toBe(true) }
  })
  it('shadow mode decides exactly like v1 and only adds the estimate', () => {
    for (const id of Object.keys(LOCAL_EXPECTATIONS)) {
      const v1 = replayLocalScenario(id).decisions.map(d => d.strategy)
      const shadow = replayLocalScenario(id, { engine: 'v2-shadow' })
      expect(shadow.decisions.map(d => d.strategy)).toEqual(v1)
      const last = shadow.decisions.at(-1)!.local?.model
      if (last) expect(last.mode).toBe('shadow')
    }
    expect(replayLocalScenario('decomposition').decision.local!.model).toBeUndefined()
  })
  it.each([
    { poseValid: false }, { poseReliability: .4 }, { score: null }, { trainingState: 'PAUSED' },
    { completion: 1 }, { errors: [{ code: 'KNEE_VALGUS', severity: .2 }] }, { errors: [{ code: 'TORSO_LEAN', severity: .9 }] },
  ])('keeps every safety fallback for %j', patch => {
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2' })
    for (let t = 0; t < 20; t++) engine.decide({ ...repeated, consecutiveErrors: 6 }, t * 1000)
    const result = engine.decide({ ...repeated, ...patch } as TrainingDecisionInput, 20001)
    expect(result.strategy).toBe('CONTINUE_STANDARD')
    expect(result.safetyFallback).toBe(true)
  })
  it('never suggests rest outside the existing rest guard', () => {
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2' })
    const moving = { ...repeated, consecutiveErrors: 8, phase: 'DESCENDING' as const, elapsedSeconds: 400, history: { ...repeated.history, activeSeconds: 400 } }
    for (let t = 0; t < 80; t++) expect(engine.decide(moving, t * 1000).strategy).not.toBe('SUGGEST_PAUSE')
  })
  it('a stale prompt count from another issue is not history for a new one', () => {
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2' })
    for (let t = 0; t < 30; t++) engine.decide({ ...NORMAL_INPUT, score: 90, elapsedSeconds: 60 + t }, t * 1000)
    engine.decide({ ...repeated, consecutiveErrors: 0, elapsedSeconds: 90 }, 30000)
    for (let t = 31; t < 45; t++) engine.decide({ ...NORMAL_INPUT, score: 90, elapsedSeconds: 60 + t }, t * 1000)
    const other = engine.decide({ ...repeated, errors: [{ code: 'TORSO_LEAN', severity: .4 }], consecutiveErrors: 9, elapsedSeconds: 105 }, 45000)
    expect(other.local!.model!.probabilities.CONTINUE_STANDARD).toBeGreaterThan(.5)
  })
  it('stays offline', () => {
    const fetcher = vi.fn(() => { throw new Error('network disabled') })
    vi.stubGlobal('fetch', fetcher)
    try { replayLocalScenario('pause', { engine: 'v2' }); expect(fetcher).not.toHaveBeenCalled() }
    finally { vi.unstubAllGlobals() }
  })
})

describe('decision engine v2 · simulator', () => {
  it('is deterministic per seed and pairs both engines on the same user', () => {
    const a = simulateSession(3, NOMINAL, { engine: 'v2' })
    const b = simulateSession(3, NOMINAL, { engine: 'v2' })
    const v1 = simulateSession(3, NOMINAL, { engine: 'v1' })
    expect(a.cost).toBe(b.cost)
    expect(a.timeline).toBe(b.timeline)
    expect(a.exerciseId).toBe(v1.exerciseId)
    expect(a.episodes[0].need).toBe(v1.episodes[0].need)
    expect(a.calibration.length).toBeGreaterThan(100)
  })
})

describe('decision engine v2 · ship rule', () => {
  it('the product only lets v2 choose when the recorded one-time test passed D1–D3 with today\'s parameters', () => {
    const test = JSON.parse(readFileSync('docs/adaptive-training/decision-v2-test.json', 'utf8'))
    expect(test.split).toBe('test')
    expect(test.policy.interveneAbove).toBe(USER_STATE_POLICY.interveneAbove)
    expect(test.policy.margin).toBe(USER_STATE_POLICY.margin)
    expect(test.params.windowedPower).toBe(USER_STATE_PARAMS.windowedPower)
    if (PRODUCT_LOCAL_ENGINE === 'v2') {
      expect(test.gates.D1_calibration.pass).toBe(true)
      expect(test.gates.D2_outcome.pass).toBe(true)
      expect(test.gates.D3_nagging.pass).toBe(true)
    }
  })
})
