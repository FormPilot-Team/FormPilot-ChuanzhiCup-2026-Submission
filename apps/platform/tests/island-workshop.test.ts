import { expect, it } from 'vitest'
import { gameBinding, workshopController } from '../src/features/island/workshop'
import { fixtureFrame } from '../src/features/workshop/fixture'
import { islandAction } from './helpers/islandAction'

it('only binds saved actions for the two supported games', () => {
  expect(gameBinding('boating', '')).toBeUndefined()
  expect(gameBinding('apple', islandAction.id)).toBeUndefined()
  expect(gameBinding('archery', islandAction.id)?.slots.fire.signal).toBe('pulse')
})

for (const game of ['boating', 'archery']) {
  it(game + ' uses completed observed actions, suppresses stale samples and resets on loss', () => {
    const input = workshopController(islandAction, game)
    const options = { amplitude: 0.8, drawSide: 'right' }
    const events = []
    for (let t = 0; t < 9000; t += 50) {
      const sample = { frameTime: t, imageWidth: 1280, imageHeight: 720,
        landmarks: t === 7500 ? null : [...fixtureFrame('cycle', t)!.landmarks] }
      events.push(...input.update(sample, options))
      expect(input.update(sample, options)).toHaveLength(0)
    }
    expect(events.map(e => e.type)).toEqual(game === 'boating' ? ['STROKE_LEFT', 'STROKE_RIGHT'] : ['FIRE', 'FIRE'])
  })
}
