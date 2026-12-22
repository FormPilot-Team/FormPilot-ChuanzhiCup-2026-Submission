import { GAMES_PATH } from '../../app/routes'
import { COACH_KNOWLEDGE } from '../coachAgent/recommendation/catalogue'
import { islandGame } from '../island/session'
import type { KnowledgeChunk } from './knowledge'
import type { DecisionProvenance } from './recommendationEnvelope'

/**
 * AI Coach action cards. The cloud returns at most two `{ kind, entryId }` pairs taken from the recommendation's slate,
 * never a URL and never text written by the model. `coachActionLink` is the only way to turn one into a link: it looks
 * the entry up in the project catalogue, so an id that is not a page of this product gives null (show no card).
 */

export interface CoachAction { kind: 'chapter' | 'routine' | 'game'; entryId: string }
export interface CoachActionLink extends CoachAction {
  /** In-app path, e.g. /routines/baduanjin/train?form=bdj-4 */
  href: string
  /** Catalogue title, e.g. 八段锦 · 五劳七伤往后瞧 */
  title: string
  /** Button text */
  label: string
}

export const MAX_COACH_ACTIONS = 2
const KINDS: ReadonlySet<string> = new Set(['chapter', 'routine', 'game'])

/** Untrusted value → well-formed actions (shape only; the link whitelist is coachActionLink). */
export function parseCoachActions(value: unknown): CoachAction[] {
  if (!Array.isArray(value)) return []
  const actions: CoachAction[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { kind, entryId } = item as Record<string, unknown>
    if (typeof kind !== 'string' || !KINDS.has(kind) || typeof entryId !== 'string' || !/^[a-z0-9-]{2,32}$/u.test(entryId)) continue
    if (actions.some((action) => action.kind === kind && action.entryId === entryId)) continue
    actions.push({ kind: kind as CoachAction['kind'], entryId })
    if (actions.length === MAX_COACH_ACTIONS) break
  }
  return actions
}

export function coachActionLink(action: CoachAction): CoachActionLink | null {
  const base = { kind: action.kind, entryId: action.entryId }
  if (action.kind === 'game') {
    const game = islandGame(action.entryId)
    return game ? { ...base, href: `${GAMES_PATH}?game=${game.id}`, title: game.title, label: '去玩' } : null
  }
  const entry = COACH_KNOWLEDGE.find((item) => item.kind === action.kind && item.id === action.entryId)
  if (!entry?.href) return null
  return { ...base, href: entry.href, title: entry.title, label: action.kind === 'chapter' ? '开始练这一式' : '查看这套功法' }
}

/** An answer about a game links to it: the games named in the question, otherwise the one the answer is about. */
export function actionsForGames(knowledge: ReadonlyArray<{ chunk: KnowledgeChunk }>, named: ReadonlySet<string>): CoachAction[] {
  const games = knowledge.flatMap(({ chunk }) => (chunk.kind === 'game' && chunk.subject ? [chunk.subject] : []))
  const chosen = games.filter((id) => named.has(id))
  const top = knowledge[0]?.chunk
  return parseCoachActions((chosen.length ? chosen : top?.kind === 'game' && top.subject ? [top.subject] : []).map((entryId) => ({ kind: 'game', entryId })))
}

/** Actions of a recommendation computed on this device: its first navigable slate entries, in slate order. */
export function actionsFromProvenance(provenance: Pick<DecisionProvenance, 'status' | 'slate'> | null | undefined): CoachAction[] {
  if (!provenance || provenance.status !== 'ready') return []
  return parseCoachActions(provenance.slate.map((item) => ({ kind: item.kind, entryId: item.id })).filter((item) => coachActionLink(item as CoachAction) !== null))
}

/** Cloud actions that really are in this device's own recommendation and lead to a page. */
export function trustedCoachActions(cloud: readonly CoachAction[], provenance: Pick<DecisionProvenance, 'status' | 'slate'> | null | undefined): CoachAction[] {
  if (!provenance || provenance.status !== 'ready') return []
  return cloud.filter((action) => provenance.slate.some((item) => item.kind === action.kind && item.id === action.entryId) && coachActionLink(action) !== null).slice(0, MAX_COACH_ACTIONS)
}
