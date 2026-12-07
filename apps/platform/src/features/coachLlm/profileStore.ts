import type { CoachProfile } from '../coachAgent/recommendation/types'
import { scopedKey, tabStorage } from '../demoData/recordStorage'

/**
 * The profile the user confirmed on the coach page, kept in sessionStorage (this tab) so that coming back from a
 * training or report does not need filling it in again. Consents are deliberately not kept.
 */

const KEY = 'formpilot.coach-profile:v1'
const VALUES = {
  goals: ['mobility', 'upper_limb', 'daily', 'rehab_support'],
  difficulties: ['stiffness', 'reach_difficulty', 'soreness', 'sedentary', 'none'],
  regions: ['shoulders', 'neck', 'arms', 'trunk', 'legs'],
} as const

export function saveCoachProfile(profile: CoachProfile): void {
  try { tabStorage()?.setItem(scopedKey(KEY), JSON.stringify(profile)) } catch { /* blocked: ask again next time */ }
}

export function loadCoachProfile(): CoachProfile | null {
  try {
    const value = JSON.parse(tabStorage()?.getItem(scopedKey(KEY)) ?? 'null') as CoachProfile | null
    if (!value || value.version !== 1 || value.acknowledged !== true) return null
    if (!['routine', 'game', 'mixed'].includes(value.preference) || !['none', 'acute_pain', 'dizziness', 'recent_injury'].includes(value.risk)) return null
    for (const [key, allowed] of Object.entries(VALUES)) {
      const list = value[key as keyof typeof VALUES] as unknown
      if (!Array.isArray(list) || !list.every((item) => (allowed as readonly unknown[]).includes(item))) return null
    }
    return { version: 1, goals: value.goals, difficulties: value.difficulties, regions: value.regions, preference: value.preference, risk: value.risk, acknowledged: true }
  } catch { return null }
}
