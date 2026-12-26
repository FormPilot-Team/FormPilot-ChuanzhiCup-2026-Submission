import { expect, it, vi } from 'vitest'
import { historyKey, readGames, saveGame, type GameLaunch, type GameResult } from '../src/features/island/session'
import { collectLocalDecisionInput } from '../src/features/coachAgent/decisionModel/engine/platform'
import type { CoachProfile } from '../src/features/coachAgent/recommendation/types'
import { cloudDecisionInput } from '../src/features/coachLlm/turnInputs'

const now = Date.now()
const launch: GameLaunch = { gameId: 'apple', mode: 'play', profileId: 'local', returnUrl: '/games' }
const result: GameResult = { gameId: 'apple', sessionId: 'test', actionType: 'reach', score: 12, durationMs: 24000, accuracy: 0.6, stability: null, playedAt: new Date(now).toISOString() }
const profile: CoachProfile = { acknowledged: true, goals: ['daily'], regions: ['arms'], difficulties: ['none'], risk: 'none', preference: 'game', version: 1 }

function memory() {
  const db = new Map<string, string>()
  return { getItem: vi.fn((k: string) => db.get(k) ?? null), setItem: (k: string, v: string) => { db.set(k, v) } }
}

it('keeps each completed session once per profile, including zero and negative scores', () => {
  const storage = memory()
  expect(saveGame(storage, launch, result, now)).toBe(true)
  expect(saveGame(storage, launch, result, now)).toBe(false)
  expect(saveGame(storage, { ...launch, gameId: 'archery' }, result, now)).toBe(false)
  expect(readGames(storage, now, 'other')).toEqual([])
  expect(readGames(storage, now)).toEqual([result])
  storage.setItem(historyKey(), JSON.stringify([result, result, { ...result, sessionId: 'negative', score: -5 },
    { ...result, sessionId: 'bad', accuracy: 7 }, { ...result, sessionId: 'future', playedAt: new Date(now + 10).toISOString() }]))
  expect(readGames(storage, now).map(r => r.score)).toEqual([12, -5])
  storage.setItem(historyKey(), '{')
  expect(() => saveGame(storage, launch, result, now)).toThrow()
  expect(storage.getItem(historyKey())).toBe('{')
})

it('only reads with consent, aggregates locally, and strips game history from cloud inputs', () => {
  const storage = memory()
  storage.setItem(historyKey(), JSON.stringify([result, { ...result, sessionId: 'second', score: 0 }]))
  collectLocalDecisionInput(profile, { storage, now, consent: 'denied' })
  expect(storage.getItem).not.toHaveBeenCalled()
  const input = collectLocalDecisionInput(profile, { storage, now, consent: 'granted' })
  expect(input.gameHistory?.games).toEqual([{ gameId: 'apple', plays: 2, completedPlays: 2, lastPlayedAt: now }])
  const cloud = cloudDecisionInput({ storage, now: () => now, recordsConsent: true, decisionInput: () => input, gamesAvailable: null, recommend: () => null })
  expect(cloud).not.toBeNull()
  expect(cloud).not.toHaveProperty('gameHistory')
})
