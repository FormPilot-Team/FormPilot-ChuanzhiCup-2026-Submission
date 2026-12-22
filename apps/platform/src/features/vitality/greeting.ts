import type { FamilyRole } from '../family/familyStore'

/** Time of day in the words people use. */
export type DayPart = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night'
export function dayPart(now: number): DayPart {
  const hour = new Date(now).getHours()
  return hour < 5 ? 'night' : hour < 11 ? 'morning' : hour < 13 ? 'noon' : hour < 18 ? 'afternoon' : hour < 23 ? 'evening' : 'night'
}
export const DAY_TEXT: Readonly<Record<DayPart, string>> = { morning: '早上好', noon: '中午好', afternoon: '下午好', evening: '晚上好', night: '夜深了' }

/** "爷爷，" + "早上好。": the recorded name line only for the names people really say. */
const NAME_LINES: Readonly<Partial<Record<FamilyRole, string>>> = { grandpa: 'name_grandpa', grandma: 'name_grandma', dad: 'name_dad', mum: 'name_mum', boy: 'name_kid', girl: 'name_kid' }
export function greetingLines(role: FamilyRole, now: number): string[] {
  const name = NAME_LINES[role]
  return [...(name ? [name] : []), `day_${dayPart(now)}`]
}
export const LEVEL_LINES = { great: 'level_great', steady: 'level_steady', gentle: 'level_gentle' } as const
