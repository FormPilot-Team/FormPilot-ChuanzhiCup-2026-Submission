import { ROUTINE_PROGRAMS, findRoutineProgram } from '../../routines/programs'
import { chapterDisplayName } from '../../routines/scope'
import type { RoutineProgram } from '../../routines/types'

/**
 * Time plans are computed here, not by the model: small models add minutes up wrongly (「共约 18 分钟」 for items that sum
 * to 12). The model only explains the finished schedule.
 */
export interface ScheduleItem { title: string; minutes: number }
export interface Schedule { budget: number; assumed: boolean; learning: boolean; heading: string; titles: string[]; lines: string[]; total: number }

const CN = '零一二两三四五六七八九十百俩半'
const DIGIT: Record<string, number> = { 零: 0, 一: 1, 二: 2, 两: 2, 俩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

function chineseNumber(value: string): number {
  if (/^\d/u.test(value)) return Number(value)
  if (value === '半') return 0.5
  let total = 0
  let current = 0
  for (const char of value) {
    if (char === '十') { total += (current || 1) * 10; current = 0 } else if (char === '百') { total += (current || 1) * 100; current = 0 } else current = DIGIT[char] ?? 0
  }
  return total + current
}

/** Minutes the user has today: 「只剩八分钟」 → 8. Times about the past or another day (「以前每天四十分钟」「原来那半小时」) do not count. */
export function minutesAvailable(question: string): number | null {
  const pattern = new RegExp(`(\\d+(?:\\.\\d+)?|[${CN}]+)\\s*(?:个)?(分钟|小时|钟头|刻钟)`, 'gu')
  let found: number | null = null
  for (const match of question.matchAll(pattern)) {
    const before = question.slice(Math.max(0, match.index - 9), match.index)
    if (/(以前|原来|之前|平时|从前|补|睡)/u.test(before)) continue
    const unit = match[2] === '分钟' ? 1 : match[2] === '刻钟' ? 15 : 60
    const minutes = Math.round(chineseNumber(match[1]) * unit)
    if (minutes >= 3 && minutes <= 120) found = minutes
  }
  return found
}

const minutesOf = (seconds: number): number => Math.max(1, Math.round(seconds / 60))

/** The routine the user asks to practise (「想换五禽戏」), not one they merely mention. */
export function wantedProgram(question: string): RoutineProgram | null {
  const matches = [...question.matchAll(/(?:换成?|改练|想练|想学|练一?练|来一?套)[^，。？！]{0,4}(八段锦|太极|五禽戏|易筋经)/gu)]
  const name = matches[matches.length - 1]?.[1]
  return name ? ROUTINE_PROGRAMS.find((program) => program.title.startsWith(name.slice(0, 2))) ?? null : null
}

/** The first movements of a routine, for someone who picks it themselves. */
export function programItems(program: RoutineProgram, count = 5): ScheduleItem[] {
  return program.chapters.filter((chapter) => chapter.kind === 'form').slice(0, count)
    .map((chapter) => ({ title: `${program.title} · ${chapterDisplayName(chapter)}`, minutes: minutesOf(chapter.endSeconds - chapter.startSeconds) }))
}

/** Single movements of a recommendation (whole routines and games have no place in a short plan). */
export function recommendedItems(slate: ReadonlyArray<{ kind: string; title: string }>): ScheduleItem[] {
  return slate.flatMap((item) => {
    if (item.kind !== '功法章节') return []
    for (const program of ROUTINE_PROGRAMS) {
      const chapter = program.chapters.find((entry) => item.title === `${program.title} · ${entry.name}` || item.title === `${program.title} · ${chapterDisplayName(entry)}` || (item.title.startsWith(program.title) && item.title.endsWith(entry.name)))
      if (chapter && chapter.kind === 'form') return [{ title: item.title, minutes: minutesOf(chapter.endSeconds - chapter.startSeconds) }]
    }
    return []
  })
}

export const DEFAULT_MINUTES = 10
/** Not slept or worn out, and no time given: a few easy minutes at most. */
export const TIRED_MINUTES = 5

/** Warm-up, a few movements in the given order, wind-down; never longer than the budget and never sped up. */
export function buildSchedule(items: readonly ScheduleItem[], minutes: number | null, options: { assumedMinutes?: number; heading?: string; learning?: boolean } = {}): Schedule | null {
  if (!items.length) return null
  const budget = minutes ?? options.assumedMinutes ?? DEFAULT_MINUTES
  const edge = budget >= 12 ? 2 : 1
  // A little slack for reading the screen and resting between movements.
  const room = Math.max(1, budget - edge * 2 - (budget >= 12 ? 2 : budget >= 6 ? 1 : 0))
  // Someone new to a routine repeats a few movements instead of meeting many.
  const most = budget < 8 ? 2 : budget < 18 || options.learning ? 3 : 5
  const picked: Array<{ item: ScheduleItem; times: number }> = []
  let used = 0
  for (const item of items) {
    if (picked.length === most || used + item.minutes > room) continue
    picked.push({ item, times: 1 })
    used += item.minutes
  }
  if (!picked.length) return null
  for (let round = 0; round < 3; round += 1) {
    for (const entry of picked) {
      if (used + entry.item.minutes > room || entry.times >= (options.learning ? 4 : 3)) continue
      entry.times += 1
      used += entry.item.minutes
    }
  }
  const total = used + edge * 2
  return {
    budget, assumed: minutes === null, learning: options.learning === true, total, titles: picked.map(({ item }) => item.title),
    heading: (minutes === null && options.heading) || (minutes === null ? `先按 ${budget} 分钟轻练：` : '可以这样练：'),
    lines: [
      `慢慢活动肩颈、手腕和脚踝，约 ${edge} 分钟`,
      ...picked.map(({ item, times }) => `${item.title}，练 ${times} 遍，约 ${item.minutes * times} 分钟`),
      `放松、慢走，约 ${edge} 分钟`,
    ],
  }
}

export function scheduleText(schedule: Schedule): string {
  return [
    schedule.assumed ? `用户没有说有多少时间，先按 ${schedule.budget} 分钟轻练排：` : `按用户的 ${schedule.budget} 分钟排好：`,
    ...schedule.lines.map((line, index) => `${index + 1}. ${line}`),
    `合计约 ${schedule.total} 分钟。`,
  ].join('\n')
}

export function programOverview(id: string): string | null {
  const program = findRoutineProgram(id)
  if (!program) return null
  return `${program.title}：全套约 ${minutesOf(program.video.durationSeconds)} 分钟，共 ${program.chapters.filter((chapter) => chapter.kind === 'form').length} ${program.formUnit}（${program.chapters.filter((chapter) => chapter.kind === 'form').map(chapterDisplayName).join('、')}）。`
}
