import { createRecordList, isFiniteNumber } from '../demoData/recordList'

/** 今日活力快筛: arms overhead, 20 s of squats, 10 s on one leg. Kept per person, compared only with oneself. */
export const VITALITY_STORAGE_KEY = 'formpilot.vitality:v1'

export type VitalityLevel = 'great' | 'steady' | 'gentle'
export type BalanceStance = 'one-leg' | 'two-feet'

export interface VitalityMeasures {
  /** Highest point both arms reached, degrees from hanging down (180 = straight up). */
  reach: { left: number; right: number } | null
  /** Squats in 20 seconds, how deep (share of the leg length) and how even (0–1). */
  squat: { reps: number; depth: number; evenness: number } | null
  /** Seconds held on each foot, best try, at most 10; null for a side that was not tried. */
  balance: { left: number | null; right: number | null; stance: BalanceStance } | null
}

export interface VitalityRecord {
  version: 1
  id: string
  startedAt: number
  endedAt: number
  measures: VitalityMeasures
  level: VitalityLevel
  /** Said "not feeling well" before the check: no movement was asked for. */
  rested?: boolean
}

const LEVELS: ReadonlyArray<VitalityLevel> = ['great', 'steady', 'gentle']

const secondsOrNull = (value: unknown) => value === null || isFiniteNumber(value)

export function isVitalityRecord(value: unknown): value is VitalityRecord {
  const row = value as VitalityRecord | null
  if (!row || typeof row !== 'object' || row.version !== 1 || typeof row.id !== 'string' || !LEVELS.includes(row.level)) return false
  if (!isFiniteNumber(row.startedAt) || !isFiniteNumber(row.endedAt) || !row.measures || typeof row.measures !== 'object') return false
  const { reach, squat, balance } = row.measures
  return (reach === null || (!!reach && isFiniteNumber(reach.left) && isFiniteNumber(reach.right)))
    && (squat === null || (!!squat && isFiniteNumber(squat.reps) && isFiniteNumber(squat.depth) && isFiniteNumber(squat.evenness)))
    && (balance === null || (!!balance && secondsOrNull(balance.left) && secondsOrNull(balance.right) && (balance.stance === 'one-leg' || balance.stance === 'two-feet')))
}

export function createVitalityId(now: number): string { return `check-${now}-${Math.random().toString(36).slice(2, 8)}` }

export const vitalityRecords = createRecordList<VitalityRecord>(VITALITY_STORAGE_KEY, isVitalityRecord)

export function sameLocalDay(a: number, b: number): boolean { return new Date(a).toDateString() === new Date(b).toDateString() }

/** Today's latest check of a person, if there is one. */
export function checkOfToday(now: number, memberId?: string): VitalityRecord | null {
  const latest = vitalityRecords.list(memberId)[0]
  return latest && sameLocalDay(latest.startedAt, now) ? latest : null
}
