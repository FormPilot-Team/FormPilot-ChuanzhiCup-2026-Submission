import { describe, expect, it } from 'vitest'
import type { PoseFrame } from '../src/features/pose/types'
import { assessVitality } from '../src/features/vitality/assess'
import { checkFixtureFrame, type CheckActor } from '../src/features/vitality/fixture'
import { ReachMeter, bodyOf } from '../src/features/vitality/measure'
import { VitalityCheck, type CheckEvent } from '../src/features/vitality/protocol'
import type { VitalityMeasures, VitalityRecord } from '../src/features/vitality/store'
import { standingPose } from '../src/features/workshop/fixture'

/** 活力快筛 with a program-made person at 30 frames per second. */
const ASPECT = 16 / 9
const STEP = 33

function run(actor: CheckActor = {}, change?: (frame: PoseFrame, ms: number) => PoseFrame | null) {
  const check = new VitalityCheck()
  const events: Array<[CheckEvent, number]> = []
  let now = 1000
  for (let ms = 0; ms < 240_000 && !check.done; ms += STEP, now += STEP) {
    const frame = checkFixtureFrame(check.snapshot(), now, actor)
    for (const event of check.push(change ? change(frame, ms) : frame, ASPECT, now)) events.push([event, ms])
  }
  return { check, events, names: events.map(([event]) => event), seconds: events.at(-1)![1] / 1000, measures: check.result() }
}

const at = (events: Array<[CheckEvent, number]>, name: CheckEvent) => events.find(([event]) => event === name)![1]

describe('the two-minute check', () => {
  it('runs hands free from standing in the picture to the three results, in under two minutes', () => {
    const { check, names, seconds, measures } = run()
    expect(check.done).toBe(true)
    expect(names.filter((name) => name.startsWith('intro') || name === 'balance-swap' || name === 'done')).toEqual(['intro-reach', 'intro-squat', 'intro-balance', 'balance-swap', 'done'])
    expect(seconds).toBeGreaterThan(45)
    expect(seconds).toBeLessThan(120)
    expect(measures.reach!.left).toBeGreaterThan(163)
    expect(measures.reach!.right).toBeGreaterThan(163)
    expect(measures.squat).toMatchObject({ reps: 9 })
    expect(measures.squat!.depth).toBeCloseTo(0.3, 1)
    expect(measures.squat!.evenness).toBeGreaterThan(0.9)
    expect(measures.balance).toEqual({ left: 10, right: 10, stance: 'one-leg' })
    expect(names.filter((name) => name === 'rep').length).toBe(3 + 9)
  })

  it('takes smaller movements for what they are, without waiting for ever', () => {
    const { measures, seconds } = run({ reach: 95, squatMs: 5200, depth: 0.2 })
    expect(measures.reach!.left).toBeGreaterThan(85)
    expect(measures.reach!.left).toBeLessThan(100)
    expect([3, 4]).toContain(measures.squat!.reps)
    expect(seconds).toBeLessThan(120)
    expect(run({ reach: 20, squatMs: 0 }).measures).toMatchObject({ reach: null, squat: { reps: 0 } })
  })

  it('offers two feet when nobody lifts a foot, and says so in the result', () => {
    const { names, measures } = run({ oneLeg: false })
    expect(names).toContain('balance-two-feet')
    expect(measures.balance).toEqual({ left: 10, right: 10, stance: 'two-feet' })
  })

  it('waits while the person is out of the picture and carries on where it stopped', () => {
    const steady = run()
    const from = at(steady.events, 'squat-go') + 4000
    const interrupted = run({}, (frame, ms) => (ms > from && ms < from + 9000 ? null : frame))
    expect(interrupted.names).toEqual(expect.arrayContaining(['lost', 'back']))
    expect(interrupted.seconds - steady.seconds).toBeGreaterThan(8)
    expect(Math.abs(interrupted.measures.squat!.reps - steady.measures.squat!.reps)).toBeLessThanOrEqual(2)
    // Short dropouts pass unnoticed.
    expect(run({}, (frame, ms) => (Math.floor(ms / 1000) % 5 === 0 && ms % 1000 < 300 ? null : frame)).names).not.toContain('lost')
  })

  it('waits with the first movement until the opening words are said', () => {
    const check = new VitalityCheck()
    const started = (until: number) => { for (let now = 0; now < 12_000; now += STEP) if (check.push(checkFixtureFrame(check.snapshot(), now), ASPECT, now, now < until).includes('intro-reach')) return now; return null }
    expect(started(6000)).toBeGreaterThanOrEqual(6000)
    expect(check.snapshot()).toMatchObject({ phase: 'intro', stage: 'reach' })
  })

  it('does not start before the feet are in the picture, but does not insist for ever', () => {
    const hidden = (indexes: number[]) => (frame: PoseFrame): PoseFrame => ({ ...frame, landmarks: frame.landmarks.map((point, index) => (indexes.includes(index) ? { ...point, visibility: 0.1 } : point)) })
    expect(at(run({}, hidden([27, 28])).events, 'intro-reach')).toBeGreaterThan(5500)
    expect(run({}, hidden([27, 28])).measures.balance).toMatchObject({ stance: 'one-leg' })
    const upperOnly = new VitalityCheck()
    for (let now = 0; now < 20_000; now += STEP) upperOnly.push(hidden([25, 26, 27, 28])(checkFixtureFrame({ stage: 'reach', phase: 'place', side: 1 }, now)), ASPECT, now)
    expect(upperOnly.snapshot()).toMatchObject({ phase: 'place', framing: 'upper', visible: false })
  })

  it('counts an arm that is held up only once and reads each side by itself', () => {
    const meter = new ReachMeter()
    let counted = 0
    const pose = (degrees: number, now: number) => { if (meter.push(bodyOf({ timestamp: now, landmarks: standingPose(degrees), confidence: 1 }, ASPECT), now)) counted += 1 }
    for (let now = 0; now < 500; now += STEP) pose(10, now)
    for (let now = 500; now < 5000; now += STEP) pose(168, now)
    for (let now = 5000; now < 5400; now += STEP) pose(20, now)
    expect(counted).toBe(1)
    expect(meter.result()).toEqual({ left: 168, right: 168 })
  })
})

