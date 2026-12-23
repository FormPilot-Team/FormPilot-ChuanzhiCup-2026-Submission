import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_BOY_ID, DEMO_GRANDPA_ID } from '../src/features/demoData/demoFamily'
import { disableDemoData, enableDemoData } from '../src/features/demoData/demoData'
import { recordReader, recordStorage, scopedKey } from '../src/features/demoData/recordStorage'
import { familyActivities, lanternRound, memberActivities, movedToday, type FamilyActivity } from '../src/features/family/activity'
import { addMember, getFamily, parseFamilyMembers, reloadFamily, removeMember, subscribeFamily, switchMember, updateMember } from '../src/features/family/familyStore'
import { FAMILY_KEY, activeMemberId, memberKey } from '../src/features/family/memberScope'
import { historyKey } from '../src/features/island/session'
import { lessonSessions, type LessonSessionRecord } from '../src/features/lessons/session'
import { allMemberTransferStorages, memberTransferStorage } from '../src/features/migration/memberStorage'
import { LocalStorageRoutineSessionRepository, ROUTINE_SESSION_STORAGE_KEY } from '../src/features/routines/session/RoutineSessionRepository'
import { checkOfToday, vitalityRecords, type VitalityRecord } from '../src/features/vitality/store'
import { routineRecord } from './helpers/routineFixtures'

/** 家人档案: one device, several people, records that never mix. */
class MemoryStorage {
  private map = new Map<string, string>()
  get length() { return this.map.size }
  key(index: number) { return [...this.map.keys()][index] ?? null }
  getItem(key: string) { return this.map.get(key) ?? null }
  setItem(key: string, value: string) { this.map.set(key, String(value)) }
  removeItem(key: string) { this.map.delete(key) }
  clear() { this.map.clear() }
  dump() { return Object.fromEntries(this.map) }
}

const DAY = 86_400_000
const NOW = new Date(2026, 11, 23, 9).getTime()
let local: MemoryStorage
let tab: MemoryStorage

beforeEach(() => {
  local = new MemoryStorage()
  tab = new MemoryStorage()
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('sessionStorage', tab)
  reloadFamily()
})

const lesson = (id: string, startedAt: number, outcome: LessonSessionRecord['outcome'] = 'completed'): LessonSessionRecord => ({
  version: 1, id: `lesson-${id}`, lessonId: 'neck-shoulder', title: '三分钟颈肩课', startedAt, endedAt: startedAt + 180_000, activeMs: 180_000, outcome, steps: [],
  range: { turnLeft: null, turnRight: null, tiltLeft: null, tiltRight: null },
})
const check = (id: string, startedAt: number): VitalityRecord => ({
  version: 1, id, startedAt, endedAt: startedAt + 90_000, level: 'steady', measures: { reach: { left: 160, right: 158 }, squat: null, balance: null },
})

