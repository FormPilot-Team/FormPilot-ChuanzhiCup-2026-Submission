import { useEffect, useMemo, useState } from 'react'
import { dayKey, familyActivities } from '../family/activity'
import type { FamilyMember } from '../family/familyStore'
import { useFamily } from '../family/useFamily'
import { useCoachVoice } from '../voice/useCoachVoice'
import { islandGrowth, type GrowthPlace, type IslandGrowth } from './growth'
import { keepSeenIsland, seenIsland } from './grown'

export const GROWTH_PLACES = ['orchard', 'lighthouse'] as const
const FIRST_MS = 1300
const NEXT_MS = 3400
const CAPTION_MS = 6500
const VOICE: Readonly<Record<GrowthPlace, string>> = { orchard: 'isl_blossom', lighthouse: 'isl_tower' }

export interface IslandLife {
  growth: IslandGrowth
  members: readonly FamilyMember[]
  /** What the map shows right now; it catches up with what the family did. */
  shown: Readonly<Record<GrowthPlace, number>>
  /** The level before, while a place is changing. */
  before: Readonly<Partial<Record<GrowthPlace, number>>>
  caption: GrowthPlace | 'festival' | null
  festival: boolean
}

/** 岛跟着全家长: what grew since the last visit grows now, one place after the other, and then the lantern festival. */
export function useIslandLife(records: number, still: boolean): IslandLife {
  const { members } = useFamily()
  const { tell, note } = useCoachVoice()
  const growth = useMemo(() => { void records; const now = Date.now(); return islandGrowth(familyActivities(members, now), now) }, [members, records])
  const [shown, setShown] = useState(() => { const seen = seenIsland(); return { orchard: Math.min(seen.orchard, growth.orchard.level), lighthouse: Math.min(seen.lighthouse, growth.lighthouse.level) } })
  const [before, setBefore] = useState<IslandLife['before']>({})
  const [caption, setCaption] = useState<IslandLife['caption']>(null)
  const [festival, setFestival] = useState(() => growth.lanterns.festival && seenIsland().festival === dayKey(Date.now()))
  useEffect(() => {
    const seen = seenIsland()
    const today = dayKey(Date.now())
    const timers: number[] = []
    const later = (ms: number, run: () => void) => { timers.push(window.setTimeout(run, still ? 0 : ms)) }
    let at = FIRST_MS
    for (const place of GROWTH_PLACES) {
      const level = growth[place].level
      if (level <= seen[place]) { setShown((now) => (now[place] === level ? now : { ...now, [place]: level })); continue }
      later(at, () => {
        setBefore((now) => ({ ...now, [place]: seen[place] }))
        setShown((now) => ({ ...now, [place]: level }))
        setCaption(place)
        note('grow')
        tell(VOICE[place])
        keepSeenIsland({ ...seenIsland(), [place]: level })
      })
      at += NEXT_MS
    }
    if (growth.lanterns.festival && seen.festival !== today) {
      later(at, () => {
        setFestival(true)
        setCaption('festival')
        note('lantern')
        tell('isl_festival')
        keepSeenIsland({ ...seenIsland(), festival: today })
      })
      at += NEXT_MS
    }
    if (at > FIRST_MS) timers.push(window.setTimeout(() => setCaption(null), at - NEXT_MS + CAPTION_MS))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [growth, note, still, tell])
  return { growth, members, shown, before, caption, festival }
}
