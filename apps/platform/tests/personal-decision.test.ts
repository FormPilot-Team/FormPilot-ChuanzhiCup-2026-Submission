import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocalAdaptiveDecisionEngine, PRODUCT_PERSONALIZES } from '../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine'
import { replayLocalScenario, LOCAL_EXPECTATIONS } from '../src/features/adaptiveTraining/localScenarioReplay'
import { NORMAL_INPUT } from '../src/features/adaptiveTraining/scenarios'
import type { InterventionStrategy, TrainingDecisionInput } from '../src/features/adaptiveTraining/protocol'
import {
  PERSONAL_COUNT_REFERENCE, PERSONAL_MAX_EPISODES, PERSONAL_PROFILE_STORAGE_KEY, clearPersonalProfile, estimatePersonalShares,
  loadPersonalProfile, mergeEvidence, personalParams, personalShares, profileEpisodes, savePersonalProfile, type PersonalProfile,
} from '../src/features/adaptiveTraining/personalProfile'
import { PERSONAL_STRENGTH } from '../src/features/adaptiveTraining/personalSettings'
import { USER_STATE_PARAMS, UserStateFilter, personalOnsetPrior, type PersonalEpisode } from '../src/features/adaptiveTraining/userStateModel'

const strength = PERSONAL_STRENGTH ?? 2
const profileOf = (episodes: PersonalEpisode[]): PersonalProfile => ({ version: 1, episodes, sessions: 3, updatedAt: '2026-12-17T00:00:00.000Z' })
const skillHeavy = profileOf(Array.from({ length: 40 }, () => [.05, .15, .8, 1] as const))
const cueHeavy = profileOf(Array.from({ length: 40 }, () => [.05, .8, .15, 1] as const))
const repeated: TrainingDecisionInput = { ...NORMAL_INPUT, score: 58, errors: [{ code: 'DEPTH_INSUFFICIENT', severity: .4 }], consecutiveErrors: 6, feedbackResponse: 'not_corrected' }
const dev = JSON.parse(readFileSync('docs/adaptive-training/personal-dev.json', 'utf8'))
const test = JSON.parse(readFileSync('docs/adaptive-training/personal-test.json', 'utf8'))

function fakeStorage() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) }, removeItem: (k: string) => { data.delete(k) }, data }
}
afterEach(() => { vi.unstubAllGlobals() })

describe('因人而异 · personal prior', () => {
  it('no records gives exactly the population prior (= decision engine v2)', () => {
    expect(personalParams(null, strength).onsetPrior).toEqual(USER_STATE_PARAMS.onsetPrior)
    expect(personalOnsetPrior(USER_STATE_PARAMS.onsetPrior, [], strength, PERSONAL_COUNT_REFERENCE)).toEqual(USER_STATE_PARAMS.onsetPrior)
  })
  it('records that cannot tell the types apart keep the population prior', () => {
    const r = PERSONAL_COUNT_REFERENCE
    const uninformative = Array.from({ length: 60 }, () => [1 / 3, 1 / 3, 1 / 3, 1] as const)
    const shares = estimatePersonalShares(uninformative, strength, r)
    expect(shares.TRANSIENT).toBeCloseTo(r.TRANSIENT, 6)
    const prior = personalParams(profileOf(uninformative), strength).onsetPrior
    for (const k of ['TRANSIENT', 'CUE', 'SKILL'] as const) expect(prior[k]).toBeCloseTo(USER_STATE_PARAMS.onsetPrior[k], 2)
  })
  it('EM recovers a clear mix and the prior moves toward that person', () => {
    const episodes: PersonalEpisode[] = [
      ...Array.from({ length: 30 }, () => [.02, .03, .95, 1] as const),
      ...Array.from({ length: 10 }, () => [.95, .03, .02, 1] as const),
    ]
    const shares = estimatePersonalShares(episodes, 0, { TRANSIENT: 1 / 3, CUE: 1 / 3, SKILL: 1 / 3 })
    expect(shares.SKILL).toBeGreaterThan(.7)
    expect(personalShares(skillHeavy, strength).SKILL).toBeGreaterThan(USER_STATE_PARAMS.onsetPrior.SKILL + .2)
    expect(personalShares(cueHeavy, strength).CUE).toBeGreaterThan(USER_STATE_PARAMS.onsetPrior.CUE + .2)
    const prior = personalParams(skillHeavy, strength).onsetPrior
    expect(prior.TRANSIENT + prior.CUE + prior.SKILL).toBeCloseTo(1, 9)
  })
  it('fatigue-weighted records count less', () => {
    const full = estimatePersonalShares([[0, 0, 1, 1]], 2, PERSONAL_COUNT_REFERENCE).SKILL
    const light = estimatePersonalShares([[0, 0, 1, .1]], 2, PERSONAL_COUNT_REFERENCE).SKILL
    expect(full).toBeGreaterThan(light)
  })
})

