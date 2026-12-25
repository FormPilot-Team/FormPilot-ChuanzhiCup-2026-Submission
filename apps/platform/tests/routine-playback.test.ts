import { describe, expect, it } from 'vitest'
import { inRoutineRelaxation, RoutinePlaybackClock } from '../src/features/routines/playback'
import { getRoutineProgram, ROUTINE_PROGRAMS } from '../src/features/routines/programs'
import { createRoutineCourse } from '../src/features/routines/routineCourse'

describe('routine playback clock', () => {
  it.each(ROUTINE_PROGRAMS.map((program) => program.id))('%s plays to the last frame of its film', (id) => {
    const program = getRoutineProgram(id)
    const end = program.video.durationSeconds
    expect(createRoutineCourse(program, { kind: 'full' }).steps[0].endSeconds).toBe(end)
    expect(createRoutineCourse(program, { kind: 'form', chapterId: program.chapters.at(-1)!.id }).steps[0].endSeconds).toBe(end)
    const clock = new RoutinePlaybackClock(0, end)
    clock.seek(end - 0.05)
    clock.advance({ now: 20, playing: true, rate: 1, mediaSeconds: end + 0.02 })
    expect(clock.seconds).toBe(end)
    // the decoder may stop a few milliseconds before the declared end
    clock.seek(end - 0.05)
    clock.advance({ now: 40, playing: true, rate: 1, mediaSeconds: end - 0.03, mediaEnded: true })
    expect(clock.seconds).toBe(end)
  })

  it('only marks the hand and face rubbing at the end of Wuqinxi as unscored relaxation', () => {
    const at = (id: Parameters<typeof getRoutineProgram>[0], seconds: number) => inRoutineRelaxation(getRoutineProgram(id), seconds)
    expect([at('wuqinxi', 783.5), at('wuqinxi', 783.6), at('wuqinxi', 822)]).toEqual([false, true, true])
    expect([at('yijinjing', 765), at('baduanjin', 728), at('taijiquan', 340)]).toEqual([false, false, false])
  })

  it('follows the film through the relaxation and stands still while it is paused', () => {
    const clock = new RoutinePlaybackClock(697, 822.5)
    clock.seek(783.55)
    expect(clock.advance({ now: 10, playing: true, rate: 1, mediaSeconds: 783.62 }).mediaMs).toBeCloseTo(70)
    expect(clock.advance({ now: 110, playing: false, rate: 1, mediaSeconds: 783.62 }).mediaMs).toBe(0)
    expect(clock.seconds).toBeCloseTo(783.62)
  })

  it('preserves the cursor while media is unavailable and gives no playback credit for a seek', () => {
    const clock = new RoutinePlaybackClock(0, 822.5)
    clock.seek(44)
    expect(clock.advance({ now: 500, playing: true, rate: 1 })).toEqual({ from: 44, mediaMs: 0 })
    clock.advance({ now: 520, playing: true, rate: 1, mediaSeconds: 43.98 })
    expect(clock.seconds).toBe(44)
    expect(clock.advance({ now: 540, playing: true, rate: 1, mediaSeconds: 44.02 }).mediaMs).toBeCloseTo(20)
    clock.seek(815)
    expect(clock.advance({ now: 900, playing: true, rate: 1 }).mediaMs).toBe(0)
    expect(clock.seconds).toBe(815)
  })
})
