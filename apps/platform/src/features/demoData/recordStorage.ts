/**
 * Where training records are read and written. Normally localStorage; while demo data is on (demoData.ts) a separate
 * sessionStorage area of this tab, so the synthetic records and anything trained meanwhile never touch the real
 * records or their retention limits. The switch itself also lives in sessionStorage: closing the tab ends the demo.
 */

export type RecordStorage = Pick<Storage, 'getItem' | 'setItem'>

const DEMO_FLAG = 'formpilot.demo-data:v1'
export const DEMO_KEY_PREFIX = 'formpilot.demo:'

export function tabStorage(): Storage | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage } catch { return null }
}

export function isDemoDataEnabled(): boolean {
  try { return tabStorage()?.getItem(DEMO_FLAG) === 'on' } catch { return false }
}

export function writeDemoFlag(on: boolean): void {
  if (on) tabStorage()?.setItem(DEMO_FLAG, 'on')
  else tabStorage()?.removeItem(DEMO_FLAG)
}

/** The key a tab-scoped value uses right now: demo data and real data never share one. */
export function scopedKey(key: string): string {
  return isDemoDataEnabled() ? `${DEMO_KEY_PREFIX}${key}` : key
}

const demoStorage: RecordStorage = {
  getItem: (key) => tabStorage()?.getItem(`${DEMO_KEY_PREFIX}${key}`) ?? null,
  setItem: (key, value) => { tabStorage()?.setItem(`${DEMO_KEY_PREFIX}${key}`, value) },
}

export function recordStorage(): RecordStorage | null {
  if (isDemoDataEnabled()) return demoStorage
  return typeof localStorage === 'undefined' ? null : localStorage
}

/** Read-only view that always follows the switch; for components that keep a storage reference. */
export const recordReader: Pick<Storage, 'getItem'> = { getItem: (key) => recordStorage()?.getItem(key) ?? null }
