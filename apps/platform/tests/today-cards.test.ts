import { describe, expect, it } from 'vitest'
import { gameLineUp } from '../src/features/coachAgent/recommendation/games'
import { runCoachDecision } from '../src/features/coachAgent/runDecision'
import type { FamilyActivity } from '../src/features/family/activity'
import type { FamilyMember, FamilyRole } from '../src/features/family/familyStore'
import { ISLAND_GAMES } from '../src/features/island/session'
import { coachProfileFor, dealCards, partnerFor, type CardContext } from '../src/features/vitality/cards'
import type { VitalityLevel, VitalityMeasures } from '../src/features/vitality/store'

/** 三张牌, dealt with the real decision engine. */
const DAY = 86_400_000
const NOW = new Date(2026, 11, 23, 9).getTime()
const person = (id: string, role: FamilyRole, name: string): FamilyMember => ({ id, role, name, createdAt: 0 })
const GRANDPA = person('g', 'grandpa', '爷爷')
const MUM = person('local', 'mum', '妈妈')
const BOY = person('b', 'boy', '小宇')
const did = (memberId: string, daysAgo: number, kind: FamilyActivity['kind'], contentId?: string): FamilyActivity => ({ memberId, at: NOW - daysAgo * DAY, kind, focus: ['upper'], contentId })
const measures = (reach: number, reps: number, seconds: number, stance: 'one-leg' | 'two-feet' = 'one-leg'): VitalityMeasures => ({ reach: { left: reach, right: reach }, squat: { reps, depth: 0.3, evenness: 0.8 }, balance: { left: seconds, right: seconds, stance } })

function deal(member: FamilyMember, level: VitalityLevel | null, over: Partial<CardContext> = {}, values: VitalityMeasures | null = level ? measures(160, 7, 7) : null) {
  const profile = coachProfileFor(member.role, values)
  const response = runCoachDecision(profile, 'profile_only', { mode: 'active', allowExperimentalModel: true, source: 'competition_build' }, null, NOW).response!
  return dealCards({ member, members: [GRANDPA, MUM, BOY], activities: [], level, measures: values, picks: { chapters: response.display!.result.chapters, games: gameLineUp(profile, response) }, games: ISLAND_GAMES.map((game) => game.id), now: NOW, ...over })
}

describe('the three cards', () => {
  it('always deals one to train, one to play and one for the family, each with a way in', () => {
    for (const member of [GRANDPA, MUM, BOY]) {
      for (const level of ['great', 'steady', 'gentle', null] as const) {
        for (let day = 0; day < 8; day += 1) {
          const cards = deal(member, level, { now: NOW + day * DAY })
          expect(cards.map((card) => card.label)).toEqual(['想练', '想玩', '陪家人'])
          for (const card of cards) {
            expect(card.href, card.title).toMatch(/^\/(routines|games)/)
            expect(card.reason.length, card.title).toBeGreaterThan(5)
            expect(card.reason.length, card.reason).toBeLessThan(26)
          }
          expect(cards[1].href).not.toBe(cards[2].href?.split('&')[0])
        }
      }
    }
  })

  it('names another routine form every day and after every training, always with its own chapter', () => {
    const week = Array.from({ length: 7 }, (_, day) => deal(MUM, 'great', { now: NOW + day * DAY })[0])
    expect(new Set(week.map((card) => card.title)).size).toBe(3)
    for (const card of week) expect(card.href, card.title).toMatch(/^\/routines\/[a-z]+\/train\?form=/)
    const first = deal(MUM, 'great')[0]
    expect(deal(MUM, 'great', { activities: [did('local', 0, 'routine', 'baduanjin')] })[0].title).not.toBe(first.title)
    // Somebody else's training does not count as hers.
    expect(deal(MUM, 'great', { activities: [did('g', 0, 'routine')] })[0].title).toBe(first.title)
  })

  it('keeps a light day light', () => {
    for (let day = 0; day < 6; day += 1) {
      const cards = deal(GRANDPA, 'gentle', { now: NOW + day * DAY }, measures(150, 3, 2, 'two-feet'))
      expect(cards[0].art.kind).toBe('routine')
      expect(cards[0].reason).toContain('示范放慢')
      for (const card of cards.slice(1)) expect(['boating', 'apple', 'english-touch', 'wanwu', 'color-match', 'archery']).toContain((card.art as { gameId: string }).gameId)
    }
  })

  it('still has a form to train without an answer from the engine', () => {
    expect(deal(MUM, 'great', { picks: null })[0]).toMatchObject({ title: '两手托天理三焦', art: { kind: 'routine', programId: 'baduanjin' } })
  })

  it('gives a child something to climb and chase', () => {
    const cards = deal(BOY, 'great')
    expect(cards[0].title).toBe('猿戏 · 猿摘')
    const games = new Set(Array.from({ length: 6 }, (_, day) => deal(BOY, 'great', { now: NOW + day * DAY })[1].title))
    expect(games.size).toBeGreaterThan(4)
    expect(deal(BOY, 'great', { activities: [did('b', 0, 'game', (cards[1].art as { gameId: string }).gameId)] })[1].title).not.toBe(cards[1].title)
  })

  it('invites whoever has waited longest, and offers to add somebody when there is nobody', () => {
    const activities = [did('b', 5, 'game'), did('g', 1, 'routine')]
    expect(partnerFor({ member: MUM, members: [GRANDPA, MUM, BOY], activities, now: NOW })).toMatchObject({ partner: BOY, movedToday: false })
    const card = deal(MUM, 'great', { activities })[2]
    expect(card).toMatchObject({ title: '和小宇接力', partner: BOY })
    expect(card.href).toMatch(/^\/games\?game=[a-z-]+&relay=b$/)
    expect(card.reason).toContain('小宇今天还没动')
    expect(deal(MUM, 'great', { members: [MUM] })[2]).toMatchObject({ title: '把家人请进来', href: null })
  })

  it('brings in games they have never played, and never the same one twice in a row', () => {
    for (const member of [GRANDPA, MUM, BOY]) {
      const activities: FamilyActivity[] = []
      const played: string[] = []
      for (let day = 0; day < 14; day += 1) {
        const now = NOW + day * DAY
        const card = deal(member, 'great', { activities, now })[1]
        const id = (card.art as { gameId: string }).gameId
        expect(id).not.toBe(played.at(-1))
        expect(Boolean(card.fresh), `${member.name} ${day}: ${id}`).toBe(played.length > 0 && !played.includes(id))
        played.push(id)
        activities.push({ memberId: member.id, at: now, kind: 'game', focus: ['upper'], contentId: id })
      }
      expect(new Set(played).size, `${member.name}: ${played.join(' ')}`).toBeGreaterThan(5)
    }
  })

  it('only offers games that are installed', () => {
    const cards = deal(MUM, 'great', { games: ['apple'] })
    expect(cards[1].title).toBe('摘苹果')
    expect(cards[2].href).toContain('game=apple')
  })

  it('prints what each person would get today', () => {
    const rows = [GRANDPA, MUM, BOY].flatMap((member) => (['great', 'gentle'] as const).map((level) => `${member.name} ${level}: ${deal(member, level, { activities: member === GRANDPA ? [did('g', 1, 'routine')] : [] }).map((card) => `[${card.label}] ${card.title} (${card.length}) ${card.reason}`).join(' | ')}`))
    console.log(rows.join('\n'))
    expect(rows).toHaveLength(6)
  })
})
