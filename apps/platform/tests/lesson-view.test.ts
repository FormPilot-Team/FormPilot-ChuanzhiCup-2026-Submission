import { beforeEach, describe, expect, it } from 'vitest'
import { HeadShoulderEngine } from '@formpilot/motion-core'
import { LessonRunner, lessonVoice, type LessonState } from '@formpilot/motion-core/lesson-runner'
import { render } from '@formpilot/motion-core/test/synthetic.js'
import { historyEntryDigest } from '../src/features/aiCoach/digests'
import { historyEntryHeadline, historyEntryTitle, mergeHistoryEntries } from '../src/features/history/historyEntries'
import { LessonFixture } from '../src/features/lessons/fixture'
import { LESSONS, lessonDemo, lessonRecord, lessonWords, rangeLine, rangeRows } from '../src/features/lessons/lessonView'
import { createLessonSessionId, isLessonSessionRecord, lessonSessions, type LessonSessionRecord } from '../src/features/lessons/session'
import { entryReportPath, entryRetrainPath, loadWebHistory } from '../src/features/web/webHistory'
import { stubBrowserStorage } from './helpers/memoryStorage'

const lesson = LESSONS['neck-shoulder']

/** The whole lesson with the same stand-in the page uses in development, 30 pictures a second. */
function playLesson(): { states: LessonState[]; last: LessonState } {
  const engine = new HeadShoulderEngine(), runner = new LessonRunner(lesson), fixture = new LessonFixture(render, 1)
  const states: LessonState[] = []
  let state = runner.state
  for (let time = 0; time < 400_000 && !runner.done; time += 1000 / 30) {
    const pose = fixture.frame(state, time)
    state = runner.push(engine.push(pose, { timestamp: time, width: 1280, height: 720 }))
    states.push(state)
  }
  return { states, last: state }
}
const played = playLesson()

const row = (over: Partial<LessonSessionRecord> = {}): LessonSessionRecord => ({
  version: 1, id: createLessonSessionId(1000), lessonId: 'neck-shoulder', title: '三分钟颈肩课', startedAt: 1000, endedAt: 181_000, activeMs: 175_000, outcome: 'completed',
  steps: [{ id: 'turn', done: 4, target: 4 }], range: { turnLeft: 48, turnRight: 41, tiltLeft: 27, tiltRight: 25 }, ...over,
})

describe('three-minute neck and shoulder lesson on the page', () => {
  it('is followed to the end by somebody who does what the page shows', () => {
    expect(played.last.phase).toBe('done')
    expect(played.last.results.every((result) => result.done === result.target)).toBe(true)
    expect(played.last.activeMs).toBeGreaterThan(110_000)
    expect(played.last.activeMs).toBeLessThan(230_000)
  })

  it('always has a big word and moves the coach the way it asks for', () => {
    for (const state of played.states) {
      expect(lessonWords(state).word.length).toBeGreaterThan(0)
      expect(lessonWords(state).word.length).toBeLessThanOrEqual(8)
    }
    const turning = played.states.filter((state) => state.move === 'turnLeft' && state.movePhase === 'holding')
    const other = played.states.filter((state) => state.move === 'turnRight' && state.movePhase === 'holding')
    // Like a mirror: the person's left is the left side of the screen.
    expect(lessonDemo(turning[5], 9e9).turn).toBeLessThan(-10)
    expect(lessonDemo(other[5], 9e9).turn).toBeGreaterThan(10)
  })

  it('speaks at the start of every step and counts nothing aloud that did not happen', () => {
    const said = played.states.flatMap((state) => (state.events.length ? lessonVoice(lesson, state)?.lines ?? [] : []))
    for (const step of lesson.steps) expect(step.voice && said.some((id) => JSON.stringify(step.voice).includes(id)), step.id).toBeTruthy()
  })

  it('writes a valid record and compares only with the own last time', () => {
    const record = lessonRecord(lesson, played.last, 5000, 186_000)
    expect(isLessonSessionRecord(record)).toBe(true)
    expect(record.outcome).toBe('completed')
    expect(record.range.turnLeft).toBeGreaterThan(30)
    expect(rangeLine(rangeRows(record, []))).toBe('第一次的角度记下了，下次和自己比')
    const rows = rangeRows(row({ range: { turnLeft: 52, turnRight: 46, tiltLeft: 27, tiltRight: 25 }, startedAt: 9000 }), [row()])
    expect(rows.find((item) => item.id === 'turnRight')).toMatchObject({ degrees: 46, before: 41 })
    expect(rangeLine(rows)).toBe('向右转比上次多了 5°')
  })
})

describe('short lessons in the records', () => {
  beforeEach(() => { stubBrowserStorage() })

  it('stand in one history with everything else, newest first, with their own report', () => {
    lessonSessions.save(row())
    lessonSessions.save(row({ id: 'lesson-2000-b', startedAt: 2000, outcome: 'incomplete', steps: [{ id: 'turn', done: 4, target: 4 }, { id: 'tilt', done: 1, target: 4 }] }))
    const history = loadWebHistory({}, 200_000)
    expect(history.entries.map((entry) => entry.startedAt)).toEqual([2000, 1000])
    expect(history.finished).toHaveLength(1)
    const [left, done] = history.entries
    expect(historyEntryTitle(done)).toBe('短课 · 三分钟颈肩课')
    expect(historyEntryHeadline(done)).toBe('转头 左 48° 右 41°')
    expect(historyEntryHeadline(left)).toBe('做完 1 / 2 个动作')
    expect(entryReportPath(done)).toBe(`/lessons/neck-shoulder?report=${done.id}`)
    expect(entryRetrainPath(done)).toBe('/lessons/neck-shoulder')
  })

  it('are explained by the coach without a made-up score', () => {
    const digest = historyEntryDigest(mergeHistoryEntries([], [], [], [row()])[0])
    expect(digest).toMatchObject({ kind: 'lesson', complete: true, scoreExplanation: null, result: { value: '48° / 41°' } })
  })
})