describe('what the numbers mean today', () => {
  const measures = (reach: number, reps: number, seconds: number, stance: 'one-leg' | 'two-feet' = 'one-leg'): VitalityMeasures => ({
    reach: { left: reach, right: reach }, squat: { reps, depth: 0.3, evenness: 0.8 }, balance: { left: seconds, right: seconds, stance },
  })
  const past = (...rows: Array<[number, number, number]>): VitalityRecord[] => rows.map(([reach, reps, seconds], index) => ({ version: 1, id: `c${index}`, startedAt: index, endedAt: index, level: 'steady', measures: measures(reach, reps, seconds) }))

  it('compares with oneself once there is a history', () => {
    const usual = past([155, 7, 6], [153, 6, 6.4])
    expect(assessVitality(measures(162, 9, 8.2), usual)).toMatchObject({ level: 'great', headline: '今天状态很好' })
    expect(assessVitality(measures(162, 9, 8.2), usual).parts.map((part) => [part.tone, part.line])).toEqual([['up', '比平时高 8°'], ['up', '比平时多 3 次'], ['up', '比平时多 2 秒']])
    expect(assessVitality(measures(154, 7, 6), usual).level).toBe('steady')
    expect(assessVitality(measures(140, 4, 5.8), usual)).toMatchObject({ level: 'gentle', headline: '今天轻一点' })
    expect(assessVitality(measures(140, 4, 5.8), usual).detail).toContain('示范会放慢等你')
  })

  it('uses everyday ranges the first time and never calls two feet a top result', () => {
    expect(assessVitality(measures(172, 10, 10), []).level).toBe('great')
    expect(assessVitality(measures(150, 6, 6), []).level).toBe('steady')
    expect(assessVitality(measures(110, 2, 2), []).level).toBe('gentle')
    const twoFeet = assessVitality(measures(172, 6, 10, 'two-feet'), [])
    expect(twoFeet.level).toBe('steady')
    expect(twoFeet.parts[2].title).toBe('双脚站稳')
    expect(twoFeet.parts.every((part) => part.tone === 'first' && part.before === null)).toBe(true)
  })

  it('notices one arm staying lower, a day of rest and a check that saw nothing', () => {
    expect(assessVitality({ ...measures(160, 7, 7), reach: { left: 168, right: 150 } }, []).parts[0].line).toContain('右手低一些')
    expect(assessVitality({ reach: null, squat: null, balance: null }, [], true)).toMatchObject({ level: 'gentle', parts: [] })
    expect(assessVitality({ reach: null, squat: null, balance: null }, []).detail).toContain('再试一次')
    expect(assessVitality({ ...measures(160, 7, 7), balance: { left: 7, right: null, stance: 'one-leg' } }, []).parts[2].value).toBe('7 秒')
  })
})
