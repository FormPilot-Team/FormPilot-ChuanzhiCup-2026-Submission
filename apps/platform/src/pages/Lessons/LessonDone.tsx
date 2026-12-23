import { ArrowLeft, ArrowRight, Palmtree, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Lesson } from '@formpilot/motion-core/lesson-runner'
import { GAMES_PATH, ME_PATH, TODAY_PATH } from '../../app/routes'
import { CoachPortrait } from '../../components/coach/CoachPortrait'
import { FamilyAvatar } from '../../components/family/FamilyAvatar'
import { Lantern } from '../../components/family/LanternRow'
import { ImmersiveShell, ImmersiveTopBar } from '../../components/immersive/ImmersiveShell'
import { atEase, type CoachPose } from '../../features/coach/pose'
import { LANTERNS } from '../../features/family/activity'
import { useFamily } from '../../features/family/useFamily'
import { growthHint, growthName, growthState } from '../../features/island/growth'
import { rangeLine, rangeRows } from '../../features/lessons/lessonView'
import { lessonHeadline } from '../../features/lessons/session'
import { formatEntryDate } from '../../features/web/webHistory'
import type { CoachVoice } from '../../features/voice/useCoachVoice'
import type { FinishedLesson } from './LessonPage'

/** Looks at the person, leans the head a little to one side, and every few seconds smiles with closed eyes. */
function pleased(now: number): CoachPose {
  return { ...atEase(now), tilt: 4.5 * Math.sin(now / 1900), calm: now % 6400 < 1900 ? 1 : 0 }
}

/** After the lesson: how far the neck went today, and what the island grew from it. `stored` = opened again from the records. */
export function LessonDone({ lesson, finished, voice, stored = false, onAgain }: { lesson: Lesson; finished: FinishedLesson; voice: CoachVoice; stored?: boolean; onAgain: () => void }) {
  const { active } = useFamily()
  const { record, before, after, earlier } = finished
  const rows = rangeRows(record, earlier)
  const { orchard, lanterns } = after
  const grew = orchard.level > before.orchard.level
  const litNow = lanterns.litToday && !before.lanterns.litToday
  const [bloomed, setBloomed] = useState(!grew)
  const spoken = useRef(false)
  useEffect(() => {
    if (spoken.current || stored) return
    spoken.current = true
    voice.tell([lesson.voice.done, ...(grew ? ['isl_blossom'] : []), ...(lanterns.festival ? ['isl_festival'] : litNow ? ['isl_lantern'] : [])], true)
    if (grew) window.setTimeout(() => { setBloomed(true); voice.note('grow') }, 1500)
    if (litNow) window.setTimeout(() => voice.note('lantern'), 2600)
  }, [grew, lanterns.festival, lesson, litNow, stored, voice])
  const minutes = Math.floor(record.activeMs / 60_000), seconds = Math.round((record.activeMs % 60_000) / 1000)
  return (
    <ImmersiveShell
      className="vtc les-done"
      testId="lesson-done"
      topBar={<ImmersiveTopBar exit={<a href={stored ? ME_PATH : TODAY_PATH} className="imm-ghost shrink-0"><ArrowLeft size={15} aria-hidden="true" /><span className="max-sm:sr-only">{stored ? '我的' : '今日'}</span></a>} title={lesson.title} subtitle={`${stored ? `${formatEntryDate(record.startedAt)} · ` : ''}用了 ${minutes ? `${minutes} 分 ` : ''}${seconds} 秒`} status={<span className="vtc-who"><FamilyAvatar role={active.role} />{active.name}</span>} />}
    >
      <div className="les-done-grid">
        <section className="les-done-coach" aria-hidden="true">
          <i className="les-done-halo" />
          <CoachPortrait pose={pleased} first={['tiltLeft', 'tiltRight']} label="" />
        </section>
        <section className="les-done-text">
          <h1>{record.outcome === 'completed' ? '肩膀松开了' : lessonHeadline(record)}</h1>
          <p>{rangeLine(rows)}</p>
          {rows.length ? (
            <ul className="les-ranges" data-testid="lesson-ranges">
              {rows.map((row) => (
                <li key={row.id}>
                  <span>{row.title}</span>
                  <span className="les-range" aria-hidden="true"><i style={{ width: `${row.share * 100}%` }} />{row.beforeShare === null ? null : <b style={{ left: `${row.beforeShare * 100}%` }} />}</span>
                  <strong>{row.degrees}°</strong>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="les-grow" data-grew={grew} data-testid="lesson-growth" data-level={orchard.level}>
            <span className="les-grow-picture">
              <img src={`/web-v1/game/growth/orchard-${before.orchard.level}.webp`} alt="" />
              {grew ? <img src={`/web-v1/game/growth/orchard-${orchard.level}.webp`} alt="" className="is-new" data-on={bloomed} /> : null}
            </span>
            <span className="les-grow-text">
              <small>岛上的{growthName('orchard')}</small>
              <strong>{grew ? growthState(orchard) : growthHint(orchard)}</strong>
              <em>{grew ? growthHint(orchard) : growthState(orchard)}</em>
            </span>
            <span className="les-grow-lantern"><Lantern lit={lanterns.litToday} fresh={litNow} /><small>{lanterns.festival ? '七盏全亮，今晚灯会' : `第 ${lanterns.days.length} 盏，共 ${LANTERNS} 盏`}</small></span>
          </div>
          <div className="les-done-actions">
            {grew || lanterns.festival ? <a href={GAMES_PATH} className="les-primary" data-testid="lesson-island"><Palmtree size={22} aria-hidden="true" />{lanterns.festival ? '去岛上看灯会' : '去岛上看花'}</a> : null}
            <a href={TODAY_PATH} className={grew || lanterns.festival ? undefined : 'les-primary'} data-testid="lesson-home">回到今日<ArrowRight size={22} aria-hidden="true" /></a>
            <button type="button" onClick={onAgain} data-testid="lesson-again"><RotateCcw size={18} aria-hidden="true" />再做一遍</button>
          </div>
        </section>
      </div>
    </ImmersiveShell>
  )
}
