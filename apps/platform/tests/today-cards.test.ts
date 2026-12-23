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
const did = (memberId: string, daysAgo: number, kind: FamilyActivity['kind'], contentId?: string): FamilyActivity => ({ memberId, at: NOW - daysAgo * DAY, kind, focus: ['neck'], contentId })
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
            expect(card.href, card.title).toMatch(/^\/(lessons|routines|games)/)
            expect(card.reason.length, card.title).toBeGreaterThan(5)
            expect(card.reason.length, card.reason).toBeLessThan(26)
          }
          expect(cards[1].href).not.toBe(cards[2].href?.split('&')[0])
        }
      }
    }
  })

  it('takes turns between the short lesson and one routine form', () => {
    expect(deal(MUM, 'great')[0].title).toBe('三分钟颈肩课')
    const next = deal(MUM, 'great', { activities: [did('local', 1, 'lesson', 'neck-shoulder')] })[0]
    expect(next.art.kind).toBe('routine')
    expect(next.href).toMatch(/^\/routines\/.+chapter|^\/routines\/.+\/train/)
    expect(deal(MUM, 'great', { activities: [did('local', 1, 'routine', 'baduanjin')] })[0].title).toBe('三分钟颈肩课')
    // Somebody else's lesson does not count as hers.
    expect(deal(MUM, 'great', { activities: [did('g', 1, 'lesson')] })[0].title).toBe('三分钟颈肩课')
  })

  it('keeps a light day light', () => {
    const cards = deal(GRANDPA, 'gentle', { activities: [did('g', 1, 'lesson')] }, measures(150, 3, 2, 'two-feet'))
    expect(cards[0].title).toBe('三分钟颈肩课')
    expect(cards[0].reason).toContain('轻一点')
    for (const card of cards.slice(1)) expect(['boating', 'apple', 'english-touch', 'wanwu', 'color-match', 'archery']).toContain((card.art as { gameId: string }).gameId)
    // Having done the lesson already, a routine form without turning, bending or balancing.
    const second = deal(GRANDPA, 'gentle', { activities: [did('g', 0, 'lesson')] }, measures(150, 3, 2, 'two-feet'))[0]
    if (second.art.kind === 'routine') expect(second.reason).toContain('示范放慢')
  })

  it('gives a child something to climb and chase', () => {
    const cards = deal(BOY, 'great')
    expect(cards[0].title).toBe('猿戏 · 猿摘')
    const games = new Set(Array.from({ length: 6 }, (_, day) => deal(BOY, 'great', { now: NOW + day * DAY })[1].title))
    expect(games.size).toBeGreaterThan(4)
    expect(deal(BOY, 'great', { activities: [did('b', 0, 'game', (cards[1].art as { gameId: string }).gameId)] })[1].title).not.toBe(cards[1].title)
  })

  it('invites whoever has waited longest, and offers to add somebody when there is nobody', () => {
    const activities = [did('b', 5, 'game'), did('g', 1, 'lesson')]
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
        activities.push({ memberId: member.id, at: now, kind: 'game', focus: ['neck'], contentId: id })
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
    const rows = [GRANDPA, MUM, BOY].flatMap((member) => (['great', 'gentle'] as const).map((level) => `${member.name} ${level}: ${deal(member, level, { activities: member === GRANDPA ? [did('g', 1, 'lesson')] : [] }).map((card) => `[${card.label}] ${card.title} (${card.length}) ${card.reason}`).join(' | ')}`))
    console.log(rows.join('\n'))
    expect(rows).toHaveLength(6)
  })
})
