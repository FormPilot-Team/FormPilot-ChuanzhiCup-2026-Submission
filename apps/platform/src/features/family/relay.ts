import { recordStorage } from '../demoData/recordStorage'
import { islandGame } from '../island/session'
import { activeMember, getFamily, type FamilyMember } from './familyStore'
import { FIRST_MEMBER_ID } from './memberScope'

/** 接力: two people of the family play the same game one after the other, and the scores are added up. */
export interface Relay {
  gameId: string
  players: readonly [FamilyMember, FamilyMember]
  turn: 0 | 1
  scores: readonly [number | null, number | null]
}

/** `/games?game=apple&relay=<member>`: undefined when the link names nobody else of this family. */
export function relayFromSearch(search: string): Relay | undefined {
  const params = new URLSearchParams(search)
  const gameId = params.get('game')
  const partnerId = params.get('relay')
  if (!partnerId || !islandGame(gameId)) return undefined
  const family = getFamily()
  const me = activeMember(family)
  const partner = family.members.find((member) => member.id === partnerId && member.id !== me.id)
  return partner ? { gameId: gameId as string, players: [me, partner], turn: 0, scores: [null, null] } : undefined
}

export function withScore(relay: Relay, score: number): Relay {
  return { ...relay, scores: relay.turn === 0 ? [score, relay.scores[1]] : [relay.scores[0], score] }
}

export function relayTotal(relay: Relay): number { return (relay.scores[0] ?? 0) + (relay.scores[1] ?? 0) }

/** The best sum of this family in each game, whoever played. */
const BEST_KEY = 'formpilot.family-relay:v1'
function readBest(): Record<string, number> {
  try {
    const value: unknown = JSON.parse(recordStorage(FIRST_MEMBER_ID)?.getItem(BEST_KEY) ?? '{}')
    return Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {}).filter(([id, score]) => islandGame(id) && Number.isFinite(score))) as Record<string, number>
  } catch { return {} }
}
export function bestRelay(gameId: string): number | null { return readBest()[gameId] ?? null }
/** Keeps the better sum; true when this one is the new best. */
export function keepBestRelay(gameId: string, total: number): boolean {
  const best = readBest()
  if (total <= (best[gameId] ?? 0)) return false
  try { recordStorage(FIRST_MEMBER_ID)?.setItem(BEST_KEY, JSON.stringify({ ...best, [gameId]: total })) } catch { return false }
  return true
}
