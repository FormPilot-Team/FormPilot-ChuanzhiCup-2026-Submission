import type { CoachDecisionResponse } from '../decisionModel/engine/contract'
import { recommendCoach } from './engine'
import type { CoachProfile, CoachRecommendation } from './types'

/**
 * Every island game that suits this person, best first: the two of the recommendation, then the model's next ones,
 * then the order of the rules. The safety filter is the recommendation's own: with a limitation in the profile no game
 * with a caution is in here. Empty when the recommendation is paused.
 */
export function gameLineUp(profile: CoachProfile, response: Pick<CoachDecisionResponse, 'status' | 'decisionOrigin' | 'ranking' | 'display'>): CoachRecommendation[] {
  const result = response.display?.result
  if (response.status !== 'ready' || !result) return []
  const safe = recommendCoach(profile, { evidence: [], limitations: [], decisionStatus: 'rules' }, { games: Number.POSITIVE_INFINITY }).games
  const ranked = response.decisionOrigin === 'model' ? response.ranking.filter((item) => item.kind === 'game').map((item) => item.id) : []
  const byId = new Map([...safe, ...result.games].map((item) => [item.entry.id, item]))
  return [...new Set([...result.games.map((item) => item.entry.id), ...ranked, ...safe.map((item) => item.entry.id)])].flatMap((id) => byId.get(id) ?? [])
}
