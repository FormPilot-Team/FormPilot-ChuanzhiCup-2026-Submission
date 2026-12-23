import type { FamilyRole } from '../family/familyStore'

/** Time of day in the words people use. */
export type DayPart = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night'
export function dayPart(now: number): DayPart {
  const hour = new Date(now).getHours()
  return hour < 5 ? 'night' : hour < 11 ? 'morning' : hour < 13 ? 'noon' : hour < 18 ? 'afternoon' : hour < 23 ? 'evening' : 'night'
}
export const DAY_TEXT: Readonly<Record<DayPart, string>> = { morning: '早上好', noon: '中午好', afternoon: '下午好', evening: '晚上好', night: '夜深了' }

/** 「爷爷，早上好呀」 is recorded as one sentence for every name people really say, so it sounds like a greeting. */
const NAMES: Readonly<Partial<Record<FamilyRole, string>>> = { grandpa: 'grandpa', grandma: 'grandma', dad: 'dad', mum: 'mum', boy: 'kid', girl: 'kid' }
/** What is said to somebody who comes in; late at night only 「轻轻动两下，就早点睡吧」. */
export function welcomeLines(role: FamilyRole, now: number, checked: boolean): string[] {
  const part = dayPart(now)
  const name = NAMES[role]
  const hello = `day_${part}${name ? `_${name}` : ''}`
  return part === 'night' ? [hello] : [hello, checked ? 'cards_ready' : 'today_check']
}
export const LEVEL_LINES = { great: 'level_great', steady: 'level_steady', gentle: 'level_gentle' } as const
