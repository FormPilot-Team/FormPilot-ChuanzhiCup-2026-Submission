import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { COACH_CLIPS } from '../src/features/coach/clips'
import { FULL_MOVE, PoseFollower, atEase, headMove, type HeadMove } from '../src/features/coach/pose'
import { LESSONS, LESSON_MOVES, lessonDemo } from '../src/features/lessons/lessonView'
import { checkShow } from '../src/features/vitality/coaching'
import type { CheckSnapshot } from '../src/features/vitality/protocol'
import type { LessonState } from '@formpilot/motion-core/lesson-runner'

const assets = fileURLToPath(new URL('../public/assets/coach/', import.meta.url))

describe('the coach portrait', () => {
  it('reads a pose as one movement and how far it has gone', () => {
    expect(headMove({ turn: -22 })).toEqual({ move: 'left', share: 0.5 })
    expect(headMove({ turn: 44 })).toEqual({ move: 'right', share: 1 })
    expect(headMove({ tilt: -25 })).toEqual({ move: 'tiltLeft', share: 1 })
    expect(headMove({ nod: -14 })).toEqual({ move: 'down', share: 0.5 })
    expect(headMove({ shrug: 0.4, turn: 4 })).toEqual({ move: 'shrug', share: 0.4 })
    // Further than the last picture there is nothing, and looking up has none.
    expect(headMove({ turn: 80 }).share).toBe(1)
    expect(headMove({ nod: 20 }).share).toBe(0)
  })

  it('comes back to looking ahead before it goes to the other side, without a jump', () => {
    const follower = new PoseFollower()
    const seen: Array<{ move: HeadMove; share: number }> = []
    for (let now = 0; now < 5000; now += 16) {
      const { move, share } = follower.follow({ turn: now < 2500 ? -44 : 44 }, now)
      seen.push({ move, share })
    }
    // The first picture is already there where it is asked to be; from then on it moves in small steps.
    const side = ({ move, share }: { move: HeadMove; share: number }) => (move === 'left' ? -share : share)
    expect(side(seen[150])).toBeLessThan(-0.98)
    expect(side(seen[seen.length - 1])).toBeGreaterThan(0.98)
    for (let i = 1; i < seen.length; i += 1) expect(Math.abs(side(seen[i]) - side(seen[i - 1]))).toBeLessThan(0.2)
  })

  it('has a picture for every movement of the lesson', () => {
    const info = JSON.parse(readFileSync(`${assets}portrait/portrait.json`, 'utf8')) as {
      head: number[]; body: number[]; headStep: number; bodyStep: number; keys: string[]; moves: Record<HeadMove, { keys: string[]; at: number[] }>; edges: Record<string, Partial<Record<'head' | 'back' | 'body', number>>>
    }
    expect(Object.keys(info.moves).sort()).toEqual(Object.keys(FULL_MOVE).sort())
    expect([...LESSON_MOVES].sort()).toEqual(Object.keys(FULL_MOVE).sort())
    const asked = LESSONS['neck-shoulder'].steps.flatMap((step) => (step.kind === 'moves' ? step.moves : []))
    for (const move of asked) {
      const state = { phase: 'step', move, movePhase: 'holding', breath: null } as unknown as LessonState
      expect(headMove(lessonDemo(state, 1000)).share, move).toBe(1)
    }
    for (const { keys, at } of Object.values(info.moves)) {
      expect(keys[0]).toBe('front')
      expect(at[0]).toBe(0)
      expect(at[at.length - 1]).toBe(1)
      keys.slice(1).forEach((key, i) => expect(info.edges[`${keys[i]}>${key}`]?.head, key).toBeTypeOf('number'))
    }
    for (const name of [...info.keys, 'closed', 'poster', 'shirt-front', 'shirt-shrug2', 'shirt-shrug']) expect(existsSync(`${assets}portrait/${name}.webp`), name).toBe(true)
    // Every grid lies inside the file.
    const places = (box: number[], step: number) => ((box[2] - box[0]) / step + 1) * ((box[3] - box[1]) / step + 1) * 4
    const bytes = statSync(`${assets}portrait/grids.bin`).size
    for (const edge of Object.values(info.edges)) for (const [part, start] of Object.entries(edge)) {
      expect(start + (part === 'body' ? places(info.body, info.bodyStep) : places(info.head, info.headStep))).toBeLessThanOrEqual(bytes)
    }
  })

  it('breathes at ease between nothing and full', () => {
    for (let time = 0; time < 9000; time += 90) expect(atEase(time).breath).toBeGreaterThanOrEqual(0)
    expect(Math.max(...Array.from({ length: 100 }, (_, i) => atEase(i * 90).breath ?? 0))).toBeGreaterThan(0.95)
  })
})

describe('the coach from head to foot', () => {
  const check = (over: Partial<CheckSnapshot>) => checkShow({ phase: 'run', stage: 'reach', side: 1, twoFeet: false, ...over } as CheckSnapshot)

  it('shows the movement that is asked for, and the other foot the second time', () => {
    expect(check({})).toEqual({ clip: 'reach' })
    expect(check({ stage: 'squat', phase: 'intro' })).toEqual({ clip: 'squat' })
    expect(check({ stage: 'balance' })).toEqual({ clip: 'balance', mirrored: false })
    expect(check({ stage: 'balance', side: 2 })).toEqual({ clip: 'balance', mirrored: true })
    expect(check({ stage: 'balance', twoFeet: true }).clip).toBe('stand')
    for (const phase of ['place', 'swap', 'done'] as const) expect(check({ stage: 'balance', phase }).clip).toBe('stand')
  })

  it('has a film with and without alpha and a still for each, and no stray file', () => {
    const index = JSON.parse(readFileSync(`${assets}clips/clips.json`, 'utf8')) as Record<string, { hold?: number; seconds: number }>
    expect(Object.keys(index).sort()).toEqual(Object.keys(COACH_CLIPS).sort())
    for (const [name, { hold }] of Object.entries(COACH_CLIPS)) {
      expect(index[name].hold, name).toBe(hold)
      expect(hold ?? 0).toBeLessThan(index[name].seconds)
    }
    const wanted = [...Object.keys(COACH_CLIPS).flatMap((name) => [`${name}.mp4`, `${name}.webm`, `${name}.webp`]), 'clips.json']
    expect(readdirSync(`${assets}clips`).sort()).toEqual(wanted.sort())
  })
})
