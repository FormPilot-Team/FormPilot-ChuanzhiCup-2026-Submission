import { SESSION_STORAGE_KEY } from '../training/LocalStorageTrainingSessionRepository'
import { ROUTINE_SESSION_RETENTION, ROUTINE_SESSION_STORAGE_KEY } from '../routines/session/RoutineSessionRepository'
import { CUSTOM_SESSION_STORAGE_KEY, MAX_CUSTOM_SESSIONS } from '../workshop/session'
import { canonical, checkRecords, emptyRecords, KINDS, LABELS, parseTransfer, type RecordKind, type SessionRecord, type TrainingRecords, type TransferPackage } from './format'
import { fail, isObject, MigrationError } from './recordSchema'

export type TransferStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export const STORAGE_KEYS: Record<RecordKind, string> = { warmup: SESSION_STORAGE_KEY, routine: ROUTINE_SESSION_STORAGE_KEY, customAction: CUSTOM_SESSION_STORAGE_KEY }
export const LIMITS: Record<RecordKind, number> = { warmup: 20, routine: ROUTINE_SESSION_RETENTION, customAction: MAX_CUSTOM_SESSIONS }
export const JOURNAL_KEY = 'formpilot.offline-transfer-journal:v1'
type Snapshot = Record<RecordKind, string | null>
export interface Conflict { kind: RecordKind; id: string; existingKind: RecordKind }
export interface ImportPreview {
  transfer: TransferPackage
  before: Snapshot
  incoming: Record<RecordKind, number>
  added: Record<RecordKind, number>
  duplicates: number
  conflicts: Conflict[]
  overLimit: string[]
  next: TrainingRecords
}

function snapshot(storage: TransferStorage): Snapshot {
  return Object.fromEntries(KINDS.map((kind) => [kind, storage.getItem(STORAGE_KEYS[kind])])) as Snapshot
}

function decode(before: Snapshot): TrainingRecords {
  const records: Record<string, unknown> = {}
  for (const kind of KINDS) {
    try { records[kind] = before[kind] === null ? [] : JSON.parse(before[kind]!) } catch { return fail(LABELS[kind], '本地数据损坏，已停止操作并保留原文；请先备份修复') }
  }
  // Never use repository.list() here: those intentionally hide invalid rows, which would silently discard data.
  return checkRecords(records, false)
}

export function readTransferRecords(storage: TransferStorage): TrainingRecords {
  if (storage.getItem(JOURNAL_KEY) !== null) fail('数据保护', '检测到未完成的导入，请刷新页面恢复后再试')
  return decode(snapshot(storage))
}

export function previewImport(text: string, storage: TransferStorage): ImportPreview {
  if (storage.getItem(JOURNAL_KEY) !== null) fail('数据保护', '检测到未完成的导入，请刷新页面恢复后再试')
  const transfer = parseTransfer(text)
  const before = snapshot(storage)
  const current = decode(before)
  const next = structuredClone(current)
  const seen = new Map<string, { kind: RecordKind; record: SessionRecord }>()
  for (const kind of KINDS) for (const record of current[kind]) {
    if (seen.has(record.id)) fail('本地数据', `存在重复 Session ID ${record.id}，请先备份处理`)
    seen.set(record.id, { kind, record })
  }
  const added = { warmup: 0, routine: 0, customAction: 0 }
  const incoming = { warmup: 0, routine: 0, customAction: 0 }
  const conflicts: Conflict[] = []
  let duplicates = 0
  for (const kind of KINDS) for (const record of transfer.records[kind]) {
    incoming[kind] += 1
    const existing = seen.get(record.id)
    if (existing) {
      if (existing.kind === kind && canonical(existing.record) === canonical(record)) duplicates += 1
      else conflicts.push({ kind, id: record.id, existingKind: existing.kind })
      continue
    }
    seen.set(record.id, { kind, record })
    ;(next[kind] as SessionRecord[]).push(structuredClone(record))
    added[kind] += 1
  }
  const overLimit: string[] = []
  for (const kind of KINDS) {
    if (added[kind] > 0 && next[kind].length > LIMITS[kind]) overLimit.push(`${LABELS[kind]}合并后 ${next[kind].length} 条，超过现有 ${LIMITS[kind]} 条上限；不会删除原记录，请缩小导入范围`)
    ;(next[kind] as SessionRecord[]).sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
  }
  return { transfer, before, incoming, added, duplicates, conflicts, overLimit, next }
}

function sameSnapshot(left: Snapshot, right: Snapshot): boolean { return KINDS.every((kind) => left[kind] === right[kind]) }

