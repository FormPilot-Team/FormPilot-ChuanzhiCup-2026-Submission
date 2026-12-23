import { freeTrainingPath, lessonPath } from '../../app/routes'
import { LANTERNS } from '../../features/family/activity'
import type { FamilyMember } from '../../features/family/familyStore'
import { GROWTH_BOX, MAP_SIZE, growthLayer } from '../../features/island/grown'
import { MAX_GROWTH, growthHint, growthName, growthState, type GrowthPlace, type PlaceGrowth } from '../../features/island/growth'
import { GROWTH_PLACES, type IslandLife } from '../../features/island/useIslandLife'
import { FamilyAvatar } from '../family/FamilyAvatar'
import { LanternRow } from '../family/LanternRow'

const percent = (value: number, whole: number) => `${(value / whole) * 100}%`

/** The painted growth, exactly on top of the map. */
export function IslandGrowthLayers({ life }: { life: IslandLife }) {
  return GROWTH_PLACES.map((place) => {
    const [left, top, right, bottom] = GROWTH_BOX[place]
    const style = { left: percent(left, MAP_SIZE.width), top: percent(top, MAP_SIZE.height), width: percent(right - left, MAP_SIZE.width), height: percent(bottom - top, MAP_SIZE.height) }
    const old = life.before[place]
    const now = growthLayer(place, life.shown[place]), was = old === undefined ? null : growthLayer(place, old)
    return (
      <div key={place} className="island-growth" style={style} data-place={place} data-level={life.shown[place]} data-testid={`island-${place}`} aria-hidden="true">
        {was ? <img key={`was-${old}`} src={was} alt="" className="is-old" /> : null}
        {now ? <img key={`now-${life.shown[place]}`} src={now} alt="" className={old === undefined ? undefined : 'is-new'} /> : null}
      </div>
    )
  })
}

function Faces({ growth, members }: { growth: PlaceGrowth; members: readonly FamilyMember[] }) {
  return <span className="island-faces">{growth.helpers.slice(0, 4).map(({ memberId }) => { const member = members.find((item) => item.id === memberId); return member ? <FamilyAvatar key={memberId} role={member.role} /> : null })}</span>
}

/** Under the place, clear of its label. */
const CAPTION_TOP: Readonly<Record<GrowthPlace, string>> = { orchard: '45%', lighthouse: '28%' }

/** Says at the place itself what just happened, and thanks to whom. */
export function IslandCaption({ life }: { life: IslandLife }) {
  const { caption, growth, members } = life
  if (!caption) return null
  if (caption === 'festival') return <p className="island-news is-festival" role="status" data-testid="island-news"><strong>岛上办灯会啦</strong><span>七盏灯都亮了</span></p>
  const [left, , right] = GROWTH_BOX[caption]
  return (
    <p className="island-news" role="status" style={{ left: percent((left + right) / 2, MAP_SIZE.width), top: CAPTION_TOP[caption] }} data-testid="island-news">
      <strong>{growthName(caption)}{growthState(growth[caption])}</strong><Faces growth={growth[caption]} members={members} />
    </p>
  )
}

const WAY: Readonly<Record<GrowthPlace, string>> = { orchard: `${lessonPath('neck-shoulder')}?go=1`, lighthouse: freeTrainingPath('knee_raise') }

/** The family's island at a glance, in one line: how far both places are and how many lanterns are lit. */
export function IslandFamilyBar({ life }: { life: IslandLife }) {
  const { growth, members } = life
  const lit = growth.lanterns.days.length
  return (
    <section className="island-hud-pill island-family" aria-label="全家的岛" data-testid="island-family">
      {GROWTH_PLACES.map((place) => (
        <a key={place} href={WAY[place]} className="island-family-place" data-place={place} title={growthHint(growth[place])}>
          <span>{growthName(place)}</span>
          <span className="island-family-dots" role="img" aria-label={`第 ${growth[place].level} 级，共 ${MAX_GROWTH} 级`}>{Array.from({ length: MAX_GROWTH }, (_, index) => <i key={index} data-on={index < life.shown[place]} />)}</span>
        </a>
      ))}
      <div className="island-family-lanterns">
        <LanternRow round={growth.lanterns} members={members} />
        <small>{life.festival ? '今晚灯会' : growth.lanterns.festival ? '七盏灯都亮了' : `再亮 ${LANTERNS - lit} 盏，办灯会`}</small>
      </div>
    </section>
  )
}
