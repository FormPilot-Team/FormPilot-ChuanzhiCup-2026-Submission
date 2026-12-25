import { ArrowLeft, Check, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { TODAY_PATH } from '../../app/routes'
import { CoachClip } from '../../components/coach/CoachClip'
import { FamilyAvatar } from '../../components/family/FamilyAvatar'
import { CoachToast, ImmersiveCameraPanel } from '../../components/immersive/ImmersiveCameraPanel'
import { ImmersiveShell, ImmersiveTopBar } from '../../components/immersive/ImmersiveShell'
import { useMediaArrangement } from '../../components/immersive/useMediaArrangement'
import { ProgressRing } from '../../components/training/ProgressRing'
import { COACH_MOVES } from '../../features/coach/moves'
import { useFamily } from '../../features/family/useFamily'
import { assessVitality } from '../../features/vitality/assess'
import { CHECK_VOICE, CHECK_WELCOME, STAGE_TITLES, checkShow, checkWords, paintCheck } from '../../features/vitality/coaching'
import { checkFixtureFrame } from '../../features/vitality/fixture'
import { CHECK_STAGES, VitalityCheck, type CheckEvent, type CheckSnapshot, type CheckStage } from '../../features/vitality/protocol'
import { createVitalityId, vitalityRecords, type VitalityMeasures } from '../../features/vitality/store'
import { say, spokenSeconds } from '../../features/voice/companion/pack'
import { useCoachVoice } from '../../features/voice/useCoachVoice'
import { cn } from '../../lib/cn'
import { useWorkshopCamera, type WorkshopFrame } from '../Workshop/useWorkshopCamera'
import { StageIcon } from './StageIcon'
import '../../styles/today.css'

const SYNTHETIC_BACKDROP = { portraitSrc: COACH_MOVES.lateral_raise.key, landscapeSrc: COACH_MOVES.lateral_raise.key, alt: '合成测试画面', fit: 'contain' as const }
const SHOW_EVERY_MS = 90
/** At most this long the first movement waits for the opening words. */
const OPENING_MS = 10_000

function resultOf(stage: CheckStage, measures: VitalityMeasures): string | null {
  if (stage === 'reach') return measures.reach ? `${Math.round((measures.reach.left + measures.reach.right) / 2)}°` : null
  if (stage === 'squat') return measures.squat ? `${measures.squat.reps} 次` : null
  if (!measures.balance) return null
  const { left, right, stance } = measures.balance
  if (stance === 'two-feet') return `双脚 ${left ?? 0} 秒`
  return [left === null ? null : `左 ${left}`, right === null ? null : `右 ${right}`].filter(Boolean).join(' · ') + ' 秒'
}

/** /today/check — 举手, 下蹲, 站稳: two minutes, no buttons, then today's three cards. */
export function VitalityCheckPage() {
  const { active } = useFamily()
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const synthetic = import.meta.env.DEV && params.get('fixture') === 'synthetic'
  const speed = synthetic ? Math.max(1, Math.min(6, Number(params.get('speed')) || 1)) : 1
  const arrangement = useMediaArrangement()
  const voice = useCoachVoice()
  const voiceRef = useRef(voice)
  voiceRef.current = voice
  const [check] = useState(() => new VitalityCheck())
  const [state, setState] = useState<CheckSnapshot>(() => check.snapshot())
  const live = useRef(state)
  const startedAt = useRef(0)
  const shownAt = useRef(0)
  const overlay = useRef<ReturnType<typeof useWorkshopCamera>['overlayRef']['current']>(null)
  const leave = useRef(0)
  const opening = useRef<number | null>(null)

  const react = useCallback((event: CheckEvent, next: CheckSnapshot) => {
    const { tell, note } = voiceRef.current
    if (event === 'rep') note('rep', next.count - 1)
    else if (event === 'stage-done') note('stage')
    else if (event === 'done') note('done')
    const said = CHECK_VOICE[event]
    if (said) tell(said.lines, said.interrupt)
  }, [])

  const finish = useCallback(() => {
    const measures = check.result()
    const view = assessVitality(measures, vitalityRecords.list())
    const now = Date.now()
    if (view.parts.length) vitalityRecords.save({ version: 1, id: createVitalityId(now), startedAt: startedAt.current || now, endedAt: now, measures, level: view.level })
    const wait = speed > 1 ? 500 : voiceRef.current.enabled ? spokenSeconds(say('chk_done')) * 1000 + 400 : 1500
    leave.current = window.setTimeout(() => window.location.assign(`${TODAY_PATH}?${view.parts.length ? 'deal=1' : 'again=1'}`), wait)
  }, [check, speed])

  const onFrame = useCallback((frame: WorkshopFrame) => {
    if (check.done) return
    startedAt.current ||= Date.now()
    const opened = opening.current === null ? 0 : performance.now() - opening.current
    const listening = speed === 1 && voiceRef.current.enabled && opened < OPENING_MS && (opened < 500 || voiceRef.current.speaking)
    const events = check.push(frame.raw, frame.aspect, frame.timestamp * speed, listening)
    const next = check.snapshot()
    live.current = next
    overlay.current?.drawGuide?.(paintCheck(next, frame.raw), { mirrored: !synthetic, sourceWidth: frame.aspect, sourceHeight: 1, fit: 'contain' })
    for (const event of events) react(event, next)
    if (events.length || frame.timestamp - shownAt.current > SHOW_EVERY_MS) { shownAt.current = frame.timestamp; setState(next) }
    if (events.includes('done')) finish()
  }, [check, finish, react, speed, synthetic])

  const camera = useWorkshopCamera({ synthetic, onFrame, syntheticFrame: synthetic ? (now) => checkFixtureFrame(live.current, now * speed) : undefined, showOverlay: () => !check.done })
  useEffect(() => { overlay.current = camera.overlayRef.current })
  useEffect(() => () => window.clearTimeout(leave.current), [])

  // Opened from 今日 with one tap: the camera starts by itself.
  const { start } = camera
  useEffect(() => { if (synthetic || params.get('go') === '1') void start() }, [params, start, synthetic])
  const running = camera.capturing
  useEffect(() => { if (running) { opening.current = performance.now(); voiceRef.current.tell(CHECK_WELCOME) } }, [running])

  const words = checkWords(state)
  const measures = check.result()
  const stageIndex = CHECK_STAGES.indexOf(state.stage)
  const counting = state.phase === 'run'
  const done = state.phase === 'done'
  return (
    <ImmersiveShell
      className="fp-far vtc"
      testId="vitality-check"
      topBar={(
        <ImmersiveTopBar
          exit={<a href={TODAY_PATH} className="imm-ghost shrink-0"><ArrowLeft size={15} aria-hidden="true" /><span className="max-sm:sr-only">今日</span></a>}
          title="两分钟活力快筛"
          subtitle="举手、下蹲、站稳，只和自己比"
          status={<span className="vtc-who"><FamilyAvatar role={active.role} />{active.name}</span>}
          actions={<button type="button" className="imm-ghost" onClick={voice.toggle} aria-pressed={!voice.enabled} aria-label={voice.enabled ? '静音' : '开启语音'}>{voice.enabled ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}</button>}
        />
      )}
    >
      <div className="contents" data-stage={state.stage} data-phase={state.phase} data-testid="vitality-state">
        <div className="imm-warmup" data-arrangement={arrangement}>
          <div className="imm-warmup-camera min-w-0" data-layout-region="camera">
            <ImmersiveCameraPanel
              className="h-full"
              videoRef={camera.videoRef} demoImageRef={camera.demoImageRef} overlayRef={camera.overlayRef}
              mode={camera.mode} failure={camera.failure} errors={[]} demoAsset={SYNTHETIC_BACKDROP}
              outOfFrameMessage="让我看到你的全身" framingReady={state.visible}
              guidance={<CoachToast message={words.word} detail={words.line} tone={words.tone} testId="vitality-word" />}
              onStart={() => void camera.start()}
            />
          </div>
          <div className="imm-warmup-side min-w-0" data-layout-region="side">
            <section className="imm-panel vtc-coach" aria-label="示范">
              <CoachClip {...checkShow(state)} label={`${STAGE_TITLES[state.stage]}的示范`} testId="vitality-coach" />
              <p className="vtc-coach-line">{state.phase === 'place' ? '你好，站好就开始' : done ? '做得好' : `跟我做：${STAGE_TITLES[state.stage]}`}</p>
            </section>
            <section className="imm-panel imm-count" aria-label="进度" data-testid="vitality-count">
              <ProgressRing value={state.stage === 'squat' ? state.progress * state.target : state.count} target={state.target} unit={state.stage === 'reach' ? '次' : '秒'} complete={done}>
                {done ? <Check size={64} strokeWidth={3} aria-hidden="true" className="text-[#91e6d2]" /> : <><strong className="imm-ring-number">{state.count}</strong><span className="imm-ring-target">{state.stage === 'squat' ? '次' : `/ ${state.target} ${state.unit}`}</span></>}
              </ProgressRing>
              <div className="min-w-0 flex-1">
                <p className="imm-count-name">{done ? '三个动作' : state.phase === 'place' ? '先站好位置' : state.stage === 'balance' && !state.twoFeet && counting ? `第 ${state.side} 只脚` : `第 ${stageIndex + 1} 个动作`}</p>
                <p className={cn('imm-count-word', done && 'is-done')}>{done ? '都测完了' : STAGE_TITLES[state.stage]}</p>
              </div>
            </section>
          </div>
        </div>
        <ol className="vtc-steps" aria-label="三个动作">
          {CHECK_STAGES.map((stage, index) => {
            const passed = done || index < stageIndex
            const value = passed ? resultOf(stage, measures) : null
            return (
              <li key={stage} data-state={passed ? 'done' : index === stageIndex && state.phase !== 'place' ? 'now' : 'next'}>
                <span className="vtc-step-icon">{passed ? <Check size={24} strokeWidth={3} aria-hidden="true" /> : <StageIcon stage={stage} />}</span>
                <span className="vtc-step-text"><strong>{STAGE_TITLES[stage]}</strong><small>{value ?? { reach: '三次', squat: '二十秒', balance: '每边十秒' }[stage]}</small></span>
              </li>
            )
          })}
        </ol>
      </div>
    </ImmersiveShell>
  )
}
