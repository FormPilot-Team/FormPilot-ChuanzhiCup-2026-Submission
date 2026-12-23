import { scopeTitle } from '../routines/scope'
import { freeTrainingLabel } from '../training/trainingScope'
import { historyScoreText, type TrainingHistoryItem } from './TrainingHistory'
import { lessonHeadline, type LessonSessionRecord } from '../lessons/session'
import type { CustomHistoryItem } from './customHistory'
import type { RoutineHistoryItem } from './routineHistory'

/** Product name of Smart Training's full six-exercise course. */
export const WARM_UP_COURSE_TITLE = '热身训练 · 完整训练'

/** One training history across modes, newest first. Each kind keeps its own data and report. */
export type HistoryEntry =
  | { kind: 'smart'; id: string; startedAt: number; incomplete: boolean; smart: TrainingHistoryItem }
  | { kind: 'routine'; id: string; startedAt: number; incomplete: boolean; routine: RoutineHistoryItem }
  | { kind: 'custom'; id: string; startedAt: number; incomplete: boolean; custom: CustomHistoryItem }
  | { kind: 'lesson'; id: string; startedAt: number; incomplete: boolean; lesson: LessonSessionRecord }

export function mergeHistoryEntries(smart: readonly TrainingHistoryItem[], routine: readonly RoutineHistoryItem[], custom: readonly CustomHistoryItem[] = [], lessons: readonly LessonSessionRecord[] = []): HistoryEntry[] {
  const entries: HistoryEntry[] = [
    ...smart.map((item) => ({ kind: 'smart' as const, id: item.session.id, startedAt: item.session.startedAt, incomplete: item.incomplete, smart: item })),
    ...routine.map((item) => ({ kind: 'routine' as const, id: item.record.id, startedAt: item.record.startedAt, incomplete: item.incomplete, routine: item })),
    ...custom.map((item) => ({ kind: 'custom' as const, id: item.record.id, startedAt: item.record.startedAt, incomplete: item.incomplete, custom: item })),
    ...lessons.map((record) => ({ kind: 'lesson' as const, id: record.id, startedAt: record.startedAt, incomplete: record.outcome !== 'completed', lesson: record })),
  ]
  return entries.sort((left, right) => right.startedAt - left.startedAt || (left.id === right.id ? 0 : left.id < right.id ? 1 : -1))
}

/** Label of the user's own actions wherever a category is named. */
export const CUSTOM_ACTION_CATEGORY = '我的动作'
export const LESSON_CATEGORY = '短课'

/** What was trained, as History and Home name it (e.g. 热身训练 · 完整训练, 八段锦 · 整套跟练, 我的动作 · 侧平举). */
export function historyEntryTitle(entry: HistoryEntry): string {
  if (entry.kind === 'lesson') return `${LESSON_CATEGORY} · ${entry.lesson.title}`
  if (entry.kind === 'custom') return `${CUSTOM_ACTION_CATEGORY} · ${entry.custom.record.actionName}`
  if (entry.kind === 'smart') {
    const { scope } = entry.smart
    return scope.kind === 'free_training' ? freeTrainingLabel(scope.exerciseId) : WARM_UP_COURSE_TITLE
  }
  return scopeTitle(entry.routine.report.program, entry.routine.record.scope)
}

/** The entry's own one-line result, exactly as its report states it. */
export function historyEntryHeadline(entry: HistoryEntry): string {
  if (entry.kind === 'lesson') return lessonHeadline(entry.lesson)
  if (entry.kind === 'custom') return entry.custom.report.headline
  if (entry.kind === 'smart') return historyScoreText(entry.smart.analysis, entry.smart.scope)
  return entry.routine.report.headline
}

/** Which product mode the entry belongs to; used for filters and the coach context. */
export function historyEntryModeId(entry: HistoryEntry): string {
  if (entry.kind === 'lesson') return entry.lesson.lessonId
  if (entry.kind === 'custom') return 'custom-action'
  return entry.kind === 'smart' ? 'smart-training' : entry.routine.record.programId
}
