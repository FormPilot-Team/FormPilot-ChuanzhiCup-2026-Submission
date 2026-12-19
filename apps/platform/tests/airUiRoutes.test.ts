import { describe, expect, it } from 'vitest'
import { isAirUiEligibleHref, isAirUiEligiblePath } from '../src/features/airUi/airUiRoutes'

describe('airUiRoutes: site-wide browsing whitelist & camera-recognition exclusion', () => {
  it('allows site-wide Air UI on all browsing boards', () => {
    for (const path of ['/', '/index.html', '/training', '/routines', '/routines/', '/games', '/games/', '/coach', '/me']) {
      expect(isAirUiEligiblePath(path), path).toBe(true)
    }
    expect(isAirUiEligibleHref('http://127.0.0.1:4173/routines', 'http://127.0.0.1:4173')).toBe(true)
    expect(isAirUiEligibleHref('http://127.0.0.1:4173/games?game=apple', 'http://127.0.0.1:4173')).toBe(true)
    expect(isAirUiEligibleHref('http://127.0.0.1:4173/coach?view=profile', 'http://127.0.0.1:4173')).toBe(true)
  })

  it('strictly excludes every route with its own camera or pose/hand recognition pipeline', () => {
    const blocked: ReadonlyArray<[string, string?]> = [
      ['/train'],
      ['/train', '?exercise=squat'],
      ['/', '?demo=1&fast=1'],
      ['/', '?fixture=synthetic'],
      ['/smart-training'],
      ['/routines/baduanjin'],
      ['/routines/baduanjin/train'],
      ['/routines/taijiquan/train', '?form=tj-1'],
      ['/workshop'],
      ['/workshop/new'],
      ['/workshop/custom-1/train'],
      ['/lab/fp-id'],
      ['/history'],
      ['/report/session-1'],
    ]
    for (const [path, search] of blocked) {
      expect(isAirUiEligiblePath(path, search ?? ''), `${path}${search ?? ''}`).toBe(false)
    }
    expect(isAirUiEligibleHref('http://127.0.0.1:4173/routines/baduanjin/train', 'http://127.0.0.1:4173')).toBe(false)
    expect(isAirUiEligibleHref('http://127.0.0.1:4173/train?exercise=squat', 'http://127.0.0.1:4173')).toBe(false)
    expect(isAirUiEligibleHref('https://example.com/', 'http://127.0.0.1:4173')).toBe(false)
  })
})
