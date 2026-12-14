import { isTrainingSessionState, type TrainingSessionState } from '../training/types'
import { isRoutineSessionRecord, type RoutineSessionRecord } from '../routines/session/types'
import { isCustomSessionRecord, type CustomActionSessionRecord } from '../workshop/session'
import { fail, isObject, projectRecord, RECORD_SCHEMAS, toJsonSchema } from './recordSchema'

export { MigrationError } from './recordSchema'
export const TRANSFER_FORMAT = 'formpilot-offline-training'
export const TRANSFER_VERSION = 1
export const MAX_TRANSFER_BYTES = 20_000_000
export const KINDS = ['warmup', 'routine', 'customAction'] as const
export type RecordKind = typeof KINDS[number]
export type SessionRecord = TrainingSessionState | RoutineSessionRecord | CustomActionSessionRecord
export interface TrainingRecords {
  warmup: TrainingSessionState[]
  routine: RoutineSessionRecord[]
  customAction: CustomActionSessionRecord[]
}
export interface TransferPackage {
  format: typeof TRANSFER_FORMAT
  schemaVersion: typeof TRANSFER_VERSION
  exportedAt: string
  producer: 'web' | 'android'
  timeZone: string
  records: TrainingRecords
}

export const LABELS: Record<RecordKind, string> = { warmup: '热身训练', routine: '功法训练', customAction: '自定义动作训练' }
export const emptyRecords = (): TrainingRecords => ({ warmup: [], routine: [], customAction: [] })

/** Stable comparison ignores JSON object key order, but preserves every stored value and array order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (isObject(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}

function nativeAccepts(kind: RecordKind, record: unknown): boolean {
  return kind === 'warmup' ? isTrainingSessionState(record) : kind === 'routine' ? isRoutineSessionRecord(record) : isCustomSessionRecord(record)
}

export function checkedRecord(kind: RecordKind, value: unknown, importing: boolean): SessionRecord {
  const record = projectRecord(kind, value, importing)
  if (!nativeAccepts(kind, record)) fail(LABELS[kind], '未通过现有训练记录校验')
  return record as SessionRecord
}

export function checkRecords(value: unknown, importing: boolean): TrainingRecords {
  if (!isObject(value) || Object.keys(value).some((key) => !KINDS.includes(key as RecordKind))) fail('records', '训练类型不受支持')
  const records = emptyRecords()
  // Session IDs are global in report URLs. An ambiguous ID, even across types, cannot be guessed.
  const seen = new Map<string, { kind: RecordKind; text: string }>()
  for (const kind of KINDS) {
    const entries = value[kind]
    if (!Array.isArray(entries) || entries.length > 1000) fail(LABELS[kind], '记录列表无效或超过 1000 条')
    for (const entry of entries) {
      const record = checkedRecord(kind, entry, importing)
      const previous = seen.get(record.id)
      const text = canonical(record)
      if (previous && (previous.kind !== kind || previous.text !== text)) fail(record.id, '文件内同一 Session ID 对应不同记录')
      seen.set(record.id, { kind, text })
      // Identical entries remain here so the preview can account for duplicates explicitly.
      ;(records[kind] as SessionRecord[]).push(record)
    }
  }
  return records
}

export function buildTransfer(records: TrainingRecords, producer: TransferPackage['producer'] = 'web', now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'): TransferPackage {
  return parseTransfer(JSON.stringify({ format: TRANSFER_FORMAT, schemaVersion: TRANSFER_VERSION, exportedAt: now.toISOString(), producer, timeZone, records: checkRecords(records, false) }))
}

export function parseTransfer(text: string): TransferPackage {
  if (new TextEncoder().encode(text).length > MAX_TRANSFER_BYTES) fail('文件', '超过 20 MB 上限')
  let value: unknown
  try { value = JSON.parse(text) } catch { return fail('文件', '不是有效的 JSON，原有数据未修改') }
  if (!isObject(value) || value.format !== TRANSFER_FORMAT) fail('文件', '请选择 FormPilot 离线训练迁移文件；动作定义请到动作工坊导入')
  if (value.schemaVersion !== TRANSFER_VERSION) fail('schemaVersion', '迁移版本不受支持，请使用兼容版本；不会猜测转换')
  const fields = ['format', 'schemaVersion', 'exportedAt', 'producer', 'timeZone', 'records']
  if (Object.keys(value).some((key) => !fields.includes(key))) fail('文件', '包含未支持的顶层字段')
  if (typeof value.exportedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*Z$/u.test(value.exportedAt) || !Number.isFinite(Date.parse(value.exportedAt))) fail('exportedAt', '必须为有效的 UTC ISO 时间')
  if (value.producer !== 'web' && value.producer !== 'android') fail('producer', '来源平台无效')
  if (typeof value.timeZone !== 'string' || !value.timeZone || value.timeZone.length > 100) fail('timeZone', '时区提示无效')
  return { format: TRANSFER_FORMAT, schemaVersion: TRANSFER_VERSION, exportedAt: value.exportedAt, producer: value.producer, timeZone: value.timeZone, records: checkRecords(value.records, true) }
}

export function summarize(records: TrainingRecords) {
  const all = KINDS.flatMap((kind): SessionRecord[] => records[kind])
  const times = all.map((record) => record.startedAt)
  return {
    total: all.length, counts: Object.fromEntries(KINDS.map((kind) => [kind, records[kind].length])) as Record<RecordKind, number>,
    first: times.length ? Math.min(...times) : null, last: times.length ? Math.max(...times) : null,
    sources: { live: all.filter((r) => r.source === 'live').length, synthetic: all.filter((r) => r.source === 'synthetic').length, demo: all.filter((r) => r.source === 'demo').length },
  }
}

export function transferJsonSchema(): Record<string, unknown> {
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'FormPilot offline training transfer V1', type: 'object', additionalProperties: false,
    required: ['format', 'schemaVersion', 'exportedAt', 'producer', 'timeZone', 'records'], properties: {
      format: { const: TRANSFER_FORMAT }, schemaVersion: { const: TRANSFER_VERSION }, exportedAt: { type: 'string', format: 'date-time', pattern: 'Z$' },
      producer: { enum: ['web', 'android'] }, timeZone: { type: 'string', minLength: 1, maxLength: 100 },
      records: { type: 'object', additionalProperties: false, required: [...KINDS], properties: Object.fromEntries(KINDS.map((kind) => [kind, { type: 'array', maxItems: 1000, items: toJsonSchema(RECORD_SCHEMAS[kind]) }])) },
    } }
}