describe('因人而异 · episode records from the filter', () => {
  const obs = (issuePresent: boolean, applied: InterventionStrategy = 'CONTINUE_STANDARD', appliedSeconds = 0, prompts = 0) =>
    ({ issuePresent, scoreLow: null, slowReps: null, corrected: false, prompts, applied, appliedSeconds, dt: 1 })
  it('a short slip that clears on its own is recorded as mostly transient', () => {
    const f = new UserStateFilter()
    for (let t = 0; t < 3; t++) f.step(obs(true), 60 + t)
    for (let t = 0; t < 8; t++) f.step(obs(false), 63 + t)
    const { episodes } = f.takeEvidence()
    expect(episodes).toHaveLength(1)
    expect(episodes[0][0]).toBeGreaterThan(episodes[0][1])
    expect(episodes[0][0]).toBeGreaterThan(episodes[0][2])
  })
  it('a persistent problem that clears soon after a new cue is recorded as mostly cue', () => {
    const f = new UserStateFilter()
    for (let t = 0; t < 15; t++) f.step(obs(true, 'CONTINUE_STANDARD', 0, Math.floor(t / 3)), 60 + t)
    for (let t = 0; t < 4; t++) f.step(obs(true, 'SWITCH_CUE', t, 5), 75 + t)
    for (let t = 0; t < 8; t++) f.step(obs(false, 'SWITCH_CUE', 4 + t, 5), 79 + t)
    const { episodes } = f.takeEvidence()
    expect(episodes).toHaveLength(1)
    expect(episodes[0][1]).toBeGreaterThan(episodes[0][2])
    expect(episodes[0][1]).toBeGreaterThan(episodes[0][0])
  })
  it('an episode still open at the end is only recorded when asked, once', () => {
    const f = new UserStateFilter()
    for (let t = 0; t < 10; t++) f.step(obs(true), 60 + t)
    expect(f.takeEvidence().episodes).toHaveLength(0)
    expect(f.takeEvidence(true).episodes).toHaveLength(1)
    expect(f.takeEvidence(true).episodes).toHaveLength(0)
  })
  it('records are four numbers in [0, 1] with the three likelihoods summing to 1', () => {
    const f = new UserStateFilter()
    for (let t = 0; t < 10; t++) f.step(obs(true), 60 + t)
    const [e] = f.takeEvidence(true).episodes
    expect(e).toHaveLength(4)
    for (const v of e) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
    expect(e[0] + e[1] + e[2]).toBeCloseTo(1, 9)
  })
})

describe('因人而异 · profile storage', () => {
  it('merges records, keeps only the most recent ones and counts sessions', () => {
    expect(mergeEvidence(null, { episodes: [] })).toBeNull()
    expect(mergeEvidence(null, null)).toBeNull()
    const one = mergeEvidence(null, { episodes: [[.1234567, .3, .5765433, .9]] })!
    expect(one.episodes[0]).toEqual([.123, .3, .577, .9])
    expect(one.sessions).toBe(1)
    let p: PersonalProfile | null = one
    for (let k = 0; k < 30; k++) p = mergeEvidence(p, { episodes: Array.from({ length: 10 }, () => [.2, .3, .5, 1] as const) })
    expect(p!.episodes).toHaveLength(PERSONAL_MAX_EPISODES)
    expect(p!.sessions).toBe(31)
    expect(profileEpisodes(p)).toBeCloseTo(PERSONAL_MAX_EPISODES, 6)
  })
  it('saves, loads and clears only its own key, and rejects damaged data', () => {
    const storage = fakeStorage()
    vi.stubGlobal('localStorage', storage)
    expect(loadPersonalProfile()).toBeNull()
    savePersonalProfile(skillHeavy)
    expect(loadPersonalProfile()).toEqual(skillHeavy)
    expect([...storage.data.keys()]).toEqual([PERSONAL_PROFILE_STORAGE_KEY])
    storage.setItem(PERSONAL_PROFILE_STORAGE_KEY, JSON.stringify({ ...skillHeavy, episodes: [[2, 0, 0, 1]] }))
    expect(loadPersonalProfile()).toBeNull()
    storage.setItem(PERSONAL_PROFILE_STORAGE_KEY, '{not json')
    expect(loadPersonalProfile()).toBeNull()
    clearPersonalProfile()
    expect(storage.data.size).toBe(0)
  })
  it('works without storage (training continues, nothing remembered)', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(loadPersonalProfile()).toBeNull()
    expect(() => savePersonalProfile(skillHeavy)).not.toThrow()
    expect(() => clearPersonalProfile()).not.toThrow()
  })
  it('stores nothing but the per-episode numbers', () => {
    const json = JSON.stringify(mergeEvidence(null, { episodes: [[.2, .3, .5, 1]] }))
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(['episodes', 'sessions', 'updatedAt', 'version'])
  })
})

