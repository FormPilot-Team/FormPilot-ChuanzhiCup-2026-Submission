import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { COACH_CLIPS } from '../src/features/coach/clips'
import { checkShow } from '../src/features/vitality/coaching'
import type { CheckSnapshot } from '../src/features/vitality/protocol'

const assets = fileURLToPath(new URL('../public/assets/coach/', import.meta.url))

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
