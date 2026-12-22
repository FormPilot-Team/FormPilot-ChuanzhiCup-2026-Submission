import { DEMO_FLAG, DEMO_KEY_PREFIX, isDemoScope, memberKey } from '../family/memberScope'

/**
 * Where training records are read and written. Normally localStorage; while demo data is on (demoData.ts) a separate
 * sessionStorage area of this tab, so the synthetic records and anything trained meanwhile never touch the real
 * records or their retention limits. The switch itself also lives in sessionStorage: closing the tab ends the demo.
 *
 * Every person of the family has their own records (family/memberScope.ts): the same key leads to the records of
 * whoever is active, or of the person asked for.
 */

export type RecordStorage = Pick<Storage, 'getItem' | 'setItem'>

export { DEMO_KEY_PREFIX } from '../family/memberScope'

export function tabStorage(): Storage | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage } catch { return null }
}

export function isDemoDataEnabled(): boolean { return isDemoScope() }

export function writeDemoFlag(on: boolean): void {
  if (on) tabStorage()?.setItem(DEMO_FLAG, 'on')
  else tabStorage()?.removeItem(DEMO_FLAG)
}

/** The key a tab-scoped value uses right now: demo data and real data never share one, and neither do two people. */
export function scopedKey(key: string): string {
  return isDemoDataEnabled() ? `${DEMO_KEY_PREFIX}${memberKey(key)}` : memberKey(key)
}

/** The records of whoever is active, or of `memberId`. */
export function recordStorage(memberId?: string): RecordStorage | null {
  if (isDemoDataEnabled()) {
    return {
      getItem: (key) => tabStorage()?.getItem(`${DEMO_KEY_PREFIX}${memberKey(key, memberId)}`) ?? null,
      setItem: (key, value) => { tabStorage()?.setItem(`${DEMO_KEY_PREFIX}${memberKey(key, memberId)}`, value) },
    }
  }
  if (typeof localStorage === 'undefined') return null
  return {
    getItem: (key) => localStorage.getItem(memberKey(key, memberId)),
    setItem: (key, value) => { localStorage.setItem(memberKey(key, memberId), value) },
  }
}

/** Read-only view that always follows the switch and the person; for components that keep a storage reference. */
export const recordReader: Pick<Storage, 'getItem'> = { getItem: (key) => recordStorage()?.getItem(key) ?? null }