describe('因人而异 · engine (P6)', () => {
  it.each(Object.keys(LOCAL_EXPECTATIONS))('empty profile reproduces v2 exactly: %s', id => {
    const a = replayLocalScenario(id, { engine: 'v2' }).decisions.map(d => d.strategy)
    const b = replayLocalScenario(id, { engine: 'v2', personal: { profile: null, strength } }).decisions.map(d => d.strategy)
    expect(b).toEqual(a)
  })
  it.each([
    { poseValid: false }, { poseReliability: .4 }, { score: null }, { trainingState: 'PAUSED' },
    { completion: 1 }, { errors: [{ code: 'KNEE_VALGUS', severity: .2 }] }, { errors: [{ code: 'TORSO_LEAN', severity: .9 }] },
  ])('keeps every safety fallback with a learned profile: %j', patch => {
    for (const profile of [skillHeavy, cueHeavy]) {
      const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal: { profile, strength } })
      for (let t = 0; t < 20; t++) engine.decide(repeated, t * 1000)
      const result = engine.decide({ ...repeated, ...patch } as TrainingDecisionInput, 20001)
      expect(result.strategy).toBe('CONTINUE_STANDARD')
      expect(result.safetyFallback).toBe(true)
    }
  })
  it('a person who usually needs decomposition gets it first, where v2 tries a new cue first', () => {
    const run = (personal?: { profile: PersonalProfile; strength: number }) => {
      const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', ...(personal ? { personal } : {}) })
      let first: InterventionStrategy = 'CONTINUE_STANDARD'
      for (let t = 0; t < 30 && first === 'CONTINUE_STANDARD'; t++) first = engine.decide({ ...repeated, consecutiveErrors: Math.floor(t / 3) }, t * 1000).strategy
      return first
    }
    expect(run()).toBe('SWITCH_CUE')
    expect(run({ profile: skillHeavy, strength })).toBe('SHOW_DECOMPOSITION')
  })
  it('reports the personal prior it used, and v1 has no records to give', () => {
    const engine = new LocalAdaptiveDecisionEngine({ engine: 'v2', personal: { profile: skillHeavy, strength } })
    for (let t = 0; t < 6; t++) engine.decide(repeated, t * 1000)
    const model = engine.decide(repeated, 6000).local?.model
    expect(model?.personal?.episodes).toBe(40)
    expect(model?.personal?.onsetPrior.SKILL).toBeGreaterThan(USER_STATE_PARAMS.onsetPrior.SKILL)
    expect(engine.takePersonalEvidence(true)?.episodes.length).toBeGreaterThan(0)
    expect(new LocalAdaptiveDecisionEngine({ engine: 'v1' }).takePersonalEvidence(true)).toBeNull()
  })
})

describe('因人而异 · ship rule', () => {
  it('uses the strength chosen on dev and tested once, and is on exactly when P1–P6 passed', () => {
    expect(PERSONAL_STRENGTH).toBe(dev.chosenStrength)
    expect(test.gates.strength).toBe(PERSONAL_STRENGTH)
    const g = test.gates
    expect(g.ship).toBe(g.P1_outcome.pass && g.P2_typical.pass && g.P3_misspecified.pass && g.P4_calibration.pass && g.P5_fatigue.pass && g.P6_rules.pass)
    expect(PRODUCT_PERSONALIZES).toBe(g.ship)
  })
})
