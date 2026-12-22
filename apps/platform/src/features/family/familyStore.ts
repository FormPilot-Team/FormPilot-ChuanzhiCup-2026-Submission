import { tabStorage } from '../demoData/recordStorage'
import {
  DEMO_KEY_PREFIX, FAMILY_KEY, FIRST_MEMBER_ID, MEMBER_ID_PATTERN, MEMBER_KEY_PREFIX, activeMemberId, forgetActiveMember, isDemoScope,
  pinActiveMember, readFamilyText,
} from './memberScope'

/** 家人档案: who trains on this device. Names and choices stay in this browser. */
export const FAMILY_ROLES = ['self', 'grandpa', 'grandma', 'dad', 'mum', 'boy', 'girl'] as const
export type FamilyRole = typeof FAMILY_ROLES[number]
export const ROLE_LABELS: Readonly<Record<FamilyRole, string>> = { self: '我', grandpa: '爷爷', grandma: '奶奶', dad: '爸爸', mum: '妈妈', boy: '儿子', girl: '女儿' }
export const MAX_MEMBERS = 8
export const MAX_NAME_LENGTH = 8

export interface FamilyMember { id: string; name: string; role: FamilyRole; createdAt: number }
export interface Family { members: readonly FamilyMember[]; activeId: string }

const DEFAULT_MEMBER: FamilyMember = { id: FIRST_MEMBER_ID, name: ROLE_LABELS.self, role: 'self', createdAt: 0 }

export function cleanName(name: string): string { return name.replace(/\s+/gu, ' ').trim().slice(0, MAX_NAME_LENGTH) }

function isMember(value: unknown): value is FamilyMember {
  const member = value as FamilyMember | null
  return !!member && typeof member === 'object' && typeof member.id === 'string' && MEMBER_ID_PATTERN.test(member.id)
    && typeof member.name === 'string' && cleanName(member.name) !== '' && FAMILY_ROLES.includes(member.role) && Number.isFinite(member.createdAt)
}

/** The first person always exists: the plain-key records belong to them. */
export function parseFamilyMembers(text: string | null): FamilyMember[] {
  let list: unknown
  try { list = (JSON.parse(text ?? 'null') as { members?: unknown } | null)?.members } catch { list = undefined }
  const seen = new Set<string>()
  const members = (Array.isArray(list) ? list : []).filter(isMember).filter((member) => !seen.has(member.id) && seen.add(member.id)).slice(0, MAX_MEMBERS)
    .map(({ id, name, role, createdAt }) => ({ id, name: cleanName(name), role, createdAt }))
  return seen.has(FIRST_MEMBER_ID) ? members : [DEFAULT_MEMBER, ...members].slice(0, MAX_MEMBERS)
}

let cached: Family | undefined
const listeners = new Set<() => void>()

/** The family as this page sees it. The same object until something changes. */
export function getFamily(): Family {
  if (!cached) {
    const members = parseFamilyMembers(readFamilyText())
    const id = activeMemberId()
    cached = { members, activeId: members.some((member) => member.id === id) ? id : FIRST_MEMBER_ID }
    if (cached.activeId !== id) pinActiveMember(cached.activeId)
  }
  return cached
}

export function activeMember(family: Family = getFamily()): FamilyMember {
  return family.members.find((member) => member.id === family.activeId) ?? family.members[0]
}

export function subscribeFamily(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function notify() { for (const listener of [...listeners]) listener() }

/** Read everything again: demo data was switched, or another tab changed the family. */
export function reloadFamily(): void {
  forgetActiveMember()
  cached = undefined
  notify()
}

function commit(members: readonly FamilyMember[], activeId: string): boolean {
  const text = JSON.stringify({ version: 1, activeId, members })
  try {
    if (isDemoScope()) tabStorage()?.setItem(DEMO_KEY_PREFIX + FAMILY_KEY, text)
    else localStorage.setItem(FAMILY_KEY, text)
  } catch { return false }
  pinActiveMember(activeId)
  cached = { members, activeId }
  notify()
  return true
}

/** Choose who trains now. A recognised person can switch it the same way a tap does. */
export function switchMember(id: string): boolean {
  const { members, activeId } = getFamily()
  if (!members.some((member) => member.id === id)) return false
  return id === activeId || commit(members, id)
}

export function addMember(input: { name: string; role: FamilyRole }, now = Date.now()): FamilyMember | null {
  const { members, activeId } = getFamily()
  const name = cleanName(input.name) || ROLE_LABELS[input.role]
  if (members.length >= MAX_MEMBERS) return null
  let id = `m-${now.toString(36)}`
  while (members.some((member) => member.id === id)) id += '0'
  const member: FamilyMember = { id, name, role: input.role, createdAt: now }
  return commit([...members, member], activeId) ? member : null
}

export function updateMember(id: string, patch: Partial<Pick<FamilyMember, 'name' | 'role'>>): boolean {
  const { members, activeId } = getFamily()
  if (!members.some((member) => member.id === id)) return false
  return commit(members.map((member) => member.id !== id ? member : {
    ...member, role: patch.role ?? member.role, name: patch.name === undefined ? member.name : cleanName(patch.name) || member.name,
  }), activeId)
}

/** Remove a person together with their records. The first person cannot be removed, only renamed. */
export function removeMember(id: string): boolean {
  const { members, activeId } = getFamily()
  if (id === FIRST_MEMBER_ID || !members.some((member) => member.id === id)) return false
  if (!commit(members.filter((member) => member.id !== id), activeId === id ? FIRST_MEMBER_ID : activeId)) return false
  const demo = isDemoScope() ? DEMO_KEY_PREFIX : ''
  for (const storage of demo ? [tabStorage()] : [localStorage, tabStorage()]) {
    if (!storage) continue
    for (const key of Array.from({ length: storage.length }, (_, index) => storage.key(index))) {
      if (key?.startsWith(`${demo}${MEMBER_KEY_PREFIX}${id}:`)) storage.removeItem(key)
    }
  }
  return true
}
