/**
 * Whose records this page reads and writes.
 *
 * The first person on this device keeps the plain storage keys, so everything trained before there was a family stays
 * theirs. Every other person gets a prefix of their own. The answer is read once per page load and changes only through
 * `pinActiveMember`: a training that is running keeps writing to the person who started it, whatever another tab does.
 *
 * No DOM types and no other imports: the adaptive engine is also compiled in Node scripts.
 */
export const FAMILY_KEY = 'formpilot.family:v1'
export const FIRST_MEMBER_ID = 'local'
export const MEMBER_KEY_PREFIX = 'formpilot.member:'
export const DEMO_FLAG = 'formpilot.demo-data:v1'
export const DEMO_KEY_PREFIX = 'formpilot.demo:'
export const MEMBER_ID_PATTERN = /^[a-z0-9-]{1,40}$/u

interface KeyValueStore { getItem(key: string): string | null }

function area(name: 'localStorage' | 'sessionStorage'): KeyValueStore | undefined {
  try { return (globalThis as unknown as Record<string, KeyValueStore | undefined>)[name] } catch { return undefined }
}

export function isDemoScope(): boolean {
  try { return area('sessionStorage')?.getItem(DEMO_FLAG) === 'on' } catch { return false }
}

/** The stored family list as text. Demo data brings a family of its own. */
export function readFamilyText(): string | null {
  try {
    return isDemoScope() ? area('sessionStorage')?.getItem(DEMO_KEY_PREFIX + FAMILY_KEY) ?? null : area('localStorage')?.getItem(FAMILY_KEY) ?? null
  } catch { return null }
}

function readActive(): string {
  try {
    const value = JSON.parse(readFamilyText() ?? 'null') as { activeId?: unknown; members?: Array<{ id?: unknown }> } | null
    const id = value?.activeId
    return typeof id === 'string' && MEMBER_ID_PATTERN.test(id) && value?.members?.some((member) => member?.id === id) ? id : FIRST_MEMBER_ID
  } catch { return FIRST_MEMBER_ID }
}

let active: string | undefined

export function activeMemberId(): string { return active ??= readActive() }
export function pinActiveMember(id: string): void { active = id }
/** Read the stored choice again: demo data was switched, or another tab chose someone else. */
export function forgetActiveMember(): void { active = undefined }

/** The storage key of one person's copy of `key`; without an id, of whoever is active. */
export function memberKey(key: string, memberId = activeMemberId()): string {
  return memberId === FIRST_MEMBER_ID ? key : `${MEMBER_KEY_PREFIX}${memberId}:${key}`
}
