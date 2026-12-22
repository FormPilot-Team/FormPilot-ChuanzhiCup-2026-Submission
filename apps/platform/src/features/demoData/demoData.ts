import { reloadFamily } from '../family/familyStore'
import { DEMO_KEY_PREFIX, isDemoDataEnabled, tabStorage, writeDemoFlag } from './recordStorage'

/**
 * Demo data switch: `enableDemoData` / `disableDemoData` / `isDemoDataEnabled`. While on, every page reads a small
 * synthetic history (demoRecords.ts) from a tab-only area instead of the real records, which stay untouched.
 * Training done while it is on is kept in the demo area and is removed with it. Not for use during a training session.
 * It brings a family of its own; the real family shows again when it is turned off.
 */

export { isDemoDataEnabled } from './recordStorage'

const DEMO_ID_PREFIX = 'demo-'
export const DEMO_RECORD_NOTE = '合成示例记录：由程序生成，不是真人训练数据'

/** A record that came from the synthetic demo history (not one the user trained, in or out of the demo). */
export function isDemoRecordId(id: string): boolean { return id.startsWith(DEMO_ID_PREFIX) }

const listeners = new Set<() => void>()
export function subscribeDemoData(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function notify() {
  reloadFamily()
  for (const listener of [...listeners]) listener()
}

function clearDemoArea() {
  const storage = tabStorage()
  if (!storage) return
  for (const key of Array.from({ length: storage.length }, (_, index) => storage.key(index))) {
    if (key?.startsWith(DEMO_KEY_PREFIX)) storage.removeItem(key)
  }
}

/** Turns demo data on. Already on: keeps what is there. Returns whether it is on afterwards. */
export async function enableDemoData(now = Date.now()): Promise<boolean> {
  if (isDemoDataEnabled()) return true
  const storage = tabStorage()
  if (!storage) return false
  const [{ buildDemoRecords }, { buildDemoFamily }] = await Promise.all([import('./demoRecords'), import('./demoFamily')])
  try {
    clearDemoArea()
    for (const [key, value] of Object.entries({ ...buildDemoRecords(now), ...buildDemoFamily(now) })) storage.setItem(`${DEMO_KEY_PREFIX}${key}`, JSON.stringify(value))
    writeDemoFlag(true)
  } catch {
    clearDemoArea()
  }
  notify()
  return isDemoDataEnabled()
}

/** Turns demo data off and deletes the demo area. Real records were never touched and show again. */
export function disableDemoData(): void {
  writeDemoFlag(false)
  clearDemoArea()
  notify()
}
