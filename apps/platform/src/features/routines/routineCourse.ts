import type { CourseSnapshot, CourseTimeline } from '../course/CourseController'
import type { VoiceGuideEvent } from '../voice/VoiceGuidePolicy'
import { companionGreeting, say } from '../voice/companion/pack'
import type { FollowAlongRegion } from './followAlong/matcher'
import { scopeBounds, type ScopeBounds } from './scope'
import { routinePlaybackEnd } from './playback'
import type { RoutineProgram, RoutineScope } from './types'

/** 跟练作为单步课程运行在公共 CourseController 上；进度取标准视频在范围内的位置，由视频而不是动作决定节奏 */
export interface RoutineCourseStep extends ScopeBounds {
  scope: RoutineScope
}

export function createRoutineCourse(program: RoutineProgram, scope: RoutineScope, fast = false): CourseTimeline<RoutineCourseStep> {
  const bounds = scopeBounds(program, scope)
  return {
    countdownSeconds: fast ? 0.1 : 3,
    transitionMs: fast ? 300 : 1500,
    steps: [{ scope, ...bounds, endSeconds: Math.min(bounds.endSeconds, routinePlaybackEnd(program)) }],
  }
}

export function routineCourseProgress(step: RoutineCourseStep, videoSeconds: number): { progress: number; target: number } {
  const target = step.endSeconds - step.startSeconds
  return { progress: Math.max(0, videoSeconds - step.startSeconds), target }
}

const COUNTDOWN_TEXT: Readonly<Record<number, string>> = { 3: '三', 2: '二', 1: '一' }

/** `visit`: how many sessions this browser already holds; the greeting changes with it. */
export function routinePreparationVoice(program: RoutineProgram, scope: RoutineScope, visit = 0): string {
  return say(companionGreeting(visit), `prog_${program.id}`, scope.kind === 'form' ? 'prog_one' : undefined, 'frame_full', 'start_gesture')
}

/** 课程状态变化的语音事件。 */
export function deriveRoutineVoiceEvents(
  before: CourseSnapshot | undefined,
  after: CourseSnapshot,
  program: RoutineProgram,
  scope: RoutineScope,
  at: number,
  options: { visit?: number; closing?: string } = {},
): VoiceGuideEvent[] {
  const events: VoiceGuideEvent[] = []
  if (!before && after.state === 'PREPARING') events.push({ kind: 'preparation', text: routinePreparationVoice(program, scope, options.visit), at })
  if (after.state === 'COUNTDOWN' && (before?.state !== 'COUNTDOWN' || before.countdown !== after.countdown) && COUNTDOWN_TEXT[after.countdown]) {
    events.push({ kind: 'countdown', text: COUNTDOWN_TEXT[after.countdown], at })
  }
  if (after.state === 'ACTIVE' && before?.state !== 'ACTIVE' && before?.state !== 'PAUSED') {
    events.push({ kind: 'start', text: say('start_follow'), at })
  }
  if (after.state === 'COURSE_COMPLETE' && before?.state !== 'COURSE_COMPLETE') {
    events.push({ kind: 'course_complete', text: options.closing ?? say('done_follow', 'cool'), at })
  }
  return events
}

/** What the coach says when the last movement ends, read from the same report the person is about to open. */
export function routineClosingVoice(report?: { similarity: number | null; band: string | null; weakestRegion: FollowAlongRegion | null; regions: Record<FollowAlongRegion, number | null> }): string {
  if (!report || report.similarity === null) return say('done_follow', 'cool')
  const weakest = report.weakestRegion
  const focus = weakest && report.regions[weakest] !== null && (report.regions[weakest] as number) <= report.similarity - 5 ? `focus_${weakest}` : undefined
  return say(report.band === 'high' ? 'sum_high' : report.band === 'fair' ? 'sum_mid' : 'sum_low', focus, 'done_follow', 'cool')
}
