import { createRecordList, isFiniteNumber } from '../demoData/recordList'

/** A finished (or left) short lesson. Steps hold what was done, the range what the head reached in this session. */
export const LESSON_SESSION_KEY = 'formpilot.lesson-sessions:v1'

export interface LessonStepResult { id: string; done: number; target: number }
export interface LessonRange { turnLeft: number | null; turnRight: number | null; tiltLeft: number | null; tiltRight: number | null }
export interface LessonSessionRecord {
  version: 1
  id: string
  lessonId: string
  title: string
  startedAt: number
  endedAt: number
  activeMs: number
  outcome: 'completed' | 'incomplete'
  steps: LessonStepResult[]
  /** Degrees; null when this session did not measure it. */
  range: LessonRange
}

const RANGE_KEYS = ['turnLeft', 'turnRight', 'tiltLeft', 'tiltRight'] as const

export function isLessonSessionRecord(value: unknown): value is LessonSessionRecord {
  const row = value as LessonSessionRecord | null
  return !!row && typeof row === 'object' && row.version === 1 && typeof row.id === 'string' && row.id.startsWith(LESSON_ID_PREFIX)
    && typeof row.lessonId === 'string' && typeof row.title === 'string'
    && isFiniteNumber(row.startedAt) && isFiniteNumber(row.endedAt) && isFiniteNumber(row.activeMs) && row.activeMs >= 0
    && (row.outcome === 'completed' || row.outcome === 'incomplete')
    && Array.isArray(row.steps) && row.steps.every((step) => !!step && typeof step.id === 'string' && isFiniteNumber(step.done) && isFiniteNumber(step.target))
    && !!row.range && RANGE_KEYS.every((key) => row.range[key] === null || isFiniteNumber(row.range[key]))
}

const LESSON_ID_PREFIX = 'lesson-'
export function createLessonSessionId(now: number): string { return `${LESSON_ID_PREFIX}${now}-${Math.random().toString(36).slice(2, 8)}` }
export function isLessonSessionId(id: string): boolean { return id.startsWith(LESSON_ID_PREFIX) }

/** The one line a list shows: how far the head turned, or else how much of the lesson was done. */
export function lessonHeadline(record: LessonSessionRecord): string {
  const { turnLeft, turnRight } = record.range
  if (record.outcome === 'completed' && turnLeft !== null && turnRight !== null) return `转头 左 ${Math.round(turnLeft)}° 右 ${Math.round(turnRight)}°`
  return `做完 ${record.steps.filter((step) => step.target > 0 && step.done >= step.target).length} / ${record.steps.length} 个动作`
}

export const lessonSessions = createRecordList<LessonSessionRecord>(LESSON_SESSION_KEY, isLessonSessionRecord)
