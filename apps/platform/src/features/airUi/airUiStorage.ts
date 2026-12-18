export const AIR_UI_ENABLED_KEY = 'formpilot.air-ui.enabled:v1'
export const AIR_UI_GUIDE_SEEN_KEY = 'formpilot.air-ui.guide-seen:v1'

export function readAirUiPreference(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const store = storage ?? (typeof window === 'undefined' ? null : window.localStorage)
    return store?.getItem(AIR_UI_ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

export function writeAirUiPreference(enabled: boolean, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof window === 'undefined' ? null : window.localStorage)
    store?.setItem(AIR_UI_ENABLED_KEY, enabled ? '1' : '0')
  } catch {
    /* localStorage unavailable in private mode */
  }
}

export function hasSeenAirUiGuide(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const store = storage ?? (typeof window === 'undefined' ? null : window.localStorage)
    return store?.getItem(AIR_UI_GUIDE_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markAirUiGuideSeen(storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage ?? (typeof window === 'undefined' ? null : window.localStorage)
    store?.setItem(AIR_UI_GUIDE_SEEN_KEY, '1')
  } catch {
    /* ignore */
  }
}
