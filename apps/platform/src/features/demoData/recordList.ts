import { recordStorage } from './recordStorage'

/** One small list of records per person (short lessons, vitality checks): newest first, bounded, invalid rows ignored. */
export interface RecordList<T> {
  list(memberId?: string): T[]
  save(record: T, memberId?: string): boolean
}

export function createRecordList<T extends { id: string; startedAt: number }>(key: string, isValid: (value: unknown) => value is T, limit = 200): RecordList<T> {
  const read = (memberId?: string): T[] => {
    try {
      const rows: unknown = JSON.parse(recordStorage(memberId)?.getItem(key) ?? '[]')
      return Array.isArray(rows) ? rows.filter(isValid).sort((a, b) => b.startedAt - a.startedAt) : []
    } catch { return [] }
  }
  return {
    list: read,
    save(record, memberId) {
      const storage = recordStorage(memberId)
      if (!storage || !isValid(record)) return false
      const rows = [record, ...read(memberId).filter((row) => row.id !== record.id)].sort((a, b) => b.startedAt - a.startedAt).slice(0, limit)
      try { storage.setItem(key, JSON.stringify(rows)); return true } catch { return false }
    },
  }
}

export function isFiniteNumber(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) }
