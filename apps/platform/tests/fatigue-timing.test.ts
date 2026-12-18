import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { personalFatigueAfter } from '../src/features/adaptiveTraining/userStateModel'
import {
  PERSONAL_MAX_TIRED, PERSONAL_PROFILE_STORAGE_KEY, PERSONAL_TIRED_REFERENCE_SECONDS, REST_FROM_MIN_SECONDS, REST_FROM_SECONDS,
  loadPersonalProfile, mergeEvidence, personalFatigue, profileTiredTaps, type PersonalProfile,
} from '../src/features/adaptiveTraining/personalProfile'
import { LocalAdaptiveDecisionEngine, PRODUCT_PERSONAL_FATIGUE, guardLocalStrategy } from '../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine'
import { FATIGUE_TIMING } from '../src/features/adaptiveTraining/fatigueTimingSettings'
import { NORMAL_INPUT } from '../src/features/adaptiveTraining/scenarios'
import { replayLocalScenario, LOCAL_EXPECTATIONS } from '../src/features/adaptiveTraining/localScenarioReplay'
import type { TrainingDecisionInput } from '../src/features/adaptiveTraining/protocol'

const empty: PersonalProfile = { version: 1, episodes: [], sessions: 1, updatedAt: '2026-12-18T00:00:00.000Z' }
const timing = { strength: 1, guard: true }
const repeated = (activeSeconds: number): TrainingDecisionInput => ({
  ...NORMAL_INPUT, score: 58, errors: [{ code: 'DEPTH_INSUFFICIENT', severity: 0.4 }], consecutiveErrors: 8,
  feedbackResponse: 'not_corrected', history: { ...NORMAL_INPUT.history, activeSeconds },
})

describe('疲劳时间 · 估计', () => {
  it('no taps, or taps at the typical time, give the population value', () => {
    expect(personalFatigueAfter([], 1, 173, 180)).toBe(180)
    expect(personalFatigueAfter([173, 173], 1, 173, 180)).toBeCloseTo(180, 9)
  })
  it('earlier taps move it earlier, shrunk toward the population', () => {
    const one = personalFatigueAfter([86.5], 1, 173, 180)
    expect(one).toBeCloseTo(180 * Math.sqrt(0.5), 6)
    expect(personalFatigueAfter([86.5, 86.5, 86.5], 1, 173, 180)).toBeLessThan(one)
    expect(personalFatigueAfter([86.5], 9, 173, 180)).toBeGreaterThan(one)
  })
  it('the rest rule only moves earlier, never below 60 s or above 180 s', () => {
    expect(personalFatigue(null, timing)).toEqual({ fatigueAfterSeconds: 180, restFromSeconds: REST_FROM_SECONDS, taps: 0 })
    for (const tired of [[1], [10, 20], [100], [173], [500, 600], [86400]]) {
      const t = personalFatigue({ ...empty, tired }, timing)
      expect(t.restFromSeconds).toBeGreaterThanOrEqual(REST_FROM_MIN_SECONDS)
      expect(t.restFromSeconds).toBeLessThanOrEqual(REST_FROM_SECONDS)
    }
    expect(personalFatigue({ ...empty, tired: [40] }, { strength: 1, guard: false }).restFromSeconds).toBe(REST_FROM_SECONDS)
  })
  it('the guard takes a lower rest rule but never a higher one', () => {
    expect(guardLocalStrategy(repeated(100), 'SUGGEST_PAUSE')).toBe('CONTINUE_STANDARD')
    expect(guardLocalStrategy(repeated(100), 'SUGGEST_PAUSE', 90)).toBe('SUGGEST_PAUSE')
    expect(guardLocalStrategy(repeated(170), 'SUGGEST_PAUSE', 400)).toBe('CONTINUE_STANDARD')
    expect(guardLocalStrategy(repeated(190), 'SUGGEST_PAUSE', 400)).toBe('SUGGEST_PAUSE')
  })
  it('the typical tap time is calibrated', () => {
    expect(PERSONAL_TIRED_REFERENCE_SECONDS).toBe(173)
  })
})

