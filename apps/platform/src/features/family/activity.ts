import type { ExerciseId } from '../exercises/types'
import { isPrimaryCustomRecord } from '../history/customHistory'
import { isPrimaryHistorySession } from '../history/TrainingHistory'
import { isPrimaryRoutineRecord } from '../history/routineHistory'
import { readGames } from '../island/session'
import { recordStorage } from '../demoData/recordStorage'
import { lessonSessions } from '../lessons/session'
import { LocalStorageRoutineSessionRepository } from '../routines/session/RoutineSessionRepository'
import type { RoutineId } from '../routines/types'
import { LocalStorageTrainingSessionRepository } from '../training/LocalStorageTrainingSessionRepository'
import { vitalityRecords } from '../vitality/store'
import { LocalStorageCustomSessionRepository } from '../workshop/session'
import { getFamily, type FamilyMember } from './familyStore'
import { FIRST_MEMBER_ID } from './memberScope'

/**
 * What the whole family did, read from everybody's own records. One line per finished activity: who, when, and which
 * part of the island it feeds. Home, 今日 and the island all use this, so they never disagree.
 */
/** `day`: this person moved on that day, but the record itself has made room for newer ones. */
export type ActivityKind = 'training' | 'routine' | 'custom' | 'lesson' | 'check' | 'game' | 'day'
/** 颈肩 lets the orchard bloom, 腿和平衡 makes the lighthouse grow. */
export type ActivityFocus = 'neck' | 'balance'

export interface FamilyActivity {
  memberId: string
  at: number
  kind: ActivityKind
  focus: readonly ActivityFocus[]
  /** Which game, routine, lesson or own action it was. */
  contentId?: string
}

const EXERCISE_FOCUS: Readonly<Record<ExerciseId, ActivityFocus>> = {
  shoulder_rotation: 'neck', overhead_raise: 'neck', lateral_raise: 'neck', step_jack: 'balance', squat: 'balance', knee_raise: 'balance',
}
const ROUTINE_FOCUS: Readonly<Record<RoutineId, ActivityFocus>> = { baduanjin: 'neck', yijinjing: 'neck', taijiquan: 'balance', wuqinxi: 'balance' }
const LEG_GAMES = new Set(['racing', 'lion', 'rhythm'])
const LESSON_FOCUS: Readonly<Record<string, ActivityFocus>> = { 'neck-shoulder': 'neck' }

function safely<T>(read: () => T[]): T[] { try { return read() } catch { return [] } }

export function memberActivities(memberId: string, now = Date.now()): FamilyActivity[] {
  const rows: FamilyActivity[] = []
  const add = (at: number, kind: ActivityKind, focus: Iterable<ActivityFocus>, contentId?: string) => { if (at <= now) rows.push({ memberId, at, kind, focus: [...new Set(focus)], ...(contentId ? { contentId } : {}) }) }
  for (const session of safely(() => new LocalStorageTrainingSessionRepository(memberId).list())) {
    if (isPrimaryHistorySession(session) && session.courseStatus === 'completed') add(session.startedAt, 'training', session.exercises.map((exercise) => EXERCISE_FOCUS[exercise.exerciseId]).filter(Boolean))
  }
  for (const record of safely(() => new LocalStorageRoutineSessionRepository(memberId).list())) {
    if (isPrimaryRoutineRecord(record) && record.outcome === 'completed') add(record.startedAt, 'routine', [ROUTINE_FOCUS[record.programId]], record.programId)
  }
  for (const record of safely(() => new LocalStorageCustomSessionRepository(memberId).list())) {
    if (isPrimaryCustomRecord(record) && record.outcome === 'completed') add(record.startedAt, 'custom', record.bodyArea === 'upper' ? ['neck'] : record.bodyArea === 'lower' ? ['balance'] : ['neck', 'balance'], record.actionId)
  }
  for (const record of lessonSessions.list(memberId)) if (record.outcome === 'completed') add(record.startedAt, 'lesson', [LESSON_FOCUS[record.lessonId] ?? 'neck'], record.lessonId)
  for (const record of vitalityRecords.list(memberId)) if (!record.rested) add(record.startedAt, 'check', ['balance'])
  const storage = recordStorage(memberId)
  if (storage) for (const row of safely(() => readGames(storage, now))) add(Date.parse(row.playedAt), 'game', [LEG_GAMES.has(row.gameId) ? 'balance' : 'neck'], row.gameId)
  return rows
}

