import { dayKey, lanternRound, type ActivityFocus, type FamilyActivity, type LanternRound } from '../family/activity'

/**
 * 岛跟着全家长: shoulder and arm work lets the orchard bloom, legs and balance make the lighthouse grow. Everybody's
 * finished sessions count together; at most two a day per person and place, so it follows days, not hours.
 */
export type GrowthPlace = 'orchard' | 'lighthouse'
export const GROWTH_AT = [1, 3, 6, 10] as const
export const MAX_GROWTH = GROWTH_AT.length
const PER_DAY = 2
const FOCUS: Readonly<Record<GrowthPlace, ActivityFocus>> = { orchard: 'upper', lighthouse: 'balance' }

export interface PlaceGrowth {
  place: GrowthPlace
  sessions: number
  /** 0 = green trees / a small tower, 4 = in full bloom / full height. */
  level: number
  /** Sessions still missing for the next level; null at the top. */
  toNext: number | null
  /** 0–1 between this level and the next. */
  share: number
  /** Who helped, most sessions first. */
  helpers: ReadonlyArray<{ memberId: string; sessions: number }>
}
export interface IslandGrowth { orchard: PlaceGrowth; lighthouse: PlaceGrowth; lanterns: LanternRound }

export function growthLevel(sessions: number): number { return GROWTH_AT.filter((needed) => sessions >= needed).length }

function placeGrowth(place: GrowthPlace, activities: readonly FamilyActivity[]): PlaceGrowth {
  const perDay = new Map<string, number>()
  const perMember = new Map<string, number>()
  for (const activity of activities) {
    if (!activity.focus.includes(FOCUS[place])) continue
    const key = `${activity.memberId}|${dayKey(activity.at)}`
    const count = perDay.get(key) ?? 0
    if (count >= PER_DAY) continue
    perDay.set(key, count + 1)
    perMember.set(activity.memberId, (perMember.get(activity.memberId) ?? 0) + 1)
  }
  const sessions = [...perMember.values()].reduce((sum, count) => sum + count, 0)
  const level = growthLevel(sessions)
  const from = level === 0 ? 0 : GROWTH_AT[level - 1]
  const to = GROWTH_AT[level]
  return {
    place, sessions, level, toNext: to === undefined ? null : to - sessions, share: to === undefined ? 1 : (sessions - from) / (to - from),
    helpers: [...perMember].map(([memberId, count]) => ({ memberId, sessions: count })).sort((a, b) => b.sessions - a.sessions),
  }
}

export function islandGrowth(activities: readonly FamilyActivity[], now = Date.now()): IslandGrowth {
  return { orchard: placeGrowth('orchard', activities), lighthouse: placeGrowth('lighthouse', activities), lanterns: lanternRound(activities, now) }
}

const PLACE_TEXT: Readonly<Record<GrowthPlace, { name: string; levels: readonly string[]; how: string }>> = {
  orchard: { name: '果园', levels: ['还没开花', '开了第一枝', '开了小半', '开了大半', '满树都开了'], how: '练肩臂，果树开花' },
  lighthouse: { name: '灯塔', levels: ['还是座小灯塔', '高了一层', '高了两层', '高了三层', '长到最高了'], how: '练平衡，灯塔长高' },
}
export function growthName(place: GrowthPlace): string { return PLACE_TEXT[place].name }
export function growthState(growth: PlaceGrowth): string { return PLACE_TEXT[growth.place].levels[growth.level] }
export function growthHint(growth: PlaceGrowth): string {
  if (growth.toNext === null) return `全家一起练了 ${growth.sessions} 次`
  return growth.sessions === 0 ? PLACE_TEXT[growth.place].how : `再练 ${growth.toNext} 次就变样`
}