describe('family profiles', () => {
  it('starts with one person who owns everything recorded before there was a family', () => {
    local.setItem(ROUTINE_SESSION_STORAGE_KEY, JSON.stringify([routineRecord({ id: 'old', startedAt: NOW - DAY })]))
    expect(getFamily()).toEqual({ members: [{ id: 'local', name: '我', role: 'self', createdAt: 0 }], activeId: 'local' })
    expect(new LocalStorageRoutineSessionRepository().list().map((record) => record.id)).toEqual(['old'])
    expect(memberKey('formpilot.anything')).toBe('formpilot.anything')
  })

  it('keeps the records of two people apart and brings each back on return', () => {
    new LocalStorageRoutineSessionRepository().save(routineRecord({ id: 'mine', startedAt: NOW }))
    const grandpa = addMember({ name: ' 爷 爷 ', role: 'grandpa' }, NOW)!
    expect(grandpa.name).toBe('爷 爷')
    expect(activeMemberId()).toBe('local')
    expect(switchMember(grandpa.id)).toBe(true)
    expect(new LocalStorageRoutineSessionRepository().list()).toEqual([])
    new LocalStorageRoutineSessionRepository().save(routineRecord({ id: 'his', startedAt: NOW }))
    recordStorage()!.setItem(historyKey(), '[]')
    expect(local.getItem(`formpilot.member:${grandpa.id}:${ROUTINE_SESSION_STORAGE_KEY}`)).toContain('"his"')
    expect(scopedKey('formpilot.coach')).toBe(`formpilot.member:${grandpa.id}:formpilot.coach`)
    expect(new LocalStorageRoutineSessionRepository('local').list().map((record) => record.id)).toEqual(['mine'])
    switchMember('local')
    expect(new LocalStorageRoutineSessionRepository().list().map((record) => record.id)).toEqual(['mine'])
    expect(new LocalStorageRoutineSessionRepository(grandpa.id).list().map((record) => record.id)).toEqual(['his'])
  })

  it('remembers who was chosen, and a running page keeps its person when another tab changes it', () => {
    const boy = addMember({ name: '小宇', role: 'boy' }, NOW)!
    switchMember(boy.id)
    reloadFamily()
    expect(getFamily().activeId).toBe(boy.id)
    const stored = JSON.parse(local.getItem(FAMILY_KEY)!)
    local.setItem(FAMILY_KEY, JSON.stringify({ ...stored, activeId: 'local' }))
    expect(activeMemberId()).toBe(boy.id)
    reloadFamily()
    expect(activeMemberId()).toBe('local')
  })

  it('renames, limits and removes people together with their records only', () => {
    const seen = vi.fn()
    const stop = subscribeFamily(seen)
    expect(updateMember('local', { name: '妈妈', role: 'mum' })).toBe(true)
    expect(updateMember('local', { name: '   ' })).toBe(true)
    expect(getFamily().members[0]).toMatchObject({ name: '妈妈', role: 'mum' })
    const added = Array.from({ length: 9 }, (_, index) => addMember({ name: '', role: 'girl' }, NOW + index))
    expect(added.filter(Boolean)).toHaveLength(7)
    expect(added[0]!.name).toBe('女儿')
    expect(new Set(getFamily().members.map((member) => member.id)).size).toBe(8)
    const gone = added[0]!.id
    switchMember(gone)
    lessonSessions.save(lesson('hers', NOW))
    lessonSessions.save(lesson('first', NOW), 'local')
    expect(removeMember('local')).toBe(false)
    expect(removeMember(gone)).toBe(true)
    expect(activeMemberId()).toBe('local')
    expect(Object.keys(local.dump()).some((key) => key.includes(gone))).toBe(false)
    expect(lessonSessions.list().map((row) => row.id)).toEqual(['lesson-first'])
    expect(seen).toHaveBeenCalled()
    stop()
  })

  it('ignores a damaged family list instead of losing the first person', () => {
    expect(parseFamilyMembers('{oops')).toHaveLength(1)
    expect(parseFamilyMembers(JSON.stringify({ members: [{ id: '../x', name: 'a', role: 'dad', createdAt: 1 }, { id: 'm-1', name: '爸爸', role: 'dad', createdAt: 1 }, { id: 'm-1', name: 'twice', role: 'dad', createdAt: 1 }] }))
      .map((member) => member.name)).toEqual(['我', '爸爸'])
    local.setItem(FAMILY_KEY, JSON.stringify({ activeId: 'nobody', members: [] }))
    reloadFamily()
    expect(getFamily().activeId).toBe('local')
  })

  it('moves only the chosen person with the offline transfer', () => {
    const boy = addMember({ name: '小宇', role: 'boy' }, NOW)!
    const his = memberTransferStorage(local, boy.id)
    his.setItem('formpilot.k', '1')
    expect(local.getItem('formpilot.k')).toBeNull()
    expect(his.getItem('formpilot.k')).toBe('1')
    expect(allMemberTransferStorages(local).map((storage) => storage.getItem('formpilot.k'))).toEqual([null, '1'])
    his.removeItem('formpilot.k')
    expect(his.getItem('formpilot.k')).toBeNull()
  })
})

