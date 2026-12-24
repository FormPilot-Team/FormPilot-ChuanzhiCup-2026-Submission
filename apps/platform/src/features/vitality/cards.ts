import { GAMES_PATH, routineTrainingPath } from '../../app/routes'
import type { CoachProfile, CoachRecommendation } from '../coachAgent/recommendation/types'
import type { FamilyActivity } from '../family/activity'
import { dayKey } from '../family/activity'
import type { FamilyMember, FamilyRole } from '../family/familyStore'
import { ISLAND_HOW_TO_PLAY } from '../island/howToPlay'
import { ISLAND_GAMES } from '../island/session'
import type { RoutineId } from '../routines/types'
import { balanceOf, reachOf } from './assess'
import type { VitalityLevel, VitalityMeasures } from './store'

/**
 * 三张牌: 想练, 想玩, 陪家人. What to train and which game come from the coach's decision engine, fed with today's
 * check; the rules here only choose between its answers (nothing hard on a light day, not the same as last time) and
 * find the family member who has not moved yet.
 */
export type TodayCardId = 'train' | 'play' | 'together'
export type CardArt =
  | { kind: 'routine'; programId: RoutineId }
  | { kind: 'game'; gameId: string }
export interface TodayCard {
  id: TodayCardId
  label: string
  title: string
  reason: string
  length: string
  /** null: nobody to invite yet, the card opens "add a person". */
  href: string | null
  art: CardArt
  partner?: FamilyMember
  /** A game this person has never played, while others already have a history. */
  fresh?: boolean
}

/** What the engine recommended, already in its own order; `games` is every game that suits this person. */
export interface EnginePicks { chapters: readonly CoachRecommendation[]; games: readonly CoachRecommendation[] }

export interface CardContext {
  member: FamilyMember
  members: readonly FamilyMember[]
  /** Everybody's finished sessions, oldest first. */
  activities: readonly FamilyActivity[]
  level: VitalityLevel | null
  measures: VitalityMeasures | null
  picks: EnginePicks | null
  /** Game packages on this computer; null = not known yet. */
  games: readonly string[] | null
  now: number
}

const KIDS: ReadonlySet<FamilyRole> = new Set(['boy', 'girl'])
const ELDERS: ReadonlySet<FamilyRole> = new Set(['grandpa', 'grandma'])

const KIDS_GAMES = ['racing', 'lion', 'color-match', 'rhythm', 'apple', 'star-defense', 'english-touch']
/** Easy to share between a child and a grandparent. */
const FAMILY_GAMES = ['apple', 'color-match', 'boating', 'english-touch', 'racing']
/** Gentle day: arms only, can be played seated or standing still. */
const GENTLE_GAMES = ['boating', 'apple', 'english-touch', 'wanwu', 'color-match', 'archery']
const HARD = new Set(['balance', 'bending', 'twist', 'weight_bearing'])

export function coachProfileFor(role: FamilyRole, measures: VitalityMeasures | null): CoachProfile {
  const reach = measures ? reachOf(measures) : null
  const kid = KIDS.has(role)
  const elder = ELDERS.has(role)
  return {
    version: 1, goals: kid ? ['daily'] : elder ? ['mobility', 'daily'] : ['mobility'],
    difficulties: reach !== null && reach < 150 ? ['reach_difficulty'] : kid || elder ? ['none'] : ['sedentary'],
    regions: kid ? ['arms', 'legs'] : elder ? ['shoulders', 'legs'] : ['neck', 'shoulders'],
    preference: 'mixed', risk: 'none', acknowledged: true,
  }
}

function dayNumber(now: number): number {
  const day = new Date(now)
  return Math.floor(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86_400_000)
}

export function gameTitle(id: string): string { return ISLAND_GAMES.find((game) => game.id === id)?.title ?? id }

/** Walks a list from a place that changes every day, so two days do not start with the same card. */
function rotated(ids: readonly string[], now: number): string[] { return ids.map((_, index) => ids[(dayNumber(now) + index) % ids.length]) }

export function relayPath(gameId: string, partnerId: string): string { return `${GAMES_PATH}?game=${gameId}&relay=${encodeURIComponent(partnerId)}` }

/** Who to invite: somebody who has not moved today, whoever waited longest first. */
export function partnerFor(context: Pick<CardContext, 'member' | 'members' | 'activities' | 'now'>): { partner: FamilyMember; movedToday: boolean } | null {
  const others = context.members.filter((member) => member.id !== context.member.id)
  const lastAt = (id: string) => context.activities.reduce((latest, activity) => (activity.memberId === id ? Math.max(latest, activity.at) : latest), 0)
  const partner = [...others].sort((a, b) => lastAt(a.id) - lastAt(b.id))[0]
  return partner ? { partner, movedToday: dayKey(lastAt(partner.id)) === dayKey(context.now) } : null
}