describe('疲劳时间 · 记录', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('merges tap times, rounded, keeping the last 30, and counts a session with taps only', () => {
    const p1 = mergeEvidence(null, { episodes: [], tired: [100.4] })!
    expect(p1.tired).toEqual([100])
    expect(p1.sessions).toBe(1)
    let p = p1
    for (let i = 0; i < 40; i += 1) p = mergeEvidence(p, { episodes: [], tired: [i] })!
    expect(p.tired).toHaveLength(PERSONAL_MAX_TIRED)
    expect(p.tired!.at(-1)).toBe(39)
    expect(profileTiredTaps(p)).toBe(PERSONAL_MAX_TIRED)
    expect(mergeEvidence(p1, { episodes: [] })).toBe(p1)
  })
  it('a profile without tap times keeps only the four keys', () => {
    const p = mergeEvidence(null, { episodes: [[0.3, 0.3, 0.4, 1]] })!
    expect(Object.keys(p).sort()).toEqual(['episodes', 'sessions', 'updatedAt', 'version'])
  })
  it('rejects damaged tap times', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) })
    for (const tired of [[-1], ['x'], Array.from({ length: 31 }, () => 1), [1e9]]) {
      data.set(PERSONAL_PROFILE_STORAGE_KEY, JSON.stringify({ ...empty, tired }))
      expect(loadPersonalProfile()).toBeNull()
    }
    data.set(PERSONAL_PROFILE_STORAGE_KEY, JSON.stringify({ ...empty, tired: [120] }))
    expect(loadPersonalProfile()?.tired).toEqual([120])
  })
})

describe('疲劳时间 · 引擎', () => {
  it('records the active seconds of each 累了 tap when feedback is on', () => {
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal: { profile: null, strength: 2 }, feedback: { handling: 'model', strength: 10 } })
    for (let t = 0; t <= 5; t += 1) engine.decide(repeated(120 + t), t * 1000)
    engine.signal('tired', 5000)
    expect(engine.takePersonalEvidence(true)?.tired).toEqual([125])
    expect(engine.takePersonalEvidence(true)?.tired).toBeUndefined()
  })
  it('with no tap times the 25 retained scenarios are unchanged', () => {
    for (const id of Object.keys(LOCAL_EXPECTATIONS)) {
      const a = replayLocalScenario(id, { engine: 'v2', personal: { profile: empty, strength: 2 } }).decisions.map(d => d.strategy)
      const b = replayLocalScenario(id, { engine: 'v2', personal: { profile: empty, strength: 2, timing } }).decisions.map(d => d.strategy)
      expect(b, id).toEqual(a)
    }
  })
  it('an early-tiring profile allows a rest before 180 s but never before 60 s', () => {
    const early = { ...empty, tired: Array.from({ length: 30 }, () => 5) }
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal: { profile: early, strength: 2, timing } })
    const d = Array.from({ length: 150 }, (_, t) => engine.decide(repeated(t), t * 1000))
    expect(d.slice(0, 60).some(x => x.strategy === 'SUGGEST_PAUSE')).toBe(false)
    expect(d.at(-1)?.local?.restFromSeconds).toBe(REST_FROM_MIN_SECONDS)
  })
})

describe('疲劳时间 · 上线规则', () => {
  const doc = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '../docs/adaptive-training', name), 'utf8'))
  it('ships only if the one-time test passed every gate (it did not: T1)', () => {
    const dev = doc('timing-dev.json'), test = doc('timing-test.json')
    expect(FATIGUE_TIMING).toEqual(dev.chosen)
    expect(test.gates.timing).toEqual(dev.chosen)
    expect(PRODUCT_PERSONAL_FATIGUE).toBe(test.gates.ship)
    expect(test.gates.ship).toBe(false)
    expect(test.gates.T1_outcome.pass).toBe(false)
  })
})
