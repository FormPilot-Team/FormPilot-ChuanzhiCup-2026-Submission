import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { squatDefinition } from '../src/features/exercises/squat/definition'

describe('Squat production demo sequence contract', () => {
  const sequence = squatDefinition.presentation.cameraDemo.sequence!

  it('starts from standing, reaches the bottom and comes back the same way', () => {
    const [rest, ...way] = sequence
    expect(rest.id).toBe('rest')
    expect(rest.durationMs).toBeGreaterThanOrEqual(2000)
    const bottom = way.findIndex((frame) => frame.id === 'key')
    const down = way.slice(0, bottom).map((frame) => frame.src)
    const up = way.slice(bottom + 1).map((frame) => frame.src)
    expect(down.length).toBeGreaterThan(20)
    expect(new Set([rest.src, ...down, way[bottom].src]).size).toBe(down.length + 2)
    expect(up).toEqual([...down].reverse())
  })

  it('keeps the tempo the squat rules ask for', () => {
    const moving = sequence.slice(1).reduce((total, frame) => total + frame.durationMs, 0)
    expect(moving).toBeGreaterThanOrEqual(3500)
    expect(moving).toBeLessThanOrEqual(5000)
  })

  it('uses only raster frame assets and no landmark shortcut payload', () => {
    for (const frame of sequence) {
      expect(frame.src).toMatch(/^\/assets\/coach\/moves\/squat\/\d{2}\.webp$/)
      expect(existsSync(path.resolve('public', frame.src.slice(1)))).toBe(true)
    }
  })
})
