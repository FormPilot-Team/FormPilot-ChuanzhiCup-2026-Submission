import { describe, expect, it } from 'vitest'
import { buildTransfer, canonical, emptyRecords, KINDS, MAX_TRANSFER_BYTES, parseTransfer, summarize, transferJsonSchema } from '../src/features/migration/format'
import { applyImport, JOURNAL_KEY, LIMITS, previewImport, readTransferRecords, recoverInterruptedImport, STORAGE_KEYS, type TransferStorage } from '../src/features/migration/storage'
import { buildTrainingReport } from '../src/features/report/TrainingReportBuilder'
import { analyzeTraining } from '../src/features/analysis/TrainingAnalysisEngine'
import { buildRoutineReport } from '../src/features/routines/report/routineReport'
import { buildCustomActionReport } from '../src/features/workshop/report'
import { offlineFixtures } from './helpers/offlineTransferFixtures'
import { createDraftAction } from '../src/features/workshop/definition'
import { buildExport, planImport } from '../src/features/workshop/transfer'
import { makeSession } from './analysis-fixtures'
import { routineRecord } from './helpers/routineFixtures'

class Store implements TransferStorage {
  values = new Map<string, string>()
  failAt?: string
  persistentFailure = false
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) {
    if (this.failAt === key) { if (!this.persistentFailure) this.failAt = undefined; throw new Error('simulated quota/storage failure') }
    this.values.set(key, value)
  }
  removeItem(key: string) { this.values.delete(key) }
}
function seed(records = offlineFixtures()) {
  const store = new Store()
  for (const kind of KINDS) store.setItem(STORAGE_KEYS[kind], JSON.stringify(records[kind]))
  return store
}
const file = (records = offlineFixtures()) => JSON.stringify(buildTransfer(records))
const mutate = (fn: (data: ReturnType<typeof buildTransfer>) => void) => { const data = buildTransfer(offlineFixtures()); fn(data); return JSON.stringify(data) }

