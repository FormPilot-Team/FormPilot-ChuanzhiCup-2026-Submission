import { HeartPulse, Moon, RotateCcw, Sun, SunMedium, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GAMES_PATH, TODAY_CHECK_PATH, TODAY_PATH } from '../../app/routes'
import { resolveCoachDecisionRuntime } from '../../app/coachDecisionConfig'
import { FamilyAvatar } from '../../components/family/FamilyAvatar'
import { LanternRow } from '../../components/family/LanternRow'
import { MemberDialog, type MemberDialogRequest } from '../../components/family/MemberDialog'
import { WebShell } from '../../components/web/WebShell'
import { gameLineUp } from '../../features/coachAgent/recommendation/games'
import { runCoachDecision } from '../../features/coachAgent/runDecision'
import { LANTERNS, familyActivities } from '../../features/family/activity'
import { useFamily } from '../../features/family/useFamily'
import { growthHint, growthName, growthState, islandGrowth, type PlaceGrowth } from '../../features/island/growth'
import { islandGame } from '../../features/island/session'
import { assessVitality, type VitalityView } from '../../features/vitality/assess'
import { coachProfileFor, dealCards, type EnginePicks, type TodayCardId } from '../../features/vitality/cards'
import { DAY_TEXT, LEVEL_LINES, dayPart, welcomeLines } from '../../features/vitality/greeting'
import { CHECK_STAGES } from '../../features/vitality/protocol'
import { checkOfToday, createVitalityId, vitalityRecords, type VitalityLevel } from '../../features/vitality/store'
import { useCoachVoice } from '../../features/voice/useCoachVoice'
import { StageIcon } from './StageIcon'
import { TodayCards } from './TodayCards'
import '../../styles/family.css'
import '../../styles/today.css'

const ALL_CARDS: readonly TodayCardId[] = ['train', 'play', 'together']
const STEP_TEXT = { reach: '举手三次', squat: '下蹲 20 秒', balance: '单脚站 10 秒' } as const
const LEVEL_ICON = { great: Sun, steady: SunMedium, gentle: Moon } as const
const GREETED_KEY = 'formpilot.today-greeted'

async function gamePackages(): Promise<string[]> {
  const response = await fetch('/island/games.json', { cache: 'no-store' })
  if (!response.ok) return []
  const ids: unknown = await response.json()
  return Array.isArray(ids) ? ids.filter((id): id is string => Boolean(islandGame(id))) : []
}

/** True once per person and visit, so the greeting does not repeat on every return to this page. */
function firstMeeting(memberId: string, now: number): boolean {
  const mark = `${memberId}|${new Date(now).toDateString()}`
  try {
    if (sessionStorage.getItem(GREETED_KEY) === mark) return false
    sessionStorage.setItem(GREETED_KEY, mark)
    return true
  } catch { return false }
}

function CheckPanel({ view, rested, again, onRest }: { view: VitalityView | null; rested: boolean; again: boolean; onRest: () => void }) {
  if (view) {
    const Icon = LEVEL_ICON[view.level]
    return (
      <section className="tdv is-done" data-level={view.level} aria-label="今日活力" data-testid="vitality-card">
        <header><span className="tdv-mark"><Icon size={30} aria-hidden="true" /></span><div><h2>{view.headline}</h2><p>{view.detail}</p></div></header>
        {view.parts.length ? (
          <ul>
            {view.parts.map((part) => (
              <li key={part.id} data-tone={part.tone}>
                <span className="tdv-name">{part.title}</span>
                <span className="tdv-bar" aria-hidden="true"><i style={{ width: `${Math.round(part.share * 100)}%` }} />{part.before === null ? null : <b style={{ left: `${Math.round(part.before * 100)}%` }} />}</span>
                <strong>{part.value}</strong>
                <small>{part.line}</small>
              </li>
            ))}
          </ul>
        ) : null}
        <a className="tdv-again" href={`${TODAY_CHECK_PATH}?go=1`}><RotateCcw size={15} aria-hidden="true" />{rested ? '好一点了，测一测' : '再测一次'}</a>
      </section>
    )
  }
  return (
    <section className="tdv" aria-label="两分钟活力快筛" data-testid="vitality-card">
      <header><span className="tdv-mark"><HeartPulse size={30} aria-hidden="true" /></span><div><h2>先用两分钟，看看今天的状态</h2><p>{again ? '刚才没有测到。换个亮一点、能看见全身的位置再试一次。' : '三个小动作，测完就发今天的牌。'}</p></div></header>
      <ol className="tdv-steps">{CHECK_STAGES.map((stage) => <li key={stage}><StageIcon stage={stage} /><span>{STEP_TEXT[stage]}</span></li>)}</ol>
      <div className="tdv-actions">
        <a className="tdv-start" href={`${TODAY_CHECK_PATH}?go=1`} data-testid="vitality-start" data-air-target="vitality-start">没有不舒服，开始</a>
        <button type="button" onClick={onRest} data-testid="vitality-rest" data-air-target="vitality-rest">今天不太舒服</button>
      </div>
    </section>
  )
}

function PlaceStrip({ growth, faces }: { growth: PlaceGrowth; faces: React.ReactNode }) {
  return (
    <a className="tdi-place" href={GAMES_PATH} data-testid={`growth-${growth.place}`} data-level={growth.level}>
      <img src={`/web-v1/game/growth/${growth.place}-${growth.level}.webp`} alt="" decoding="async" />
      <span className="tdi-text">
        <strong>{growthName(growth.place)}<em>{growthState(growth)}</em></strong>
        <span className="tdi-bar" aria-hidden="true"><i style={{ width: `${Math.round(growth.share * 100)}%` }} /></span>
        <small>{growthHint(growth)}<span className="tdi-faces">{faces}</span></small>
      </span>
    </a>
  )
}