export function dealCards(context: CardContext): TodayCard[] {
  const { member, activities, level, measures, picks, now } = context
  const kid = KIDS.has(member.role)
  const gentle = level === 'gentle'
  const careful = gentle || measures?.balance?.stance === 'two-feet' || (measures !== null && (balanceOf(measures) ?? 10) < 4)
  const mine = activities.filter((activity) => activity.memberId === member.id)
  const available = (id: string) => context.games === null || context.games.includes(id)

  // 想练: one routine form out of the engine's best three, another one every day and after every training of today.
  // Without a suitable answer, or for a light day without a gentle one, the first form of 八段锦: both arms up and down.
  const trainedToday = mine.filter((activity) => activity.kind === 'routine' && dayKey(activity.at) === dayKey(now)).length
  const chapters = (picks?.chapters ?? []).filter((item) => item.entry.href && item.entry.programId && (!careful || !item.entry.caution.some((caution) => HARD.has(caution)))).slice(0, 3)
  const chapter = chapters.length ? chapters[(dayNumber(now) + trainedToday) % chapters.length] : undefined
  let train: TodayCard = {
    id: 'train', label: '想练', title: '两手托天理三焦', length: '八段锦 · 跟一式', href: routineTrainingPath('baduanjin', 'bdj-1'), art: { kind: 'routine', programId: 'baduanjin' },
    reason: gentle ? '示范放慢等你，做到哪儿都行' : '双臂同时上托、下落，活动肩和手臂',
  }
  if (kid && !gentle) {
    train = { id: 'train', label: '想练', title: '猿戏 · 猿摘', length: '1 分钟', href: routineTrainingPath('wuqinxi', 'wqx-8'), art: { kind: 'routine', programId: 'wuqinxi' }, reason: '学小猴子上树摘果，手脚一起动' }
  } else if (chapter) {
    const [programme, form] = chapter.entry.title.split(' · ')
    train = {
      id: 'train', label: '想练', title: form ? `${form}` : chapter.entry.title, length: `${programme} · 跟一式`, href: chapter.entry.href, art: { kind: 'routine', programId: chapter.entry.programId as RoutineId },
      reason: gentle ? '示范放慢等你，做到哪儿都行' : `${chapter.entry.movement.split(/[，；、]/u)[0]}，活动${regionText(chapter.entry.regions)}`,
    }
  }

  // 想玩: the engine's order without the games of the last days; every other day something they have never played.
  const played = mine.filter((activity) => activity.kind === 'game').map((activity) => activity.contentId).reverse()
  const recent = [...new Set(played)].slice(0, 3)
  const engineGames = (picks?.games ?? []).map((item) => item.entry.id)
  const order = kid ? rotated(KIDS_GAMES, now) : gentle ? GENTLE_GAMES : [...engineGames, ...rotated(FAMILY_GAMES, now)]
  const suitable = order.filter((id) => available(id) && !(careful && !GENTLE_GAMES.includes(id)))
  const isNew = (id: string) => played.length > 0 && !played.includes(id)
  const gameId = (dayNumber(now) % 2 === 0 ? suitable.find(isNew) : undefined) ?? suitable.find((id) => !recent.includes(id)) ?? suitable.find((id) => id !== played[0]) ?? order.find(available) ?? 'apple'
  const play: TodayCard = {
    id: 'play', label: '想玩', title: gameTitle(gameId), length: '1–2 分钟', href: `${GAMES_PATH}?game=${gameId}`, art: { kind: 'game', gameId }, reason: ISLAND_HOW_TO_PLAY[gameId]?.line ?? '',
    ...(isNew(gameId) ? { fresh: true } : {}),
  }

  // 陪家人: the same game one after the other, scores added up.
  const invited = partnerFor(context)
  const relay = rotated(FAMILY_GAMES, now).find((id) => id !== gameId && available(id) && (!careful || GENTLE_GAMES.includes(id))) ?? gameId
  const together: TodayCard = invited ? {
    id: 'together', label: '陪家人', title: `和${invited.partner.name}接力`, length: gameTitle(relay), href: relayPath(relay, invited.partner.id), art: { kind: 'game', gameId: relay }, partner: invited.partner,
    reason: invited.movedToday ? '一人一局，分数加在一起' : `${invited.partner.name}今天还没动，叫上 TA 一人一局`,
  } : {
    id: 'together', label: '陪家人', title: '把家人请进来', length: '添加家人', href: null, art: { kind: 'game', gameId: relay }, reason: '每人一个头像，一起点灯、一起养这座岛',
  }
  return [train, play, together]
}

const REGION_TEXT: Readonly<Record<string, string>> = { shoulders: '肩', neck: '颈', arms: '手臂', trunk: '腰背', legs: '腿' }
function regionText(regions: readonly string[]): string { return regions.slice(0, 2).map((region) => REGION_TEXT[region]).filter(Boolean).join('和') }
