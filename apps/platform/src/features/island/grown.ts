import { recordStorage } from '../demoData/recordStorage'
import { FIRST_MEMBER_ID } from '../family/memberScope'
import { MAX_GROWTH, type GrowthPlace } from './growth'

/** Where the painted growth lies on the map, in map pixels (scripts/island/growth.py paints exactly these boxes). */
export const MAP_SIZE = { width: 3840, height: 2160 } as const
export const GROWTH_BOX: Readonly<Record<GrowthPlace, readonly [number, number, number, number]>> = {
  orchard: [1060, 500, 1620, 870],
  lighthouse: [2900, 0, 3240, 600],
}
export function growthLayer(place: GrowthPlace, level: number): string | null {
  // The map itself shows the orchard before its first blossom; the tower is painted at every height.
  return place === 'orchard' && level === 0 ? null : `/web-v1/game/growth/map/${place}-${level}.webp`
}
/** The lamp of the lighthouse at each level, as a share of the map. */
export const LAMP_AT: ReadonlyArray<{ x: number; y: number }> = [0.1552, 0.1326, 0.1077, 0.0864, 0.0651].map((y) => ({ x: 0.7997, y }))

/** What the family saw on its last visit: only what is new since then grows before their eyes. */
export interface SeenIsland { orchard: number; lighthouse: number; festival: string | null }
const SEEN_KEY = 'formpilot.island-seen:v1'
const NOTHING: SeenIsland = { orchard: 0, lighthouse: 0, festival: null }

export function seenIsland(): SeenIsland {
  try {
    const value = JSON.parse(recordStorage(FIRST_MEMBER_ID)?.getItem(SEEN_KEY) ?? 'null') as Partial<SeenIsland> | null
    const level = (seen: unknown) => (Number.isInteger(seen) && (seen as number) >= 0 && (seen as number) <= MAX_GROWTH ? seen as number : 0)
    return value ? { orchard: level(value.orchard), lighthouse: level(value.lighthouse), festival: typeof value.festival === 'string' ? value.festival : null } : NOTHING
  } catch { return NOTHING }
}
export function keepSeenIsland(seen: SeenIsland): void {
  try { recordStorage(FIRST_MEMBER_ID)?.setItem(SEEN_KEY, JSON.stringify(seen)) } catch { /* the growth simply plays again next time */ }
}
