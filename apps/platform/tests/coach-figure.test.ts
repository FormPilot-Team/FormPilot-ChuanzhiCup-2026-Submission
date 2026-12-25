import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { COACH_CLIPS } from '../src/features/coach/clips'
import { COACH_MOVES } from '../src/features/coach/moves'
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

describe('the coach in the six warm-up movements', () => {
  it('has a film, a portrait and every picture of the sequence for each movement, and no stray file', () => {
    const index = JSON.parse(readFileSync(`${assets}moves/moves.json`, 'utf8')) as Record<string, { pictures: number; seconds: number }>
    const slugs = Object.values(COACH_MOVES).map(({ film }) => film.replace('/assets/coach/moves/', '').replace('.mp4', ''))
    expect(Object.keys(index).sort()).toEqual([...slugs].sort())
    expect(readdirSync(`${assets}moves`).sort()).toEqual([...slugs, ...slugs.flatMap((slug) => [`${slug}.mp4`, `${slug}.webp`]), 'moves.json'].sort())
    for (const { key, sequence, still } of Object.values(COACH_MOVES)) {
      const slug = still.replace('/assets/coach/moves/', '').replace('.webp', '')
      const used = [...new Set(sequence.map(({ src }) => src))].sort()
      expect(readdirSync(`${assets}moves/${slug}`).sort().map((name) => `/assets/coach/moves/${slug}/${name}`)).toEqual(used)
      expect(used).toHaveLength(index[slug].pictures)
      expect(used).toContain(key)
      expect(new Set(sequence.map(({ id }) => id)).size, `${slug}: ids`).toBe(sequence.length)
    }
  })

  it('stands still long enough before the movements that need a standing baseline', () => {
    for (const id of ['squat', 'knee_raise'] as const) expect(COACH_MOVES[id].sequence[0].durationMs).toBeGreaterThanOrEqual(1800)
  })
})