describe('offline transfer V1', () => {
  it('round-trips all recorder-produced fields through independent Web / adapter / Web storage, preserving reports and source', () => {
    const records = offlineFixtures()
    const web = seed(records)
    const androidAdapter = new Store()
    applyImport(previewImport(file(readTransferRecords(web)), androidAdapter), androidAdapter)
    const fromAndroid = buildTransfer(readTransferRecords(androidAdapter), 'android')
    const restoredWeb = new Store()
    applyImport(previewImport(JSON.stringify(fromAndroid), restoredWeb), restoredWeb)
    const restored = readTransferRecords(restoredWeb)
    expect(restored).toEqual(records)
    expect(buildTrainingReport(restored.warmup[0])).toEqual(buildTrainingReport(records.warmup[0]))
    expect(analyzeTraining(restored.warmup[0], restored.warmup)).toEqual(analyzeTraining(records.warmup[0], records.warmup))
    expect(buildRoutineReport(restored.routine[0], restored.routine)).toEqual(buildRoutineReport(records.routine[0], records.routine))
    expect(buildCustomActionReport(restored.customAction[0], restored.customAction)).toEqual(buildCustomActionReport(records.customAction[0], records.customAction))
    expect(summarize(restored).sources).toEqual({ live: 0, synthetic: 3, demo: 0 })
    expect(fromAndroid.producer).toBe('android')
  })

  it('preserves all six warmup exercises, detailed rep variants and analysis-v1 outputs without recalculation', () => {
    const session = makeSession({ id: 'synthetic-full-course', startedAt: Date.UTC(2026, 10, 29), source: 'synthetic' })
    const records = { ...emptyRecords(), warmup: [session] }
    const restored = parseTransfer(file(records)).records.warmup[0]
    expect(restored).toEqual(session)
    expect(restored.exercises).toHaveLength(6)
    expect(analyzeTraining(restored, [restored])).toEqual(analyzeTraining(session, [session]))
  })

  it.each(['baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'] as const)('preserves %s chapter data and rebuilds its current report', (programId) => {
    const routine = routineRecord({ id: `routine-synthetic-${programId}`, programId, source: 'synthetic' })
    const restored = parseTransfer(file({ ...emptyRecords(), routine: [routine] })).records.routine[0]
    expect(restored).toEqual(routine)
    expect(buildRoutineReport(restored, [restored])).toEqual(buildRoutineReport(routine, [routine]))
  })

  it('preserves missing optional legacy report metadata without fabricating it, and retains original live/demo labels', () => {
    const records = offlineFixtures()
    delete records.warmup[0].rulesVersion; delete records.warmup[0].mode
    records.warmup[0].source = 'demo'
    records.routine[0].source = 'live' // Synthetic test of a source label; not human evidence.
    const restored = parseTransfer(file(records)).records
    expect(restored).toEqual(records)
    expect(summarize(restored).sources).toEqual({ live: 1, synthetic: 1, demo: 1 })
    expect(restored.warmup[0]).not.toHaveProperty('rulesVersion')
  })

  it('preview and cancellation do not mutate storage; repeated imports are no-ops, including reordered object keys', () => {
    const store = seed()
    const before = [...store.values]
    const data = JSON.parse(file())
    data.records.warmup[0] = Object.fromEntries(Object.entries(data.records.warmup[0]).reverse())
    const preview = previewImport(JSON.stringify(data), store)
    expect(preview.duplicates).toBe(3)
    expect(preview.added).toEqual({ warmup: 0, routine: 0, customAction: 0 })
    expect([...store.values]).toEqual(before)
    applyImport(preview, store)
    expect([...store.values]).toEqual(before)
  })

  it('requires explicit conflict acknowledgement and keeps the full original local record', () => {
    const store = seed()
    const before = [...store.values]
    const text = mutate((data) => { data.records.customAction[0].actionName = '另一版本动作' })
    const preview = previewImport(text, store)
    expect(preview.conflicts).toHaveLength(1)
    expect(() => applyImport(preview, store)).toThrow(/冲突/)
    applyImport(preview, store, true)
    expect([...store.values]).toEqual(before)
  })

  it('flags cross-kind ID collisions, rejects ambiguous IDs inside a package, and counts identical duplicate rows', () => {
    const records = offlineFixtures()
    records.routine[0].id = records.customAction[0].id
    expect(() => file(records)).toThrow(/Session ID/)
    const local = seed({ ...emptyRecords(), customAction: offlineFixtures().customAction })
    const incoming = offlineFixtures()
    incoming.routine[0].id = incoming.customAction[0].id
    incoming.customAction = []
    expect(previewImport(file(incoming), local).conflicts).toHaveLength(1)
    const data = offlineFixtures(); data.warmup.push(structuredClone(data.warmup[0]))
    const preview = previewImport(file(data), new Store())
    expect(preview.duplicates).toBe(1)
    expect(preview.added.warmup).toBe(1)
  })

  it.each(KINDS)('blocks overflow for %s without evicting older history', (kind) => {
    const records = offlineFixtures()
    const full = emptyRecords()
    Object.assign(full, { [kind]: Array.from({ length: LIMITS[kind] }, (_, index) => ({ ...records[kind][0], id: kind === 'customAction' ? `custom-session-${index}-existing` : `${kind}-${index}`, startedAt: index })) })
    const store = seed(full)
    const before = [...store.values]
    const preview = previewImport(file(records), store)
    expect(preview.overLimit).toHaveLength(1)
    expect(() => applyImport(preview, store)).toThrow(/上限/)
    expect([...store.values]).toEqual(before)
  })

  it('fails closed on corrupt local rows instead of using repository filtering to overwrite them', () => {
    const store = seed()
    store.setItem(STORAGE_KEYS.routine, '[{"broken":true}]')
    const before = [...store.values]
    expect(() => previewImport(file(), store)).toThrow()
    expect(() => readTransferRecords(store)).toThrow()
    expect([...store.values]).toEqual(before)
    store.setItem(STORAGE_KEYS.warmup, '{bad')
    expect(() => readTransferRecords(store)).toThrow(/本地数据损坏/)
  })

  it('rejects stale previews and ignores tampered proposed writes', () => {
    const store = new Store()
    const preview = previewImport(file(), store)
    preview.next.warmup[0].courseOverallScore = 1
    applyImport(preview, store)
    expect(readTransferRecords(store).warmup[0].courseOverallScore).toBe(100)
    const stale = previewImport(file(), store)
    store.setItem(STORAGE_KEYS.routine, '[]')
    expect(() => applyImport(stale, store)).toThrow(/过期/)
  })

  it('does not alter scores, rep counts, timestamps or unknown local fields when merging new rows', () => {
    const records = offlineFixtures()
    const extra = { ...records.warmup[0], id: 'existing-private-field', unrelatedSecret: 'must-remain-local' }
    const store = seed({ ...emptyRecords(), warmup: [extra] })
    applyImport(previewImport(file(records), store), store)
    const stored = JSON.parse(store.getItem(STORAGE_KEYS.warmup)!)
    expect(stored.find((row: { id: string }) => row.id === extra.id)).toEqual(extra)
    expect(file(readTransferRecords(store))).not.toContain('must-remain-local')
    expect(stored.find((row: { id: string }) => row.id === records.warmup[0].id)).toEqual(records.warmup[0])
  })

  it('preserves UTC epoch values across timezone hints and sorts by numeric time then ID', () => {
    const records = offlineFixtures()
    records.warmup.push({ ...records.warmup[0], id: 'earlier', startedAt: records.warmup[0].startedAt - 86_400_000 })
    const packageValue = buildTransfer(records, 'web', new Date('2026-11-29T01:00:00Z'), 'Asia/Shanghai')
    const store = new Store(); applyImport(previewImport(JSON.stringify(packageValue), store), store)
    const restored = readTransferRecords(store)
    expect(restored.warmup.map((row) => row.startedAt)).toEqual([...records.warmup.map((row) => row.startedAt)].sort((a, b) => a - b))
    expect(buildTransfer(restored, 'android', new Date(), 'America/New_York').records).toEqual(restored)
  })

  it('uses an allowlist for nested fields and never enumerates unrelated localStorage keys', () => {
    const records = offlineFixtures()
    Object.assign(records.warmup[0], { cameraFrames: ['sensitive-image'], apiKey: 'secret-key' })
    Object.assign(records.warmup[0].exercises[0].repetitions[0].rep, { rawFrame: 'camera-pixels' })
    const store = seed(records); store.setItem('auth.token', 'secret-token')
    const exported = file(readTransferRecords(store))
    expect(exported).not.toMatch(/secret-key|secret-token|camera-pixels|sensitive-image/)
    const bad = mutate((data) => { Object.assign(data.records.routine[0].analysis!, { apiKey: 'secret-key' }) })
    expect(() => parseTransfer(bad)).toThrow(/未支持的字段/)
  })

  it.each([
    ['unsupported envelope version', () => mutate((d) => { Object.assign(d, { schemaVersion: 999 }) })],
    ['unsupported session version', () => mutate((d) => { Object.assign(d.records.routine[0], { schemaVersion: 999 }) })],
    ['unknown source', () => mutate((d) => { Object.assign(d.records.warmup[0], { source: 'unknown' }) })],
    ['missing source', () => mutate((d) => { delete (d.records.warmup[0] as Partial<typeof d.records.warmup[0]>).source })],
    ['bad numeric field', () => mutate((d) => { Object.assign(d.records.customAction[0], { reps: '1' }) })],
    ['unknown requirement', () => mutate((d) => { Object.assign(d.records.customAction[0].requirements[0], { id: 'unknown' }) })],
    ['invalid tally', () => mutate((d) => { d.records.customAction[0].passedReps = 1000 })],
    ['reversed session time', () => mutate((d) => { d.records.warmup[0].endedAt = 1 })],
    ['unknown field', () => mutate((d) => { Object.assign(d, { authToken: 'secret' }) })],
    ['invalid JSON', () => '{bad'], ['oversized file', () => ' '.repeat(MAX_TRANSFER_BYTES + 1)],
    ['wrong format', () => JSON.stringify(buildExport([]))],
  ])('rejects %s without any storage mutation', (_label, makeText) => {
    const store = seed(); const before = [...store.values]
    expect(() => previewImport(makeText(), store)).toThrow()
    expect([...store.values]).toEqual(before)
  })

  it('fails before writes if a rollback backup cannot be saved', () => {
    const store = seed(emptyRecords()); const before = [...store.values]
    store.failAt = JOURNAL_KEY
    expect(() => applyImport(previewImport(file(), store), store)).toThrow(/尚未开始/)
    expect([...store.values]).toEqual(before)
  })

  it('rolls back all categories after a mid-import storage failure', () => {
    const store = seed(emptyRecords()); const before = [...store.values]
    store.failAt = STORAGE_KEYS.routine
    expect(() => applyImport(previewImport(file(), store), store)).toThrow(/已回滚/)
    expect([...store.values]).toEqual(before)
  })

  it('recovers a crash journal before reading history, and refuses to destroy unrelated later data', () => {
    const store = seed(emptyRecords())
    const before = Object.fromEntries(KINDS.map((kind) => [kind, store.getItem(STORAGE_KEYS[kind])]))
    const after = Object.fromEntries(KINDS.map((kind) => [kind, JSON.stringify(offlineFixtures()[kind])]))
    store.setItem(JOURNAL_KEY, JSON.stringify({ version: 1, before, after }))
    store.setItem(STORAGE_KEYS.warmup, after.warmup)
    expect(() => readTransferRecords(store)).toThrow(/未完成/)
    expect(recoverInterruptedImport(store)).toBe(true)
    expect(readTransferRecords(store)).toEqual(emptyRecords())
    store.setItem(JOURNAL_KEY, JSON.stringify({ version: 1, before, after }))
    store.setItem(STORAGE_KEYS.routine, '[{"newer":"unrelated"}]')
    expect(() => recoverInterruptedImport(store)).toThrow(/其他页面/)
    expect(store.getItem(STORAGE_KEYS.routine)).toContain('unrelated')
    expect(store.getItem(JOURNAL_KEY)).not.toBeNull()
  })

  it('leaves the existing workshop JSON mechanism usable instead of creating a second action format', () => {
    const action = { ...createDraftAction(new Date('2026-11-29T01:00:00Z'), 'custom-synthetic-action'), name: '合成动作' }
    const planned = planImport(JSON.stringify(buildExport([action])), [])
    expect(planned.actions[0].id).toBe(action.id)
    expect(buildTransfer(offlineFixtures())).not.toHaveProperty('actions')
    expect(transferJsonSchema()).toHaveProperty('$schema')
    expect(canonical({ b: 1, a: 2 })).toBe(canonical({ a: 2, b: 1 }))
  })
})
