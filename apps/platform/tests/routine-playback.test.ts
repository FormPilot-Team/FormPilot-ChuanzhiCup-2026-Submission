import { describe, expect, it } from 'vitest'
import { demonstrationEnd, RoutinePlaybackClock, routinePlaybackEnd } from '../src/features/routines/playback'
import { getRoutineProgram } from '../src/features/routines/programs'
import { createRoutineCourse } from '../src/features/routines/routineCourse'

describe('routine playback clock', () => {
  it('keeps the reference manifest and trims the effective Yijinjing chapter and playback end', () => {
    const program = getRoutineProgram('yijinjing')
    expect(program.video.durationSeconds).toBe(765.5)
    expect(routinePlaybackEnd(program)).toBe(763.13)
    expect(createRoutineCourse(program, { kind: 'form', chapterId: 'yjj-close' }).steps[0].endSeconds).toBe(763.13)
    const clock = new RoutinePlaybackClock(0, 763.13, 763.13)
    clock.seek(763.08)
    clock.advance({ now: 20, playing: true, rate: 1, mediaSeconds: 763.133 })
    expect(clock.seconds).toBe(763.13)
  })

  it('spans both phases of Wuqinxi and advances relaxation only while playing in the foreground', () => {
    const program = getRoutineProgram('wuqinxi')
    const clock = new RoutinePlaybackClock(697, routinePlaybackEnd(program), demonstrationEnd(program))
    clock.seek(783.55)
    const media = clock.advance({ now: 10, playing: true, rate: 1, mediaSeconds: 783.62 })
    expect(media.mediaMs).toBeCloseTo(50)
    expect(clock.seconds).toBe(783.6)
    expect(clock.advance({ now: 110, playing: true, rate: 1 }).relaxationMs).toBeCloseTo(100)
    expect(clock.advance({ now: 4210, playing: true, rate: 1 }).relaxationMs).toBe(0)
    expect(clock.advance({ now: 4310, playing: false, rate: 1 }).relaxationMs).toBe(0)
    expect(clock.advance({ now: 4410, playing: true, rate: 1 }).relaxationMs).toBe(0)
    expect(clock.seconds).toBeCloseTo(783.7)
  })

  it('preserves the cursor while media is unavailable and gives no playback credit for a seek', () => {
    const clock = new RoutinePlaybackClock(0, 822.5, 783.6)
    clock.seek(44)
    expect(clock.advance({ now: 500, playing: true, rate: 1 })).toEqual({ from: 44, mediaMs: 0, relaxationMs: 0 })
    clock.advance({ now: 520, playing: true, rate: 1, mediaSeconds: 43.98 })
    expect(clock.seconds).toBe(44)
    expect(clock.advance({ now: 540, playing: true, rate: 1, mediaSeconds: 44.02 }).mediaMs).toBeCloseTo(20)
    clock.seek(815)
    expect(clock.advance({ now: 900, playing: true, rate: 1 }).relaxationMs).toBe(0)
    expect(clock.seconds).toBe(815)
  })
})