/** Journal first, verify every write, then commit by removing the journal. No training retention rules are invoked. */
export function applyImport(preview: ImportPreview, storage: TransferStorage, skipConflicts = false): void {
  if (storage.getItem(JOURNAL_KEY) !== null) fail('数据保护', '已有未完成的导入，请刷新页面')
  if (!sameSnapshot(preview.before, snapshot(storage))) fail('导入预览已过期', '本地训练数据已变化，请重新选择文件并确认')
  // The UI preview is not trusted as a mutable transaction object. Rebuild it at confirmation time.
  const fresh = previewImport(JSON.stringify(preview.transfer), storage)
  if (fresh.overLimit.length) fail('历史数量上限', fresh.overLimit.join('；'))
  if (fresh.conflicts.length && !skipConflicts) fail('冲突', '请明确确认跳过冲突、保留本机记录，或取消导入')
  const changed = KINDS.filter((kind) => fresh.added[kind] > 0)
  if (!changed.length) return
  // Preserve original local rows byte-for-value (including fields not exported by V1).
  // For new rows use validated closed records. Sorting does not edit any existing row.
  const after = { ...fresh.before }
  for (const kind of changed) {
    const original = fresh.before[kind] === null ? [] : JSON.parse(fresh.before[kind]!) as SessionRecord[]
    const ids = new Set(original.map((record: SessionRecord) => record.id))
    const merged = [...original, ...(fresh.next[kind] as SessionRecord[]).filter((record) => !ids.has(record.id))]
    merged.sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
    after[kind] = JSON.stringify(merged)
  }
  const journal = JSON.stringify({ version: 1, before: fresh.before, after })
  try {
    storage.setItem(JOURNAL_KEY, journal)
    if (storage.getItem(JOURNAL_KEY) !== journal) fail('数据保护', '无法保存回滚备份')
  } catch { fail('存储空间', '无法保存回滚备份，导入尚未开始，原数据未修改') }
  try {
    if (!sameSnapshot(fresh.before, snapshot(storage))) fail('导入预览已过期', '其他页面修改了数据，请重新预览')
    for (const kind of changed) {
      storage.setItem(STORAGE_KEYS[kind], after[kind]!)
      if (storage.getItem(STORAGE_KEYS[kind]) !== after[kind]) fail('存储', '写入后校验失败')
    }
    storage.removeItem(JOURNAL_KEY)
    if (storage.getItem(JOURNAL_KEY) !== null) fail('存储', '提交标记清除失败')
  } catch (error) {
    try { recoverInterruptedImport(storage) } catch { fail('回滚待恢复', '存储当前不可写；已保留恢复日志，请关闭其他训练页面并释放空间，然后刷新。不要清除浏览器数据') }
    throw new MigrationError(`导入失败并已回滚：${error instanceof Error ? error.message : '存储不可用'}`)
  }
}

/** Called before either app reads history. A crash between individual localStorage writes restores the pre-import snapshot. */
export function recoverInterruptedImport(storage: TransferStorage): boolean {
  const raw = storage.getItem(JOURNAL_KEY)
  if (raw === null) return false
  let value: unknown
  try { value = JSON.parse(raw) } catch { return fail('恢复日志', '无法读取，请保留浏览器数据并联系维护人员') }
  if (!isObject(value) || value.version !== 1 || !isObject(value.before) || !isObject(value.after)) fail('恢复日志', '版本或结构无效')
  for (const kind of KINDS) for (const entry of [value.before[kind], value.after[kind]]) if (entry !== null && typeof entry !== 'string') fail('恢复日志', '快照无效')
  // Refuse to overwrite unrelated changes from a different tab after a crash.
  const now = snapshot(storage)
  for (const kind of KINDS) if (now[kind] !== value.before[kind] && now[kind] !== value.after[kind]) fail('恢复日志', '发现其他页面的新数据，已停止自动恢复，请保留数据并联系维护人员')
  for (const kind of KINDS) {
    const previous = value.before[kind] as string | null
    if (now[kind] === previous) continue
    if (previous === null) storage.removeItem(STORAGE_KEYS[kind])
    else storage.setItem(STORAGE_KEYS[kind], previous)
    if (storage.getItem(STORAGE_KEYS[kind]) !== previous) fail('恢复日志', '恢复后校验失败')
  }
  storage.removeItem(JOURNAL_KEY)
  if (storage.getItem(JOURNAL_KEY) !== null) fail('恢复日志', '无法清除恢复标记')
  return true
}

export function selectKinds(records: TrainingRecords, selected: readonly RecordKind[]): TrainingRecords {
  const result = emptyRecords()
  for (const kind of selected) Object.assign(result, { [kind]: records[kind] })
  return result
}
