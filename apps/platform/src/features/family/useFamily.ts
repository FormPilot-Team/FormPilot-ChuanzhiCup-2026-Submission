import { useSyncExternalStore } from 'react'
import { activeMember, getFamily, subscribeFamily, type Family, type FamilyMember } from './familyStore'

export function useFamily(): Family & { active: FamilyMember } {
  const family = useSyncExternalStore(subscribeFamily, getFamily, getFamily)
  return { ...family, active: activeMember(family) }
}
