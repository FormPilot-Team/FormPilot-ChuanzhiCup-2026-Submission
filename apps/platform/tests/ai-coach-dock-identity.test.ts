import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { STATIC_AI_COACH_ASSET } from '../src/components/coach/AICoachDock'

describe('Static AI Coach identity', () => {
  it('shows our digital human from head to foot', () => {
    expect(STATIC_AI_COACH_ASSET).toBe('/assets/coach/coach-stand.webp')
    expect(existsSync(`public${STATIC_AI_COACH_ASSET}`)).toBe(true)
  })

  it('does not connect the retired coach panel to the training page or current dock', () => {
    const currentTrainingSurface = [
      readFileSync('src/pages/Training/TrainingPage.tsx', 'utf8'),
      readFileSync('src/components/training/AICoachFeedbackDock.tsx', 'utf8'),
      readFileSync('src/components/coach/AICoachDock.tsx', 'utf8'),
    ].join('\n')
    expect(currentTrainingSurface).not.toContain('<CoachPanel')
  })
})