export function familyActivities(members: readonly Pick<FamilyMember, 'id'>[] = getFamily().members, now = Date.now()): FamilyActivity[] {
  const rows = members.flatMap((member) => memberActivities(member.id, now))
  return [...rows, ...forgottenDays(rows, members)].sort((a, b) => a.at - b.at)
}

export function dayKey(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}
function startOfDay(key: string): number {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day).getTime()
}

/** Who moved on which day: day → member ids. */
const DAYS_KEY = 'formpilot.family-days:v1'
function readDays(text: string | null | undefined): Map<string, string[]> {
  try {
    const value: unknown = JSON.parse(text ?? '{}')
    return new Map(Object.entries(value && typeof value === 'object' ? value : {}).filter((row): row is [string, string[]] => Number.isFinite(startOfDay(row[0])) && Array.isArray(row[1])))
  } catch { return new Map() }
}

/**
 * Every list of records is limited, so after some months the oldest rows go. The days are remembered here: otherwise a
 * new day would push out an old one, and the seven lanterns would stop where they are. Somebody who left is forgotten.
 */
function forgottenDays(rows: readonly FamilyActivity[], members: readonly Pick<FamilyMember, 'id'>[]): FamilyActivity[] {
  const storage = recordStorage(FIRST_MEMBER_ID)
  if (!storage) return []
  const text = storage.getItem(DAYS_KEY)
  const family = new Set(getFamily().members.map((member) => member.id))
  const days = new Map([...readDays(text)].map(([key, who]) => [key, who.filter((id) => family.has(id))] as const).filter(([, who]) => who.length > 0).map(([key, who]) => [key, new Set(who)]))
  const recorded = new Set(rows.map((row) => `${row.memberId} ${dayKey(row.at)}`))
  const asked = new Set(members.map((member) => member.id))
  const forgotten = [...days].flatMap(([key, who]) => [...who].filter((id) => asked.has(id) && !recorded.has(`${id} ${key}`)).map((memberId): FamilyActivity => ({ memberId, at: startOfDay(key), kind: 'day', focus: [] })))
  for (const row of rows) if (family.has(row.memberId)) days.set(dayKey(row.at), (days.get(dayKey(row.at)) ?? new Set()).add(row.memberId))
  const next = JSON.stringify(Object.fromEntries([...days].map(([key, who]) => [key, [...who]])))
  if (days.size && next !== text) try { storage.setItem(DAYS_KEY, next) } catch { /* full: the records themselves still count */ }
  return forgotten
}

/** Who already did something today. */
export function movedToday(activities: readonly FamilyActivity[], now = Date.now()): Set<string> {
  const today = dayKey(now)
  return new Set(activities.filter((activity) => dayKey(activity.at) === today).map((activity) => activity.memberId))
}

export const LANTERNS = 7
export interface LanternDay { key: string; at: number; memberIds: string[] }
export interface LanternRound {
  /** The days that lit a lantern in this round, oldest first (at most seven). */
  days: LanternDay[]
  /** All seven are lit: the island holds its lantern festival today. */
  festival: boolean
  litToday: boolean
}

/**
 * 七盏灯: every day somebody in the family moves lights one lantern; the seventh brings the festival, then a new round
 * begins. A missed day costs nothing.
 */
export function lanternRound(activities: readonly FamilyActivity[], now = Date.now()): LanternRound {
  const days = new Map<string, LanternDay>()
  for (const activity of activities) {
    const key = dayKey(activity.at)
    const day = days.get(key) ?? { key, at: activity.at, memberIds: [] }
    if (!day.memberIds.includes(activity.memberId)) day.memberIds.push(activity.memberId)
    days.set(key, day)
  }
  const all = [...days.values()].sort((a, b) => a.at - b.at)
  const litToday = days.has(dayKey(now))
  const rest = all.length % LANTERNS
  const count = rest === 0 && all.length > 0 && litToday ? LANTERNS : rest
  return { days: count ? all.slice(-count) : [], festival: count === LANTERNS, litToday }
}
