import { parseFamilyMembers } from '../family/familyStore'
import { FAMILY_KEY, FIRST_MEMBER_ID, activeMemberId, isDemoScope, memberKey } from '../family/memberScope'
import type { TransferStorage } from './storage'

/** Offline transfer moves one person's records: whoever is active. Demo people have no real records to move. */
export function transferMemberId(): string { return isDemoScope() ? FIRST_MEMBER_ID : activeMemberId() }

export function memberTransferStorage(storage: TransferStorage, memberId = transferMemberId()): TransferStorage {
  return {
    getItem: (key) => storage.getItem(memberKey(key, memberId)),
    setItem: (key, value) => { storage.setItem(memberKey(key, memberId), value) },
    removeItem: (key) => { storage.removeItem(memberKey(key, memberId)) },
  }
}

/** Every person of this device, for the check at start-up that finishes or rolls back an interrupted import. */
export function allMemberTransferStorages(storage: TransferStorage): TransferStorage[] {
  return parseFamilyMembers(storage.getItem(FAMILY_KEY)).map((member) => memberTransferStorage(storage, member.id))
}
