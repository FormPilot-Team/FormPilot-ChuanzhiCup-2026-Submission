import type { CoachDecisionRuntime, WebCoachDecisionMode } from '../../app/coachDecisionConfig'
import { readGames, type GameResult } from '../island/session'
import { recommendCoachDecision, type CoachDecisionInput, type CoachDecisionResponse } from './decisionModel/engine'
import { collectLocalDecisionInput } from './decisionModel/engine/platform'
import type { CoachProfile } from './recommendation/types'

export type CoachDataScope = 'profile_only' | 'local_records'

export interface CoachRun {
  response: CoachDecisionResponse | null
  elapsedMs: number
  failed: boolean
  /** The decision envelope this run used (the coach chat recomputes from it). */
  input?: CoachDecisionInput | null
  recentGames?: GameResult[]
}

/**
 * One recommendation: profile (+ consented local records) → `recommendCoachDecision` → rules or model display.
 * A plain mode string never approves the experimental weights; only the competition build's runtime does. Never throws.
 */
export function runCoachDecision(profile: CoachProfile, scope: CoachDataScope, runtime: WebCoachDecisionMode | CoachDecisionRuntime, storage: Pick<Storage, 'getItem'> | null, now = Date.now()): CoachRun {
  const { mode, allowExperimentalModel } = typeof runtime === 'string' ? { mode: runtime, allowExperimentalModel: false } : runtime
  let started = performance.now()
  try {
    const input = collectLocalDecisionInput(profile, { storage: storage ?? { getItem: () => null }, now, consent: scope === 'local_records' && storage ? 'granted' : 'denied' })
    started = performance.now()
    const response = recommendCoachDecision(input, allowExperimentalModel ? { mode, allowExperimentalModel: true } : { mode })
    let recentGames: GameResult[] = []
    if (scope === 'local_records' && storage) {
      try { recentGames = readGames(storage, now).slice(0, 3) } catch { /* unreadable game storage */ }
    }
    return { response, elapsedMs: performance.now() - started, failed: false, input, recentGames }
  } catch {
    return { response: null, elapsedMs: performance.now() - started, failed: true }
  }
}