describe('what the family did', () => {
  it('counts finished sessions of every kind and says which part of the island they feed', () => {
    const boy = addMember({ name: '小宇', role: 'boy' }, NOW)!
    new LocalStorageRoutineSessionRepository().save(routineRecord({ id: 'r1', programId: 'taijiquan', startedAt: NOW - DAY }))
    new LocalStorageRoutineSessionRepository().save(routineRecord({ id: 'r2', outcome: 'incomplete', startedAt: NOW - DAY }))
    lessonSessions.save(lesson('a', NOW - 1000), boy.id)
    lessonSessions.save(lesson('b', NOW - 900, 'incomplete'), boy.id)
    vitalityRecords.save(check('c', NOW - 800), boy.id)
    vitalityRecords.save({ ...check('d', NOW - 700), rested: true }, boy.id)
    recordStorage(boy.id)!.setItem(historyKey(), JSON.stringify([{ sessionId: 'g', gameId: 'racing', actionType: 'racing', durationMs: 1, score: 1, accuracy: null, stability: null, playedAt: new Date(NOW - 600).toISOString() }]))
    expect(memberActivities('local', NOW).map(({ kind, focus }) => [kind, ...focus])).toEqual([['routine', 'balance']])
    expect(memberActivities(boy.id, NOW).map(({ kind, focus }) => [kind, ...focus])).toEqual([['lesson', 'neck'], ['check', 'balance'], ['game', 'balance']])
    expect([...movedToday(familyActivities(getFamily().members, NOW), NOW)]).toEqual([boy.id])
    expect(checkOfToday(NOW, boy.id)?.id).toBe('d')
    expect(checkOfToday(NOW + DAY, boy.id)).toBeNull()
  })

  it('lights one lantern per active day, holds the festival on the seventh and starts again', () => {
    const on = (...days: number[]): FamilyActivity[] => days.map((day) => ({ memberId: day % 2 ? 'a' : 'b', at: NOW - day * DAY, kind: 'lesson', focus: ['neck'] }))
    expect(lanternRound([], NOW)).toEqual({ days: [], festival: false, litToday: false })
    expect(lanternRound(on(9, 5, 5, 3), NOW)).toMatchObject({ festival: false, litToday: false, days: [{}, {}, {}] })
    const six = on(12, 8, 5, 4, 2, 1)
    expect(lanternRound(six, NOW).days).toHaveLength(6)
    expect(lanternRound([...six, ...on(0)], NOW)).toMatchObject({ festival: true, litToday: true })
    expect(lanternRound([...six, ...on(0)], NOW).days).toHaveLength(7)
    expect(lanternRound([...six, ...on(0)], NOW + DAY)).toEqual({ days: [], festival: false, litToday: false })
    expect(lanternRound([...six, ...on(0, -1)], NOW + DAY).days).toHaveLength(1)
  })

  it('keeps counting lanterns after the oldest records have made room, and forgets somebody who left', () => {
    const boy = addMember({ name: '小宇', role: 'boy' }, NOW)!
    const play = (id: string, day: number, rounds: number) => recordStorage(id)!.setItem(historyKey(), JSON.stringify(Array.from({ length: rounds }, (_, index) => ({ sessionId: `${id}-${day}-${index}`, gameId: 'racing', actionType: 'racing', durationMs: 1, score: 1, accuracy: null, stability: null, playedAt: new Date(NOW + day * DAY - index * 1000).toISOString() }))))
    const lit = (day: number) => lanternRound(familyActivities(getFamily().members, NOW + day * DAY), NOW + day * DAY)
    // Each day only the newest rounds are still in the list, as when a long history has reached its limit.
    const seen = Array.from({ length: 9 }, (_, day) => { play('local', day, 3); return lit(day).days.length })
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 1, 2])
    play(boy.id, 9, 1)
    expect(lit(9).days.map((day) => day.memberIds)).toEqual([['local'], ['local'], [boy.id]])
    // The island grows from sessions, not from days that are only remembered.
    expect(familyActivities(getFamily().members, NOW + 9 * DAY).filter((row) => row.focus.length)).toHaveLength(4)
    removeMember(boy.id)
    expect(lit(9).days).toHaveLength(2)
    expect(local.getItem('formpilot.family-days:v1')).not.toContain(boy.id)
  })
})

describe('the demo family', () => {
  it('shows three people whose next session lights the seventh lantern, and leaves the real family alone', async () => {
    addMember({ name: '爸爸', role: 'dad' }, NOW)
    const before = local.dump()
    expect(await enableDemoData(NOW)).toBe(true)
    expect(getFamily().members.map((member) => member.name)).toEqual(['爷爷', '妈妈', '小宇'])
    expect(activeMemberId()).toBe('local')
    const activities = familyActivities(getFamily().members, NOW)
    expect(movedToday(activities, NOW).size).toBe(0)
    expect(lanternRound(activities, NOW).days).toHaveLength(6)
    expect(activities.filter((activity) => activity.focus.includes('neck'))).toHaveLength(9)
    expect(activities.filter((activity) => activity.focus.includes('balance'))).toHaveLength(5)
    expect(vitalityRecords.list(DEMO_GRANDPA_ID)).toHaveLength(2)
    switchMember(DEMO_BOY_ID)
    lessonSessions.save(lesson('live', NOW))
    expect(recordReader.getItem(ROUTINE_SESSION_STORAGE_KEY)).toBeNull()
    expect(lanternRound(familyActivities(getFamily().members, NOW), NOW).festival).toBe(true)
    expect(local.dump()).toEqual(before)
    disableDemoData()
    expect(getFamily().members.map((member) => member.name)).toEqual(['我', '爸爸'])
    expect(tab.length).toBe(0)
  })
})
