import { ArrowLeft, Check, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { HeadShoulderEngine, type HeadShoulderFrame } from '@formpilot/motion-core'
import { LessonRunner, lessonVoice, type Lesson, type LessonState } from '@formpilot/motion-core/lesson-runner'
import { ME_PATH, TODAY_PATH } from '../../app/routes'
import { FamilyAvatar } from '../../components/family/FamilyAvatar'
import { CoachToast, ImmersiveCameraPanel } from '../../components/immersive/ImmersiveCameraPanel'
import { ImmersiveShell, ImmersiveTopBar } from '../../components/immersive/ImmersiveShell'
import { useMediaArrangement } from '../../components/immersive/useMediaArrangement'
import { ParticleCoach } from '../../components/particleCoach/ParticleCoach'
import { ProgressRing } from '../../components/training/ProgressRing'
import { familyActivities } from '../../features/family/activity'
import { useFamily } from '../../features/family/useFamily'
import { islandGrowth, type IslandGrowth } from '../../features/island/growth'
import { LessonFixture } from '../../features/lessons/fixture'
import { Halo, LESSONS, lessonDemo, lessonRecord, lessonWords } from '../../features/lessons/lessonView'
import { lessonSessions, type LessonSessionRecord } from '../../features/lessons/session'
import { useCoachVoice, type CoachVoice } from '../../features/voice/useCoachVoice'
import { useWorkshopCamera, type WorkshopFrame } from '../Workshop/useWorkshopCamera'
import { LessonDone } from './LessonDone'
import { LessonIcon } from './LessonIcon'
import '../../styles/today.css'
import '../../styles/lesson.css'

const SYNTHETIC_BACKDROP = { portraitSrc: '/web-v1/lessons/neck-shoulder.webp', landscapeSrc: '/web-v1/lessons/neck-shoulder.webp', alt: '合成测试画面', fit: 'contain' as const }
const SHOW_EVERY_MS = 60
/** The opening words are heard to the end before the first breath; without sound the lesson does not wait. */
const OPENING_MS = 10_000

export interface FinishedLesson { record: LessonSessionRecord; before: IslandGrowth; after: IslandGrowth; earlier: LessonSessionRecord[] }

function LessonPlayer({ lesson, voice, autoStart, onFinish }: { lesson: Lesson; voice: CoachVoice; autoStart: boolean; onFinish: (finished: FinishedLesson) => void }) {
  const { members, active } = useFamily()
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const synthetic = import.meta.env.DEV && params.get('fixture') === 'synthetic'
  const speed = synthetic ? Math.max(1, Math.min(5, Number(params.get('speed')) || 1)) : 1
  const arrangement = useMediaArrangement()
  const voiceRef = useRef(voice)
  voiceRef.current = voice
  const [{ engine, runner, halo }] = useState(() => ({ engine: new HeadShoulderEngine(), runner: new LessonRunner(lesson), halo: new Halo() }))
  const [state, setState] = useState<LessonState>(() => runner.state)
  const live = useRef(state)
  const startedAt = useRef(0)
  const shownAt = useRef(0)
  const opening = useRef<number | null>(null)
  const told = useRef(false)
  const closed = useRef(false)
  const fixture = useRef<LessonFixture | null>(null)
  const overlay = useRef<ReturnType<typeof useWorkshopCamera>['overlayRef']['current']>(null)

  const finish = useCallback((last: LessonState) => {
    if (closed.current) return
    closed.current = true
    const now = Date.now()
    const earlier = lessonSessions.list().filter((record) => record.lessonId === lesson.id)
    const before = islandGrowth(familyActivities(members, now), now)
    const record = lessonRecord(lesson, last, startedAt.current || now, now)
    lessonSessions.save(record)
    onFinish({ record, before, after: islandGrowth(familyActivities(members, now + 1), now + 1), earlier })
  }, [lesson, members, onFinish])

  const onFrame = useCallback((frame: WorkshopFrame) => {
    if (closed.current) return
    const now = performance.now()
    let seen: HeadShoulderFrame = engine.push(frame.detected && { landmarks: frame.detected.landmarks, worldLandmarks: frame.detected.worldLandmarks }, { timestamp: frame.timestamp * speed, width: frame.aspect * 720, height: 720 })
    const { enabled, speaking, tell, note } = voiceRef.current
    if (seen.hint?.code === 'HOLD_STILL' && !told.current) { told.current = true; tell(lesson.voice.calibrating) }
    // Found and measured, but the opening words are still being spoken: stay in place.
    const opened = opening.current === null ? 0 : now - opening.current
    const listening = enabled && speed === 1 && opened < OPENING_MS && (opened < 500 || speaking)
    if (seen.ready && runner.state.phase === 'place' && listening) seen = { ...seen, status: 'calibrating', ready: false, hint: { code: 'HOLD_STILL', text: '' }, head: null, neck: null, trunk: null, shrug: null, pointer: null }
    const next = runner.push(seen)
    live.current = next
    overlay.current?.drawGuide?.(halo.paint(next, frame.raw, now), { mirrored: !synthetic, sourceWidth: frame.aspect, sourceHeight: 1, fit: 'contain' })
    if (next.events.includes('ready')) startedAt.current = Date.now()
    if (next.events.includes('count')) note('rep', next.count - 1)
    if (next.events.includes('step-done')) note(next.phase === 'done' ? 'done' : 'stage')
    if (next.events.length) {
      const said = next.phase === 'done' ? null : lessonVoice(lesson, next)
      if (said) tell(said.lines, said.interrupt)
    }
    if (next.events.length || now - shownAt.current > SHOW_EVERY_MS) { shownAt.current = now; setState(next) }
    if (next.events.includes('done')) window.setTimeout(() => finish(next), speed > 1 ? 200 : 900)
  }, [engine, finish, halo, lesson, runner, speed, synthetic])

  const camera = useWorkshopCamera({
    synthetic, onFrame, showOverlay: () => false,
    syntheticFrame: synthetic ? (now) => fixture.current?.frame(live.current, now) ?? null : undefined,
  })
  useEffect(() => { overlay.current = camera.overlayRef.current })
  useEffect(() => {
    if (!import.meta.env.DEV || !synthetic) return
    void import('@formpilot/motion-core/test/synthetic.js').then((module) => { fixture.current = new LessonFixture(module.render, speed) })
  }, [speed, synthetic])

  const { start } = camera
  useEffect(() => { if (synthetic || autoStart) void start() }, [autoStart, start, synthetic])
  const running = camera.capturing
  useEffect(() => {
    if (!running) return
    opening.current = performance.now()
    voiceRef.current.tell(lesson.voice.open)
  }, [lesson, running])
  // Left in the middle: what was done is still written down.
  useEffect(() => () => {
    if (closed.current || !startedAt.current || !live.current.results.some((row, index) => lesson.steps[index].kind === 'moves' && row.done > 0)) return
    closed.current = true
    lessonSessions.save(lessonRecord(lesson, live.current, startedAt.current, Date.now()))
  }, [lesson])

  const words = lessonWords(state)
  const { step, breath } = state
  const done = state.phase === 'done'
  const placing = state.phase === 'place'
  const holding = state.movePhase === 'holding' && step.kind === 'moves'
  const seconds = breath ? Math.ceil(breath.leftMs / 1000) : holding ? Math.max(1, Math.ceil(((1 - state.hold) * step.holdMs) / 1000)) : null
  return (
    <ImmersiveShell
      className="fp-far vtc les"
      testId="lesson"
      topBar={(
        <ImmersiveTopBar
          exit={<a href={TODAY_PATH} className="imm-ghost shrink-0"><ArrowLeft size={15} aria-hidden="true" /><span className="max-sm:sr-only">今日</span></a>}
          title={lesson.title}
          subtitle={lesson.posture}
          status={<span className="vtc-who"><FamilyAvatar role={active.role} />{active.name}</span>}
          actions={<button type="button" className="imm-ghost" onClick={voice.toggle} aria-pressed={!voice.enabled} aria-label={voice.enabled ? '静音' : '开启语音'}>{voice.enabled ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}</button>}
        />
      )}
    >
      <div className="contents" data-testid="lesson-state" data-phase={state.phase} data-step={step.id} data-move={state.move ?? ''} data-count={state.count}>
        <div className="imm-warmup" data-arrangement={arrangement}>
          <div className="imm-warmup-camera min-w-0" data-layout-region="camera">
            <ImmersiveCameraPanel
              className="h-full"
              videoRef={camera.videoRef} demoImageRef={camera.demoImageRef} overlayRef={camera.overlayRef}
              mode={camera.mode} failure={camera.failure} errors={[]} demoAsset={SYNTHETIC_BACKDROP}
              outOfFrameMessage="让我看到你的头和肩" framingReady={!placing && !state.waiting}
              guidance={<CoachToast message={words.word} detail={words.line} tone={words.tone} testId="lesson-word" />}
              onStart={() => void camera.start()}
            />
          </div>
          <div className="imm-warmup-side min-w-0" data-layout-region="side">
            <section className="imm-panel vtc-coach" aria-label="示范">
              <ParticleCoach kind="bust" tone={step.kind === 'breath' ? 'mint' : 'blue'} pose={(now) => lessonDemo(live.current, now)} glow={() => (live.current.breath ? live.current.breath.size * 0.7 : live.current.movePhase === 'holding' ? 0.6 : 0)} label={`${step.title}示范`} />
              <p className="vtc-coach-line">{placing ? '坐好就开始' : done ? '做得好' : step.kind === 'breath' ? '跟我一起呼吸' : '像照镜子一样，跟我做'}</p>
            </section>
            <section className="imm-panel imm-count" aria-label="进度" data-testid="lesson-count">
              <ProgressRing value={breath ? breath.size : holding ? state.hold : state.count} target={breath || holding ? 1 : state.target} unit={breath || holding ? '秒' : '次'} complete={done}>
                {done ? <Check size={64} strokeWidth={3} aria-hidden="true" className="text-[#91e6d2]" />
                  : <><strong className="imm-ring-number">{seconds ?? state.count}</strong><span className="imm-ring-target">{seconds === null ? `/ ${state.target} 次` : '秒'}</span></>}
              </ProgressRing>
              <div className="min-w-0 flex-1">
                <p className="imm-count-name">{done ? '整节课' : `第 ${state.stepIndex + 1} 个，共 ${state.stepCount} 个`}</p>
                <p className="imm-count-word">{done ? '做完了' : step.short}</p>
              </div>
            </section>
          </div>
        </div>
        <div className="les-rail">
          <ol className="vtc-steps les-steps" aria-label="这节课">
            {lesson.steps.map((item, index) => {
              const passed = done || index < state.stepIndex
              return (
                <li key={item.id} data-state={passed ? 'done' : index === state.stepIndex && !placing ? 'now' : 'next'}>
                  <span className="vtc-step-icon">{passed ? <Check size={22} strokeWidth={3} aria-hidden="true" /> : <LessonIcon step={item.id} />}</span>
                  <span className="vtc-step-text"><strong>{item.short}</strong></span>
                </li>
              )
            })}
          </ol>
          <div className="les-share" role="progressbar" aria-label="整节课进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(state.share * 100)}><i style={{ width: `${state.share * 100}%` }} /></div>
        </div>
      </div>
    </ImmersiveShell>
  )
}

/** /lessons/<id> — a short lesson for head and shoulders, close to the camera, sitting or standing. */
export function LessonRoute({ lessonId }: { lessonId: string }) {
  const lesson = LESSONS[lessonId]
  const [reportId] = useState(() => new URLSearchParams(window.location.search).get('report'))
  useEffect(() => { if (!lesson) window.location.replace(TODAY_PATH) }, [lesson])
  return lesson ? reportId ? <StoredLesson lesson={lesson} sessionId={reportId} /> : <LessonPage lesson={lesson} /> : null
}

/** A lesson from the records: the same page as right after it, with the island as it is now. */
function StoredLesson({ lesson, sessionId }: { lesson: Lesson; sessionId: string }) {
  const { members } = useFamily()
  const voice = useCoachVoice()
  const [finished] = useState<FinishedLesson | null>(() => {
    const records = lessonSessions.list(), now = Date.now()
    const record = records.find((row) => row.id === sessionId)
    const island = islandGrowth(familyActivities(members, now), now)
    return record ? { record, before: island, after: island, earlier: records.filter((row) => row.lessonId === record.lessonId && row.startedAt < record.startedAt) } : null
  })
  useEffect(() => { if (!finished) window.location.replace(ME_PATH) }, [finished])
  return finished ? <LessonDone lesson={lesson} finished={finished} voice={voice} stored onAgain={() => window.location.assign(`${window.location.pathname}?go=1`)} /> : null
}

function LessonPage({ lesson }: { lesson: Lesson }) {
  const voice = useCoachVoice()
  const [round, setRound] = useState(0)
  const [finished, setFinished] = useState<FinishedLesson | null>(null)
  const [go] = useState(() => new URLSearchParams(window.location.search).get('go') === '1')
  if (finished) return <LessonDone lesson={lesson} finished={finished} voice={voice} onAgain={() => { setFinished(null); setRound(round + 1) }} />
  return <LessonPlayer key={round} lesson={lesson} voice={voice} autoStart={go || round > 0} onFinish={setFinished} />
}