/** /today — walk in with a face: how am I today, three cards, and what the island grew from the whole family's work. */
export function TodayPage() {
  const { members, active } = useFamily()
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const [now, setNow] = useState(() => Date.now())
  const voice = useCoachVoice()
  const { tell, note } = voice
  const [request, setRequest] = useState<MemberDialogRequest | null>(null)
  const [games, setGames] = useState<string[] | null>(null)
  useEffect(() => { let on = true; void gamePackages().catch(() => []).then((ids) => { if (on) setGames(ids) }); return () => { on = false } }, [])

  // `now` moves on when a record is written on this page, and the records are read again.
  const activities = useMemo(() => familyActivities(members, now), [members, now])
  const growth = useMemo(() => islandGrowth(activities, now), [activities, now])
  const today = useMemo(() => checkOfToday(now), [now])
  const view = useMemo(() => (today ? assessVitality(today.measures, vitalityRecords.list().filter((record) => record.startedAt < today.startedAt), today.rested) : null), [today])
  const picks = useMemo<EnginePicks | null>(() => {
    const profile = coachProfileFor(active.role, today?.measures ?? null)
    const response = runCoachDecision(profile, 'profile_only', resolveCoachDecisionRuntime(), null, now).response
    return response?.display ? { chapters: response.display.result.chapters, games: gameLineUp(profile, response) } : null
  }, [active.role, now, today])
  const cards = useMemo(() => dealCards({ member: active, members, activities, level: today?.level ?? null, measures: today && !today.rested ? today.measures : null, picks, games, now }), [active, activities, games, members, now, picks, today])

  const dealt = params.get('deal') === '1' && Boolean(today)
  const [open, setOpen] = useState<ReadonlySet<TodayCardId>>(() => new Set(today && !dealt ? ALL_CARDS : []))
  const timers = useRef<number[]>([])
  const turnOver = useCallback((first = 0) => {
    timers.current.forEach((timer) => window.clearTimeout(timer))
    timers.current = ALL_CARDS.map((id, index) => window.setTimeout(() => { note('card'); setOpen((before) => new Set([...before, id])) }, first + index * 340))
  }, [note])
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), [])

  const level: VitalityLevel | null = today?.level ?? null
  useEffect(() => {
    if (dealt && level) {
      window.history.replaceState(null, '', TODAY_PATH)
      turnOver(900)
      tell([LEVEL_LINES[level], 'cards_ready'])
      return
    }
    // The page is seen first, then it speaks.
    const hello = window.setTimeout(() => { if (firstMeeting(active.id, now)) tell(welcomeLines(active.role, now, level !== null)) }, 300)
    return () => window.clearTimeout(hello)
    // Once per visit of this page; a new person remounts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const rest = () => {
    const at = Date.now()
    vitalityRecords.save({ version: 1, id: createVitalityId(at), startedAt: at, endedAt: at, measures: { reach: null, squat: null, balance: null }, level: 'gentle', rested: true })
    setNow(at + 1)
    tell('today_rest', true)
    turnOver(500)
  }

  const lit = growth.lanterns.days.length
  const lanternText = growth.lanterns.festival ? '七盏灯都亮了，今晚岛上办灯会' : lit === 0 ? '全家每天有人动一动，就亮一盏灯' : growth.lanterns.litToday ? `今天的灯亮了，再亮 ${LANTERNS - lit} 盏，岛上办灯会` : `动一动，点亮第 ${lit + 1} 盏灯`
  const facesOf = (place: PlaceGrowth) => place.helpers.slice(0, 3).map((helper) => { const member = members.find((item) => item.id === helper.memberId); return member ? <FamilyAvatar key={member.id} role={member.role} /> : null })
  return (
    <WebShell active="home" pageClassName="td" testId="today-page">
      <div className="td-top">
        <section className="td-hello" aria-label="今日">
          <div className="td-face"><FamilyAvatar role={active.role} /></div>
          <div className="td-hello-text">
            <h1>{DAY_TEXT[dayPart(now)]}{active.role === 'self' && active.name === '我' ? '' : `，${active.name}`}</h1>
            <p>{lanternText}</p>
            <button type="button" className="td-voice" onClick={voice.toggle} aria-pressed={!voice.enabled} aria-label={voice.enabled ? '静音' : '开启语音'} title={voice.enabled ? '静音' : '开启语音'}>{voice.enabled ? <Volume2 size={19} aria-hidden="true" /> : <VolumeX size={19} aria-hidden="true" />}</button>
          </div>
          <LanternRow round={growth.lanterns} members={members} fresh={dealt && growth.lanterns.litToday} />
        </section>
        <CheckPanel view={view} rested={Boolean(today?.rested)} again={params.get('again') === '1'} onRest={rest} />
      </div>
      <div className="td-table">
        <TodayCards cards={cards} open={open} member={active} onTurn={() => turnOver()} onInvite={() => setRequest({ mode: 'add' })} />
        <aside className="tdi" aria-label="岛上正在长">
          <h2>岛跟着全家长</h2>
          <PlaceStrip growth={growth.orchard} faces={facesOf(growth.orchard)} />
          <PlaceStrip growth={growth.lighthouse} faces={facesOf(growth.lighthouse)} />
        </aside>
      </div>
      <MemberDialog request={request} onClose={() => setRequest(null)} />
    </WebShell>
  )
}
