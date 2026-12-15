// 世界模型的用户开关。「示范等你」默认开；「未来的我」默认关，在 我的 → 设备与设置 里打开，
// 真人试过后再决定是否默认开。链接参数优先于设置：?future=1 / ?future=0、?pace=0。

export const FUTURE_SELF_STORAGE_KEY = 'formpilot.worldModel.futureSelf'

type Listener = () => void
const listeners = new Set<Listener>()

function readStored(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(FUTURE_SELF_STORAGE_KEY)
  } catch {
    return null
  }
}

/** 设置里的「未来的我」开关，未设置时为关 */
export function isFutureSelfPreferred(): boolean {
  return readStored() === '1'
}

export function setFutureSelfPreferred(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(FUTURE_SELF_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // 存储不可用时开关只在本页生效
  }
  for (const listener of listeners) listener()
}

export function subscribeFutureSelfPreference(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export interface WorldModelFlagsInput {
  search: string
  fast: boolean
  /** 开发用 synthetic 测试：“用户”绑在视频时间上，追不上放慢的视频，两项都只按链接参数打开 */
  synthetic: boolean
  futurePreferred: boolean
}

export interface WorldModelFlags {
  pace: boolean
  future: boolean
}

export function resolveWorldModelFlags({ search, fast, synthetic, futurePreferred }: WorldModelFlagsInput): WorldModelFlags {
  if (fast) return { pace: false, future: false }
  const params = new URLSearchParams(search)
  const pace = params.get('pace')
  const future = params.get('future')
  return {
    pace: synthetic ? pace === '1' : pace !== '0',
    future: future === '1' ? true : future === '0' ? false : !synthetic && futurePreferred,
  }
}
