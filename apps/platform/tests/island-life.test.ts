import { existsSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { GROWTH_AT, MAX_GROWTH } from '../src/features/island/growth'
import { LAMP_AT, growthLayer, keepSeenIsland, seenIsland } from '../src/features/island/grown'
import { stubBrowserStorage } from './helpers/memoryStorage'

describe('the island grows with the family', () => {
  beforeEach(() => { stubBrowserStorage() })

  it('has a painted picture for every level, on the map and on 今日', () => {
    expect(MAX_GROWTH).toBe(GROWTH_AT.length)
    expect(LAMP_AT).toHaveLength(MAX_GROWTH + 1)
    for (const place of ['orchard', 'lighthouse'] as const) {
      for (let level = 0; level <= MAX_GROWTH; level += 1) {
        expect(existsSync(`public/web-v1/game/growth/${place}-${level}.webp`), `${place} ${level}`).toBe(true)
        const layer = growthLayer(place, level)
        if (layer) expect(existsSync(`public${layer}`), layer).toBe(true)
        else expect([place, level]).toEqual(['orchard', 0])
      }
    }
  })

  it('lets the lamp climb with every storey', () => {
    for (let level = 1; level <= MAX_GROWTH; level += 1) expect(LAMP_AT[level].y).toBeLessThan(LAMP_AT[level - 1].y - 0.01)
  })

  it('remembers what the family has already watched grow, and forgets nonsense', () => {
    expect(seenIsland()).toEqual({ orchard: 0, lighthouse: 0, festival: null })
    keepSeenIsland({ orchard: 3, lighthouse: 1, festival: '2026-12-23' })
    expect(seenIsland()).toEqual({ orchard: 3, lighthouse: 1, festival: '2026-12-23' })
    localStorage.setItem('formpilot.island-seen:v1', '{"orchard":99,"lighthouse":"x"}')
    expect(seenIsland()).toEqual({ orchard: 0, lighthouse: 0, festival: null })
  })
})
