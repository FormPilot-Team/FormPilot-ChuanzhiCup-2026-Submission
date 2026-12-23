import { vi } from 'vitest'

/** Browser storage for tests that run without a browser. */
export class MemoryStorage {
  private map = new Map<string, string>()
  get length() { return this.map.size }
  key(index: number) { return [...this.map.keys()][index] ?? null }
  getItem(key: string) { return this.map.get(key) ?? null }
  setItem(key: string, value: string) { this.map.set(key, String(value)) }
  removeItem(key: string) { this.map.delete(key) }
  clear() { this.map.clear() }
}

/** Fresh, empty local and session storage. */
export function stubBrowserStorage(): MemoryStorage {
  const local = new MemoryStorage()
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('sessionStorage', new MemoryStorage())
  return local
}
