import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BrowserCameraAdapter } from '../../adapters/camera/BrowserCameraAdapter'
import { BrowserSpeechAdapter, type VoicePlaybackState } from '../../adapters/speech/BrowserSpeechAdapter'
import type { PoseOverlayDrawOptions, PoseOverlayHandle } from '../../components/pose/PoseOverlay'
import type { DigitalMediaStatus } from '../../components/immersive/DigitalHumanMedia'
import { createGestureDemoPoseFrame } from '../../data/demoPose'
import { useCameraFailure } from '../../features/camera/useCameraFailure'
import { buildRecentReports } from '../../features/coachContext/recentReports'
import { buildRoutineCoachContext } from '../../features/coachContext/routineCoachContext'
import type { RecentReportSummary } from '../../features/coachContext/types'
import { CourseController, type CourseSnapshot } from '../../features/course/CourseController'
import { logDiagnostics } from '../../features/diagnostics/desktopBridge'
import { PerformanceTracker } from '../../features/diagnostics/PerformanceTracker'
import { collectVideoDiagnostics, videoDiagnosticsLog, type VideoDiagnosticsReport } from '../../features/diagnostics/videoDiagnostics'
import { useRoutinePresenter } from '../../features/demo/useRoutinePresenter'
import { GestureRuntimeController, type GestureAction } from '../../features/gesture/GestureRuntimeController'
import { detectPauseGesture } from '../../features/gesture/gestureDetection'
import { FramingAssistController, initialFramingAssistState } from '../../features/framing/FramingAssist'
import { buildTrainingHistoryItems } from '../../features/history/TrainingHistory'
import { buildRoutineHistoryItems } from '../../features/history/routineHistory'
import { extractPoseQuality } from '../../features/motion/sharedFeatures'
import { PoseDetector } from '../../features/pose/PoseDetector'
import { createPoseSmoother, type PoseSmoother } from '../../features/pose/poseSmoothing'
import { normalizePoseFrame } from '../../features/pose/PoseNormalizer'
import { shouldShowPoseOverlay } from '../../features/pose/poseOverlayVisibility'
import { FULL_BODY_BOUNDS, SQUAT_REQUIRED, type PoseFrame } from '../../features/pose/types'
import { createRoutineAnalysis, type RoutineAnalysis } from '../../features/routines/analyzers/registry'
import type { RoutineAnalysisLive } from '../../features/routines/analyzers/RoutineAnalysisEngine'
import { RoutineFeedbackPolicy, type RoutineFeedback } from '../../features/routines/followAlong/feedbackPolicy'
import { FOLLOW_ALONG_CONFIG, FollowAlongMatcher, type FollowAlongMatch, type FollowAlongRegion } from '../../features/routines/followAlong/matcher'
import { loadReferenceTrack, type ReferenceTrack } from '../../features/routines/followAlong/referenceTrack'
import { mirrorPoseFrame, referencePoseFrame } from '../../features/routines/followAlong/referencePoseFrame'
import { DemoPacer, type DemoPace } from '../../features/worldModel/demoPacer'
import { FutureSelf } from '../../features/worldModel/futureSelf'
import { WM2_FORECASTER_WEIGHTS } from '../../features/worldModel/forecasterWeights'
import { PaceLog } from '../../features/worldModel/paceLog'
import { isFutureSelfPreferred, resolveWorldModelFlags } from '../../features/worldModel/preferences'
import { buildRoutineReport } from '../../features/routines/report/routineReport'
import { createRoutineCourse, deriveRoutineVoiceEvents, routineClosingVoice, routineCourseProgress, type RoutineCourseStep } from '../../features/routines/routineCourse'
import { demonstrationEnd, inRoutineRelaxation, RoutinePlaybackClock } from '../../features/routines/playback'
import { chapterAt, playbackScopeChapters } from '../../features/routines/scope'
import { RoutineProgressRecorder } from '../../features/routines/session/RoutineProgressRecorder'
import { LocalStorageRoutineSessionRepository } from '../../features/routines/session/RoutineSessionRepository'
import { createRoutineSessionId, type RoutineSessionRecord } from '../../features/routines/session/types'
import type { RoutineProgram, RoutineScope } from '../../features/routines/types'
import { RoutineTechniqueEvaluator } from '../../features/scoring/routine/RoutineTechniqueEvaluator'
import type { RoutineTechniqueRecord } from '../../features/scoring/routine/techniqueRecord'
import { LocalStorageTrainingSessionRepository } from '../../features/training/LocalStorageTrainingSessionRepository'
import { resolveTrainingMode } from '../../features/training/trainingMode'
import { checkOfToday } from '../../features/vitality/store'
import { CompanionDirector } from '../../features/voice/companion/director'
import { say } from '../../features/voice/companion/pack'
import { VoiceGuidePolicy, type VoiceGuideCommand, type VoiceGuideEvent } from '../../features/voice/VoiceGuidePolicy'

export type RoutineCameraMode = 'idle' | 'requesting_permission' | 'model_loading' | 'live' | 'demo' | 'error'
export type RoutineSessionStatus = 'ready' | 'active' | 'paused' | 'completed'
export type ReferenceTrackStatus = 'loading' | 'ready' | 'unavailable'
export type StageStatus = 'loading' | 'ready' | 'error'

export interface RoutineCompletion {
  outcome: 'completed' | 'incomplete'
  recordId: string | null
  saved: boolean
}

/** 跟练需要全身入镜，包括双脚 */
const REQUIRED_LANDMARKS = [...SQUAT_REQUIRED, 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist'] as const
const FRAME_MARGIN = 0.02
const FRAMING_CONFIDENCE = 0.65
/** 丢失姿态超过此时长才暂停视频；深蹲、低架等短暂丢失可以容忍 */
const POSE_LOSS_PAUSE_MS = 2000
const EVALUATION_INTERVAL_MS = 100
const TECHNIQUE_VIEW_INTERVAL_MS = 500
const UI_INTERVAL_MS = 100
const PERSIST_INTERVAL_MS = 10_000
/** 状态轻的日子，示范的基础倍速 */
const GENTLE_DAY_RATE = 0.85

type GestureTestWindow = typeof window & { __gestureTestPose?: 'start' | 'pause' | 'none'; __forceNoPose?: boolean }

export function useRoutineRuntime(program: RoutineProgram, scope: RoutineScope) {
  const paramsRef = useRef(new URLSearchParams(window.location.search))
  const params = paramsRef.current
  const debug = params.get('debug') === '1'
  const trainingMode = resolveTrainingMode(params.get('fast') === '1')
  const fast = trainingMode === 'fast'
  // 仅开发环境：用标准视频自身的姿态充当用户（可延迟或镜像），不用摄像头
  const synthetic = import.meta.env.DEV && params.get('fixture') === 'synthetic'
  const manualGesture = synthetic && params.get('gesture') === 'manual'
  const fixtureLagSeconds = synthetic ? Number(params.get('lag') ?? 0) || 0 : 0
  const fixtureMirror = synthetic && params.get('mirror') === '1'
  const voiceFlowEnabled = !synthetic || (import.meta.env.DEV && params.get('voice') === '1')
  // 今天的活力快筛说“轻一点”：示范从一开始就放慢，“示范等你”在这个速度上继续跟着用户走
  const [gentleDay] = useState(() => !fast && !synthetic && checkOfToday(Date.now())?.level === 'gentle')
  const playbackRate = fast ? 8 : gentleDay ? GENTLE_DAY_RATE : 1
  // 世界模型 v1：示范等你（视频倍速跟随用户，默认开）与未来的我（约 1 秒后的身影，默认开，可在设置里关掉）。
  // 快速模式不启用；synthetic 测试的“用户”追不上放慢的视频，两项都只按 ?pace=1 / ?future=1 打开。
  const [worldModelFlags] = useState(() => resolveWorldModelFlags({
    search: window.location.search, fast, synthetic, futurePreferred: isFutureSelfPreferred(),
  }))
  const paceEnabled = worldModelFlags.pace
  const futureEnabled = worldModelFlags.future

  const chapters = useMemo(() => playbackScopeChapters(program, scope), [program, scope])
  const courseRef = useRef(null as unknown as CourseController<RoutineCourseStep>)
  courseRef.current ??= new CourseController(createRoutineCourse(program, scope, fast))
  const step = courseRef.current.getStep()
  const mediaEnd = demonstrationEnd(program)
  const [clock] = useState(() => new RoutinePlaybackClock(step.startSeconds, step.endSeconds, mediaEnd))
  const presenter = useRoutinePresenter(program)
  const { lastFormat, onMediaFailure: failFormat, reload: reloadPresenter } = presenter
  const getStagePosition = useCallback(() => clock.seconds, [clock])

  const stageRef = useRef<HTMLVideoElement>(null)
  const cameraVideoRef = useRef<HTMLVideoElement>(null)
  const demoImageRef = useRef<HTMLImageElement>(null)
  const overlayRef = useRef<PoseOverlayHandle>(null)
  const cameraRef = useRef(null as unknown as BrowserCameraAdapter)
  cameraRef.current ??= new BrowserCameraAdapter()
  const detectorRef = useRef(null as unknown as PoseDetector)
  detectorRef.current ??= new PoseDetector()
  if (import.meta.env.DEV) Object.assign(window, { __poseDetector: detectorRef.current })
  const filterRef = useRef(null as unknown as PoseSmoother)
  filterRef.current ??= createPoseSmoother('exercise')
  const gestureFilterRef = useRef(null as unknown as PoseSmoother)
  gestureFilterRef.current ??= createPoseSmoother('gesture')
  const gestureControllerRef = useRef(null as unknown as GestureRuntimeController)
  gestureControllerRef.current ??= new GestureRuntimeController()
  const framingAssistRef = useRef(null as unknown as FramingAssistController)
  framingAssistRef.current ??= new FramingAssistController()
  const matcherRef = useRef<FollowAlongMatcher | undefined>(undefined)
  const trackRef = useRef<ReferenceTrack | undefined>(undefined)
  const techniqueRef = useRef<RoutineTechniqueEvaluator | undefined>(undefined)
  const analysisRef = useRef<RoutineAnalysis | undefined>(undefined)
  const recorderRef = useRef(null as unknown as RoutineProgressRecorder)
  recorderRef.current ??= new RoutineProgressRecorder(program, scope, chapters)
  const feedbackPolicyRef = useRef(null as unknown as RoutineFeedbackPolicy)
  feedbackPolicyRef.current ??= new RoutineFeedbackPolicy()
  const visitRef = useRef(-1)
  const companionRef = useRef(null as unknown as CompanionDirector)
  const companionPartRef = useRef('')
  const repositoryRef = useRef(null as unknown as LocalStorageRoutineSessionRepository)
  repositoryRef.current ??= new LocalStorageRoutineSessionRepository()
  if (visitRef.current < 0) {
    visitRef.current = repositoryRef.current.list().length
    companionRef.current = new CompanionDirector(step, visitRef.current, futureEnabled && visitRef.current < 2 ? 'future_hint' : undefined)
  }
  const recordRef = useRef<RoutineSessionRecord | undefined>(undefined)
  const speechRef = useRef(null as unknown as BrowserSpeechAdapter)
  speechRef.current ??= new BrowserSpeechAdapter()
  const voicePolicyRef = useRef(null as unknown as VoiceGuidePolicy)
  voicePolicyRef.current ??= new VoiceGuidePolicy()
  const voiceEnabledRef = useRef(true)
  const performanceRef = useRef(null as unknown as PerformanceTracker)
  performanceRef.current ??= new PerformanceTracker()
  const detectorCloseTimerRef = useRef<number | undefined>(undefined)
  const framingRef = useRef<{ valid: boolean; hint?: string }>({ valid: false })
  const gestureViewRef = useRef<{ action?: GestureAction; progress: number }>({ progress: 0 })
  const rafRef = useRef(0)
  const generationRef = useRef(0)
  const cameraStartingRef = useRef(false)
  const completedRef = useRef(false)
  const sessionStatusRef = useRef<RoutineSessionStatus>('ready')
  const mediaStatusRef = useRef<DigitalMediaStatus>('loading')
  const lastVideoTimeRef = useRef(-1)
  const mediaAdvancedRef = useRef(false)
  const lastComparisonRef = useRef<{ seconds: number; at: number } | undefined>(undefined)
  const relaxationAnnouncedRef = useRef(false)
  const lastEvaluationAtRef = useRef(0)
  const lastTechniqueViewAtRef = useRef(0)
  const lastUiAtRef = useRef(0)
  const lastPersistAtRef = useRef(0)
  const noPoseStartedAtRef = useRef<number | undefined>(undefined)
  const poseUnavailableRef = useRef(false)
  const autoPausedRef = useRef(false)
  const startGestureConfirmedRef = useRef(false)
  const chapterIdRef = useRef(chapters[0].id)
  const matchRef = useRef<FollowAlongMatch | undefined>(undefined)
  const pacerRef = useRef(null as unknown as DemoPacer)
  pacerRef.current ??= new DemoPacer()
  const paceLogRef = useRef(null as unknown as PaceLog)
  paceLogRef.current ??= new PaceLog()
  const futureSelfRef = useRef(null as unknown as FutureSelf)
  // 世界模型 v2：“自己”那一项用通用短时预测代替速度外推（docs/engine/WORLD_MODEL_V2.md，门槛 G2）
  futureSelfRef.current ??= new FutureSelf({ forecaster: WM2_FORECASTER_WEIGHTS })
  /** 当前实际倍速 = 基础倍速 × 示范等你的系数 */
  const effectiveRateRef = useRef(playbackRate)
  const lastPaceAtRef = useRef(0)
  const paceViewRef = useRef<DemoPace | undefined>(undefined)
  const futureRisksRef = useRef('')
  const processFrameRef = useRef<(frame: PoseFrame, options: PoseOverlayDrawOptions & { aspect: number }) => void>(() => undefined)
  const processNoPoseRef = useRef<(now: number) => void>(() => undefined)
  const tickRef = useRef<(now: number) => void>(() => undefined)

  const [cameraMode, setCameraMode] = useState<RoutineCameraMode>(synthetic ? 'demo' : 'idle')
  const [pace, setPace] = useState<DemoPace | undefined>(undefined)
  const [futureRisks, setFutureRisks] = useState<ReadonlyArray<FollowAlongRegion>>([])
  const { failure: cameraFailure, report: reportCameraFailure, clear: clearCameraFailure } = useCameraFailure()
  const [courseSnapshot, setCourseSnapshot] = useState<CourseSnapshot>(() => courseRef.current.getSnapshot())
  const [sessionStatus, setSessionStatus] = useState<RoutineSessionStatus>('ready')
  const [mediaStatus, setMediaStatus] = useState<DigitalMediaStatus>('loading')
  const [stageDiagnostics, setStageDiagnostics] = useState<VideoDiagnosticsReport>()
  const diagnosticsRun = useRef(0)
  const [stageTime, setStageTime] = useState(step.startSeconds)
  const [trackStatus, setTrackStatus] = useState<ReferenceTrackStatus>('loading')
  const [chapterId, setChapterId] = useState(chapters[0].id)
  const [match, setMatch] = useState<FollowAlongMatch>()
  const [techniqueRecord, setTechniqueRecord] = useState<RoutineTechniqueRecord>()
  const [analysisLive, setAnalysisLive] = useState<RoutineAnalysisLive | null>(null)
  const [feedback, setFeedback] = useState<RoutineFeedback>()
  const [framing, setFraming] = useState<{ valid: boolean; hint?: string }>({ valid: false })
  const [framingAssist, setFramingAssist] = useState(() => initialFramingAssistState('FULL_BODY'))
  const [poseUnavailable, setPoseUnavailable] = useState(false)
  const [gestureStatus, setGestureStatus] = useState<{ action?: GestureAction; progress: number }>({ progress: 0 })
  const [voiceEnabled, setVoiceEnabled] = useState(true)
  const [voiceAvailable, setVoiceAvailable] = useState(() => speechRef.current.isAvailable())
  const [voicePlayback, setVoicePlayback] = useState<VoicePlaybackState>({ isSpeaking: false })
  const [coveredSeconds, setCoveredSeconds] = useState(0)
  const [completion, setCompletion] = useState<RoutineCompletion>()
  const relaxation = inRoutineRelaxation(program, stageTime)
  const stageStatus: StageStatus = relaxation ? 'ready' : presenter.status === 'ready' ? mediaStatus : presenter.status
  const stageReady = useCallback(() => inRoutineRelaxation(program, clock.seconds) || mediaStatusRef.current === 'ready', [clock, program])

  const onMediaStatus = useCallback((status: DigitalMediaStatus) => {
    mediaStatusRef.current = status
    if (status === 'loading') {
      mediaAdvancedRef.current = false
      lastComparisonRef.current = undefined
      setStageTime(clock.seconds)
    }
    setMediaStatus(status)
  }, [clock])

  const onMediaFailure = useCallback((src: string) => {
    const last = lastFormat
    if (last?.src === src) {
      const run = ++diagnosticsRun.current
      void collectVideoDiagnostics(stageRef.current, {
        src, codecs: 'avc1.640020', width: last.width, height: last.height, durationSeconds: mediaEnd,
      }, 'error').then((report) => {
        if (run !== diagnosticsRun.current) return
        setStageDiagnostics(report)
        logDiagnostics('video-error', videoDiagnosticsLog(report))
      })
    }
    failFormat(src)
  }, [failFormat, lastFormat, mediaEnd])
  const [recentReports] = useState<RecentReportSummary[]>(() => {
    try {
      return buildRecentReports(
        buildTrainingHistoryItems(new LocalStorageTrainingSessionRepository().list()),
        buildRoutineHistoryItems(repositoryRef.current.list()),
      )
    } catch {
      return []
    }
  })

  const setStatus = useCallback((status: RoutineSessionStatus) => {
    sessionStatusRef.current = status
    setSessionStatus(status)
  }, [])

  // 姿态帧按摄像头帧率到达，显示内容变化时才重新渲染
  const showFraming = useCallback((next: { valid: boolean; hint?: string }) => {
    if (framingRef.current.valid === next.valid && framingRef.current.hint === next.hint) return
    framingRef.current = next
    setFraming(next)
  }, [])

  const showGesture = useCallback((next: { action?: GestureAction; progress: number }) => {
    const rounded = { action: next.action, progress: Math.round(next.progress * 20) / 20 }
    if (gestureViewRef.current.action === rounded.action && gestureViewRef.current.progress === rounded.progress) return
    gestureViewRef.current = rounded
    setGestureStatus(rounded)
  }, [])

  const applyVoiceCommand = useCallback((command: VoiceGuideCommand) => {
    if (command.kind === 'cancel') speechRef.current.cancel()
    if (command.kind === 'speak') speechRef.current.speak(command.text, command.priority, command.interrupt, command.event)
  }, [])

  const voiceContext = useCallback(() => ({
    muted: !voiceEnabledRef.current,
    available: speechRef.current.isAvailable(),
    paused: sessionStatusRef.current === 'paused',
    currentPriority: speechRef.current.currentPriority(),
    currentEvent: speechRef.current.currentEvent(),
  }), [])

  const dispatchVoiceEvent = useCallback((event: VoiceGuideEvent) => {
    if (!voiceFlowEnabled) return
    applyVoiceCommand(voicePolicyRef.current.handle(event, voiceContext()))
  }, [applyVoiceCommand, voiceContext, voiceFlowEnabled])

  const dispatchCourseVoice = useCallback((before: CourseSnapshot | undefined, after: CourseSnapshot, at: number) => {
    const options = {
      visit: visitRef.current,
      closing: after.state === 'COURSE_COMPLETE' ? routineClosingVoice(recordRef.current ? buildRoutineReport(recordRef.current) : undefined) : undefined,
    }
    for (const event of deriveRoutineVoiceEvents(before, after, program, scope, at, options)) dispatchVoiceEvent(event)
  }, [dispatchVoiceEvent, program, scope])

  const dispatchPoseAvailability = useCallback((available: boolean, at: number) => {
    if (!voiceFlowEnabled) return
    applyVoiceCommand(voicePolicyRef.current.onPoseAvailability(available, at, voiceContext()))
  }, [applyVoiceCommand, voiceContext, voiceFlowEnabled])

  const persist = useCallback((outcome?: RoutineSessionRecord['outcome'], endedAt?: number): boolean => {
    const record = recordRef.current
    if (!record) return false
    record.chapters = recorderRef.current.snapshot()
    if (record.activity) {
      record.activity.assessmentMs = Math.min(record.activity.assessmentMs, record.activity.demonstrationMs)
      record.activeMs = Math.min(record.activity.demonstrationMs + record.activity.relaxationMs, Math.max(0, (endedAt ?? Date.now()) - record.startedAt))
    }
    if (techniqueRef.current) record.technique = techniqueRef.current.snapshot()
    if (analysisRef.current) record.analysis = analysisRef.current.snapshot()
    record.matcher = { version: FOLLOW_ALONG_CONFIG.version, available: record.matcher.available || Boolean(matcherRef.current) }
    const pacing = paceLogRef.current.snapshot()
    if (pacing) record.pacing = pacing
    if (outcome) record.outcome = outcome
    if (endedAt !== undefined) record.endedAt = endedAt
    lastPersistAtRef.current = performance.now()
    return repositoryRef.current.save(record)
  }, [])

  const beginRecord = useCallback(() => {
    if (recordRef.current) return
    const now = Date.now()
    recordRef.current = {
      schemaVersion: 1,
      kind: 'routine',
      id: createRoutineSessionId(now),
      programId: program.id,
      programVersion: program.version,
      scope,
      source: synthetic ? 'synthetic' : 'live',
      mode: trainingMode,
      matcher: { version: FOLLOW_ALONG_CONFIG.version, available: Boolean(matcherRef.current) },
      startedAt: now,
      activeMs: 0,
      activity: { demonstrationMs: 0, assessmentMs: 0, relaxationMs: 0 },
      outcome: 'in_progress',
      chapters: recorderRef.current.snapshot(),
      technique: techniqueRef.current?.snapshot(),
    }
    persist()
  }, [persist, program, scope, synthetic, trainingMode])

  const stopCapture = useCallback(() => {
    completedRef.current = true
    generationRef.current += 1
    cancelAnimationFrame(rafRef.current)
    cameraRef.current.stop(cameraVideoRef.current ?? undefined)
    overlayRef.current?.clear()
    overlayRef.current?.drawFuture?.(null)
    stageRef.current?.pause()
  }, [])

  const finishCompleted = useCallback(() => {
    if (completedRef.current) return
    stopCapture()
    const saved = persist('completed', Date.now())
    setStatus('completed')
    setCompletion({ outcome: 'completed', recordId: recordRef.current?.id ?? null, saved })
    setCameraMode('idle')
  }, [persist, setStatus, stopCapture])

  const finish = useCallback(() => {
    if (completedRef.current) return
    stopCapture()
    dispatchVoiceEvent({ kind: 'manual_end', at: performance.now() })
    setCourseSnapshot(courseRef.current.manualEnd())
    const saved = persist('incomplete', Date.now())
    setStatus('completed')
    setCompletion({ outcome: 'incomplete', recordId: recordRef.current?.id ?? null, saved })
    setCameraMode('idle')
  }, [dispatchVoiceEvent, persist, setStatus, stopCapture])

  const applyCourse = useCallback((before: CourseSnapshot, after: CourseSnapshot, now: number) => {
    if (after.state !== before.state) {
      gestureControllerRef.current.reset()
      showGesture({ progress: 0 })
      if (after.state === 'ACTIVE' && before.state === 'COUNTDOWN') {
        beginRecord()
        matcherRef.current?.reset()
        feedbackPolicyRef.current.reset()
        pacerRef.current.reset()
        paceLogRef.current.reset()
        futureSelfRef.current.reset()
      }
    }
    if (after.state === 'COURSE_COMPLETE') persist()
    dispatchCourseVoice(before, after, now)
    if (after.state !== before.state || after.countdown !== before.countdown) setCourseSnapshot(after)
    if (after.state === 'COURSE_COMPLETE') finishCompleted()
  }, [beginRecord, dispatchCourseVoice, finishCompleted, persist, showGesture])

  /** 采集期间每帧运行：覆盖进度、课程进度与节流后的界面状态 */
  const tick = useCallback((now: number) => {
    if (completedRef.current) return
    const stage = stageRef.current
    const before = courseRef.current.getSnapshot()
    const following = before.state === 'ACTIVE' && sessionStatusRef.current === 'active' && !document.hidden
    const usingMedia = mediaStatusRef.current === 'ready' && stage && !stage.seeking && (!stage.paused || stage.ended)
    const pacing = paceEnabled && following && !inRoutineRelaxation(program, clock.seconds)
    if (pacing) {
      // 没有新比对时（例如短暂丢失姿态）也要推进，让倍速慢慢回到原速
      if (now - lastPaceAtRef.current >= 250) {
        lastPaceAtRef.current = now
        pacerRef.current.update(now)
      }
    } else if (effectiveRateRef.current !== playbackRate) {
      pacerRef.current.reset()
    }
    const paceNow = pacing ? pacerRef.current.current() : undefined
    if (paceEnabled) paceLogRef.current.observe(now, paceNow)
    const effectiveRate = playbackRate * (paceNow?.rate ?? 1)
    effectiveRateRef.current = effectiveRate
    // 直接设置视频倍速：DigitalHumanMedia 把 rate 当作重新加载的依赖，改属性会重载视频
    if (stage && Math.abs(stage.playbackRate - effectiveRate) > 0.005) stage.playbackRate = effectiveRate
    const { from, mediaMs, relaxationMs } = clock.advance({
      now, playing: following, rate: effectiveRate,
      mediaSeconds: usingMedia ? stage.currentTime : undefined,
      mediaEnded: stage?.ended,
    })
    const stageTimeNow = clock.seconds
    const guiding = inRoutineRelaxation(program, stageTimeNow)
    mediaAdvancedRef.current = mediaMs > 0 && !guiding && stageTimeNow < step.endSeconds
    if (mediaMs > 0 || relaxationMs > 0) {
      recorderRef.current.markPlayback(from, stageTimeNow, 3 * playbackRate)
      const record = recordRef.current
      if (record?.activity) {
        record.activity.demonstrationMs += mediaMs
        record.activity.relaxationMs += relaxationMs
      }
    }
    if (guiding && !inRoutineRelaxation(program, from)) {
      stage?.pause()
      setStageTime(stageTimeNow)
      setMatch(undefined)
      setFeedback(undefined)
      lastComparisonRef.current = undefined
      futureSelfRef.current.reset()
      overlayRef.current?.drawFuture?.(null)
    }
    if (guiding && following && !relaxationAnnouncedRef.current) {
      relaxationAnnouncedRef.current = true
      dispatchVoiceEvent({ kind: 'transition', text: say('wqx_relax'), at: now })
    }
    if (following || before.state === 'TRANSITION') {
      if (following && stageTimeNow >= step.endSeconds) {
        stage?.pause()
        setStageTime(stageTimeNow)
        setCoveredSeconds(recorderRef.current.coveredSeconds())
      }
      const { progress, target } = routineCourseProgress(step, stageTimeNow)
      applyCourse(before, courseRef.current.update(now, { ready: true, progress, target }), now)
    }
    if (completedRef.current) return
    const chapter = chapterAt(program, stageTimeNow)
    if (chapter.id !== chapterIdRef.current && chapters.some((item) => item.id === chapter.id)) {
      chapterIdRef.current = chapter.id
      feedbackPolicyRef.current.reset()
      setChapterId(chapter.id)
      if (recordRef.current) persist()
    }
    const spokenPart = guiding ? 'wqx_relax' : chapter.id
    if (companionPartRef.current !== spokenPart) {
      companionPartRef.current = spokenPart
      if (!guiding) companionRef.current.enter(chapter)
    }
    // 陪伴：每一式开头提示要点，跟得稳时夸一句，安静久了提醒呼吸和放松；只读比对结果
    if (!fast && !guiding) {
      const prompt = companionRef.current.update({
        now, seconds: stageTimeNow, rate: effectiveRate, following,
        inSync: matchRef.current?.status === 'in_sync',
        speaking: speechRef.current.currentPriority() !== undefined,
      })
      if (prompt) dispatchVoiceEvent({ ...prompt, at: now })
    }
    if (recordRef.current && following && now - lastPersistAtRef.current >= PERSIST_INTERVAL_MS) persist()
    if (now - lastUiAtRef.current >= UI_INTERVAL_MS) {
      lastUiAtRef.current = now
      setStageTime(stageTimeNow)
      setCoveredSeconds(recorderRef.current.coveredSeconds())
      const shownPace = paceNow && paceNow.state !== 'steady' ? { rate: Math.round(paceNow.rate * 10) / 10, state: paceNow.state } : undefined
      if (shownPace?.rate !== paceViewRef.current?.rate || shownPace?.state !== paceViewRef.current?.state) {
        paceViewRef.current = shownPace
        setPace(shownPace)
      }
    }
  }, [applyCourse, chapters, clock, dispatchVoiceEvent, fast, paceEnabled, persist, playbackRate, program, step])
  tickRef.current = tick

  const processFrame = useCallback((rawFrame: PoseFrame, options: PoseOverlayDrawOptions & { aspect: number }) => {
    const now = rawFrame.timestamp
    noPoseStartedAtRef.current = undefined
    dispatchPoseAvailability(true, now)
    if (poseUnavailableRef.current) {
      poseUnavailableRef.current = false
      setPoseUnavailable(false)
    }
    if (autoPausedRef.current && sessionStatusRef.current === 'active') {
      autoPausedRef.current = false
      setCourseSnapshot(courseRef.current.resume(now))
    }
    if (completedRef.current) return

    const forcedGesture = import.meta.env.DEV ? (window as GestureTestWindow).__gestureTestPose : undefined
    const gestureSource = forcedGesture === 'start' || forcedGesture === 'pause' ? createGestureDemoPoseFrame(now, forcedGesture, rawFrame) : rawFrame
    const gesturePose = normalizePoseFrame(gestureFilterRef.current.push(gestureSource), options.aspect)
    const filtered = filterRef.current.push(rawFrame)
    const normalized = normalizePoseFrame(filtered, options.aspect)
    if (!normalized || !gesturePose) return
    const quality = extractPoseQuality(normalized, REQUIRED_LANDMARKS, FRAME_MARGIN, FULL_BODY_BOUNDS)
    const assist = framingAssistRef.current.update('FULL_BODY', normalized, now)
    // 开始前要求全身清晰可见；跟练中侧身动作常有肢体被遮挡，只有离开画面才算入镜问题
    const framingValid = quality.confidence >= FRAMING_CONFIDENCE && quality.bodyInFrame
    const inFrame = quality.bodyInFrame && normalized.confidence >= FOLLOW_ALONG_CONFIG.minUserConfidence
    const before = courseRef.current.getSnapshot()

    if (sessionStatusRef.current === 'paused') {
      const gesture = gestureControllerRef.current.update({ courseState: 'PAUSED', framingValid: true, pose: gesturePose })
      showGesture({ action: gesture.action, progress: gesture.progress })
      if (gesture.triggered === 'resume') togglePauseRef.current()
    } else if (before.state === 'PREPARING' || before.state === 'COUNTDOWN') {
      if (!framingValid) startGestureConfirmedRef.current = false
      const gesture = gestureControllerRef.current.update({ courseState: before.state, framingValid, pose: gesturePose })
      showGesture({ action: gesture.action, progress: gesture.progress })
      if (gesture.triggered === 'start') startGestureConfirmedRef.current = true
      const ready = framingValid && startGestureConfirmedRef.current && stageReady()
      applyCourse(before, courseRef.current.update(now, { ready, progress: 0, target: 1 }), now)
    } else if (before.state === 'ACTIVE' && stageReady() && detectPauseGesture(gesturePose)) {
      // Crossed wrists occur in some forms. Ignore the pause gesture while that pose is part of the reference.
      const track = trackRef.current
      const referenceCrossed = track && !inRoutineRelaxation(program, clock.seconds) && [-0.8, 0, 0.8].some((offset) => {
        const frame = referencePoseFrame(track, Math.max(0, clock.seconds + offset), now)
        const reference = frame && normalizePoseFrame(frame, track.width / track.height)
        return reference ? detectPauseGesture(reference) : false
      })
      if (!referenceCrossed) {
        const gesture = gestureControllerRef.current.update({ courseState: 'ACTIVE', framingValid, pose: gesturePose })
        showGesture({ action: gesture.action, progress: gesture.progress })
        if (gesture.triggered === 'pause') togglePauseRef.current()
        if (gesture.holding || gesture.triggered) return
      }
      gestureControllerRef.current.reset()
      showGesture({ progress: 0 })
    } else if (before.state === 'ACTIVE') {
      gestureControllerRef.current.reset()
      showGesture({ progress: 0 })
    }

    const state = courseRef.current.getSnapshot().state
    if (shouldShowPoseOverlay(state)) overlayRef.current?.draw(filtered, [], options)
    else overlayRef.current?.clear()
    // Web V1.1: every processed frame also reaches the immersive stage (body-aware framing, correction highlight).
    overlayRef.current?.observe?.(filtered, options)

    const matcher = matcherRef.current
    if (state === 'ACTIVE' && sessionStatusRef.current === 'active' && mediaAdvancedRef.current
      && mediaStatusRef.current === 'ready' && now - lastEvaluationAtRef.current >= EVALUATION_INTERVAL_MS) {
      lastEvaluationAtRef.current = now
      if (matcher) {
        const seconds = clock.seconds
        const pose = { landmarks: normalized.landmarks, confidence: normalized.confidence, aspect: options.aspect }
        const result = matcher.evaluate(pose, seconds, now)
        matchRef.current = result
        recorderRef.current.recordComparison(seconds, result)
        techniqueRef.current?.observe(seconds, pose)
        analysisRef.current?.observe(seconds, now, pose, result)
        const previous = lastComparisonRef.current
        const activity = recordRef.current?.activity
        if (result.status !== 'insufficient' && previous && activity && now - previous.at <= 250) {
          activity.assessmentMs += Math.max(0, (seconds - previous.seconds) * 1000 / effectiveRateRef.current)
        }
        // 示范等你、未来的我只读比对结果；它们的输出不回到计次、评分和比对记录
        if (paceEnabled) {
          lastPaceAtRef.current = now
          pacerRef.current.update(now, result)
        }
        if (futureEnabled) futureSelfRef.current.observeMatch(now, result)
        lastComparisonRef.current = result.status === 'insufficient' ? undefined : { seconds, at: now }
        if (techniqueRef.current && now - lastTechniqueViewAtRef.current >= TECHNIQUE_VIEW_INTERVAL_MS) {
          lastTechniqueViewAtRef.current = now
          setTechniqueRecord(techniqueRef.current.snapshot())
          if (analysisRef.current) setAnalysisLive(analysisRef.current.live())
        }
        const chapter = chapterAt(program, seconds)
        const update = feedbackPolicyRef.current.update(result, now, chapter.cue)
        setMatch(result)
        setFeedback(update.feedback)
        if (update.speak) dispatchVoiceEvent({ kind: update.speak.recovered ? 'recovery_positive' : 'confirmed_correction', text: update.speak.text, id: update.speak.id, at: now })
      }
    }
    const following = courseRef.current.getSnapshot().state === 'ACTIVE'
    const track = trackRef.current
    const future = futureEnabled && following && track && sessionStatusRef.current === 'active' && mediaAdvancedRef.current
      ? futureSelfRef.current.predict({
        now, track, landmarks: normalized.landmarks, aspect: options.aspect,
        mirrored: futureSelfRef.current.mirrored, fallbackTempo: effectiveRateRef.current,
      })
      : null
    overlayRef.current?.drawFuture?.(future, options)
    const risks = future?.risks ?? []
    if (risks.join() !== futureRisksRef.current) {
      futureRisksRef.current = risks.join()
      setFutureRisks(risks)
    }
    const shownValid = following ? inFrame : framingValid
    showFraming({ valid: shownValid && assist.isReady, hint: assist.primaryHint })
    setFramingAssist((current) => current.status === assist.status && current.primaryHint === assist.primaryHint ? current : assist)
  }, [applyCourse, clock, dispatchPoseAvailability, dispatchVoiceEvent, futureEnabled, paceEnabled, program, showFraming, showGesture, stageReady])
  processFrameRef.current = processFrame

  const processNoPose = useCallback((now: number) => {
    if (completedRef.current) return
    noPoseStartedAtRef.current ??= now
    const lostFor = now - noPoseStartedAtRef.current
    if (lostFor < 500) return
    overlayRef.current?.clear()
    overlayRef.current?.drawFuture?.(null)
    if (!poseUnavailableRef.current) {
      poseUnavailableRef.current = true
      setPoseUnavailable(true)
      showFraming({ valid: false })
    }
    dispatchPoseAvailability(false, now)
    if (sessionStatusRef.current === 'paused') return
    const before = courseRef.current.getSnapshot()
    if (before.state === 'PREPARING' || before.state === 'COUNTDOWN') {
      startGestureConfirmedRef.current = false
      gestureControllerRef.current.reset()
      showGesture({ progress: 0 })
      applyCourse(before, courseRef.current.update(now, { ready: false, progress: 0, target: 1 }), now)
    } else if (before.state === 'ACTIVE' && lostFor >= POSE_LOSS_PAUSE_MS && !autoPausedRef.current) {
      autoPausedRef.current = true
      stageRef.current?.pause()
      lastComparisonRef.current = undefined
      setCourseSnapshot(courseRef.current.pause(now))
      if (recordRef.current) persist()
    }
  }, [applyCourse, dispatchPoseAvailability, persist, showFraming, showGesture])
  processNoPoseRef.current = processNoPose

  const togglePause = useCallback(() => {
    if (sessionStatusRef.current === 'completed' || sessionStatusRef.current === 'ready') return
    gestureControllerRef.current.reset()
    showGesture({ progress: 0 })
    const now = performance.now()
    if (sessionStatusRef.current !== 'paused') {
      stageRef.current?.pause()
      lastComparisonRef.current = undefined
      setStageTime(clock.seconds)
      setCoveredSeconds(recorderRef.current.coveredSeconds())
      setStatus('paused')
      setCourseSnapshot(courseRef.current.pause(now))
      dispatchVoiceEvent({ kind: 'pause', text: '已暂停。', at: now })
      if (recordRef.current) persist()
      return
    }
    setStatus('active')
    const waitingForPose = poseUnavailableRef.current
    if (waitingForPose) autoPausedRef.current = true
    else setCourseSnapshot(courseRef.current.resume(now))
    dispatchVoiceEvent({ kind: 'resume', text: '继续跟练。', at: now })
  }, [clock, dispatchVoiceEvent, persist, setStatus, showGesture])
  const togglePauseRef = useRef(togglePause)
  togglePauseRef.current = togglePause

  const confirmStart = useCallback(() => {
    if (completedRef.current || sessionStatusRef.current !== 'active'
      || courseRef.current.getSnapshot().state !== 'PREPARING'
      || cameraMode !== 'live' && cameraMode !== 'demo'
      || !stageReady() || !framingRef.current.valid || poseUnavailableRef.current) return
    // Confirmation still needs the next valid pose frame and the existing countdown.
    startGestureConfirmedRef.current = true
  }, [cameraMode, stageReady])

  const toggleVoice = useCallback(() => {
    const next = !voiceEnabledRef.current
    if (!next) dispatchVoiceEvent({ kind: 'mute', at: performance.now() })
    voiceEnabledRef.current = next
    speechRef.current.setMuted(!next)
    setVoiceEnabled(next)
  }, [dispatchVoiceEvent])

  const seekStage = useCallback((seconds: number) => {
    if (!Number.isFinite(seconds) || completedRef.current || courseRef.current.getSnapshot().state === 'TRANSITION') return
    const wasGuiding = inRoutineRelaxation(program, clock.seconds)
    clock.seek(Math.min(seconds, step.endSeconds - 0.04))
    const target = clock.seconds
    const guiding = inRoutineRelaxation(program, target)
    const stage = stageRef.current
    if (guiding || wasGuiding) {
      stage?.pause()
      onMediaStatus('loading')
    }
    if (!guiding && stage && stage.readyState >= HTMLMediaElement.HAVE_METADATA && Math.abs(stage.currentTime - target) > 0.001) {
      onMediaStatus('loading')
      stage.currentTime = target
    }
    if (!guiding) relaxationAnnouncedRef.current = false
    matcherRef.current?.reset()
    feedbackPolicyRef.current.reset()
    lastComparisonRef.current = undefined
    mediaAdvancedRef.current = false
    setMatch(undefined)
    setFeedback(undefined)
    const nextChapter = chapterAt(program, target)
    chapterIdRef.current = nextChapter.id
    setChapterId(nextChapter.id)
    setStageTime(target)
  }, [clock, onMediaStatus, program, step.endSeconds])

  const selectChapter = useCallback((targetId: string) => {
    if (scope.kind !== 'full') return
    const target = chapters.find((chapter) => chapter.id === targetId)
    if (target) seekStage(target.startSeconds)
  }, [chapters, scope.kind, seekStage])

  const reloadStage = useCallback(() => {
    if (completedRef.current) return
    diagnosticsRun.current += 1
    setStageDiagnostics(undefined)
    onMediaStatus('loading')
    reloadPresenter()
  }, [onMediaStatus, reloadPresenter])

  useEffect(() => {
    let disposed = false
    void loadReferenceTrack(program.video.poseTrackSrc).then((track) => {
      if (disposed) return
      if (!track) {
        setTrackStatus('unavailable')
        return
      }
      trackRef.current = track
      matcherRef.current = new FollowAlongMatcher(track)
      techniqueRef.current = new RoutineTechniqueEvaluator(program, scope, track)
      analysisRef.current = createRoutineAnalysis(program, scope, track)
      setTechniqueRecord(techniqueRef.current.snapshot())
      setTrackStatus('ready')
    })
    return () => { disposed = true }
  }, [program, scope])

  useEffect(() => speechRef.current.onAvailabilityChange(setVoiceAvailable), [])
  useEffect(() => speechRef.current.onPlaybackStateChange(setVoicePlayback), [])

  useEffect(() => {
    const camera = cameraRef.current
    const detector = detectorRef.current
    const speech = speechRef.current
    if (detectorCloseTimerRef.current !== undefined) window.clearTimeout(detectorCloseTimerRef.current)
    const flush = () => { if (recordRef.current && !completedRef.current) persist() }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && sessionStatusRef.current === 'active' && courseRef.current.getSnapshot().state === 'ACTIVE') togglePauseRef.current()
      flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      flush()
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      generationRef.current += 1
      cancelAnimationFrame(rafRef.current)
      camera.stop()
      speech.cancel()
      detectorCloseTimerRef.current = window.setTimeout(() => detector.close(), 0)
    }
  }, [persist])

  // 空格键暂停 / 继续，与智能训练一致
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return
      const target = event.target
      if (target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT', 'A'].includes(target.tagName) || target.isContentEditable)) return
      if (sessionStatusRef.current === 'completed' || sessionStatusRef.current === 'ready') return
      event.preventDefault()
      togglePauseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const beginLoop = useCallback((generation: number, frameSource: (now: number) => { frame: PoseFrame | null; width: number; height: number; mirrored: boolean; fresh: boolean }) => {
    setStatus(sessionStatusRef.current === 'ready' ? 'active' : sessionStatusRef.current)
    dispatchCourseVoice(undefined, courseRef.current.getSnapshot(), performance.now())
    const loop = () => {
      if (completedRef.current || generation !== generationRef.current) return
      const now = performance.now()
      performanceRef.current.markUiFrame(now)
      tickRef.current(now)
      const source = frameSource(now)
      if (source.fresh) {
        performanceRef.current.markCameraFrame(now, source.width, source.height)
        if (source.frame) {
          processFrameRef.current(source.frame, {
            mirrored: source.mirrored,
            sourceWidth: source.width,
            sourceHeight: source.height,
            fit: 'contain',
            aspect: source.width / source.height,
          })
        } else processNoPoseRef.current(now)
      }
      rafRef.current = requestAnimationFrame(loop)
    }
    rafRef.current = requestAnimationFrame(loop)
  }, [dispatchCourseVoice, setStatus])

  const startCamera = useCallback(async () => {
    const video = cameraVideoRef.current
    if (!video || completedRef.current || cameraStartingRef.current || cameraMode === 'live' || cameraMode === 'demo') return
    cameraStartingRef.current = true
    generationRef.current += 1
    const generation = generationRef.current
    cancelAnimationFrame(rafRef.current)
    setCameraMode('requesting_permission')
    clearCameraFailure()
    let cameraReady = false
    try {
      await cameraRef.current.start(video)
      cameraReady = true
      if (generation !== generationRef.current) return cameraRef.current.stop(video)
      setCameraMode('model_loading')
      await detectorRef.current.initialize()
      if (generation !== generationRef.current) return cameraRef.current.stop(video)
      setCameraMode('live')
      beginLoop(generation, (now) => {
        const fresh = video.currentTime !== lastVideoTimeRef.current
        if (!fresh) return { frame: null, width: video.videoWidth, height: video.videoHeight, mirrored: true, fresh }
        lastVideoTimeRef.current = video.currentTime
        const started = performance.now()
        const forceNoPose = import.meta.env.DEV && Boolean((window as GestureTestWindow).__forceNoPose)
        const frame = forceNoPose ? null : detectorRef.current.detect(video, now)
        performanceRef.current.recordInference(now, performance.now() - started, Boolean(frame))
        return { frame, width: video.videoWidth || 1280, height: video.videoHeight || 720, mirrored: true, fresh }
      })
    } catch (error) {
      if (generation !== generationRef.current) return
      setCameraMode('error')
      reportCameraFailure(error, cameraReady ? 'model' : 'camera')
      if (cameraReady && debug) console.error('Pose model initialization failed', error)
      cameraRef.current.stop(video)
    } finally {
      cameraStartingRef.current = false
    }
  }, [beginLoop, cameraMode, clearCameraFailure, debug, reportCameraFailure])

  // synthetic 测试模式：自动开始并输入标准姿态（仅开发环境）
  useEffect(() => {
    if (!synthetic) return
    const generation = generationRef.current + 1
    generationRef.current = generation
    let lastFrameAt = 0
    beginLoop(generation, (now) => {
      if (now - lastFrameAt < 33) return { frame: null, width: 640, height: 360, mirrored: false, fresh: false }
      lastFrameAt = now
      const track = trackRef.current
      const forceNoPose = Boolean((window as GestureTestWindow).__forceNoPose)
      const stageSeconds = clock.seconds
      const reference = track ? referencePoseFrame(track, Math.max(0, stageSeconds - fixtureLagSeconds), now) : null
      // 视频开头几帧脚部跟踪可能不准，从清晰可见的姿势开始
      const firstClear = track?.frames.find((item) => item.t >= step.startSeconds && item.confidence > 0
        && [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].every((index) => (item.landmarks[index]?.visibility ?? 0) >= 0.8))
      const startBase = track && firstClear ? referencePoseFrame(track, firstClear.t, now) : null
      const state = courseRef.current.getSnapshot().state
      const requested = (window as GestureTestWindow).__gestureTestPose
      const startGesture = requested === 'start' || (!manualGesture && (state === 'PREPARING' || state === 'COUNTDOWN'))
      let frame: PoseFrame | null = null
      if (!forceNoPose) {
        if (startGesture) frame = startBase ? createGestureDemoPoseFrame(now, 'start', startBase) : null
        else frame = reference ? (fixtureMirror ? mirrorPoseFrame(reference) : reference) : null
      }
      return { frame, width: track?.width ?? 640, height: track?.height ?? 360, mirrored: false, fresh: true }
    })
    return () => { generationRef.current += 1 }
  }, [beginLoop, clock, fixtureLagSeconds, fixtureMirror, manualGesture, step.startSeconds, synthetic])

  const chapter = chapters.find((item) => item.id === chapterId) ?? chapters[0]
  const chapterIndex = chapters.indexOf(chapter)
  const totalSeconds = step.endSeconds - step.startSeconds
  const coachContext = buildRoutineCoachContext({
    program,
    chapter,
    chapterPosition: { index: chapterIndex, total: chapters.length },
    courseState: courseSnapshot.state,
    elapsedSeconds: stageTime - step.startSeconds,
    totalSeconds,
    coveredSeconds,
    match,
    feedback,
    recentReports,
  })
  const gesturePrompt = sessionStatus === 'paused'
    ? '双手在胸前合拢并保持，继续跟练'
    : gestureStatus.action === 'pause' && gestureStatus.progress > 0
      ? '保持双臂交叉，暂停跟练'
    : courseSnapshot.state === 'PREPARING' && framing.valid && stageStatus === 'ready'
      ? '点击下方开始，或双手在胸前合拢并保持'
      : undefined
  const preparationMessage = courseSnapshot.state === 'PAUSED' && sessionStatus !== 'paused'
    ? '已自动暂停：请回到画面中，识别到后继续播放'
    : poseUnavailable && courseSnapshot.state !== 'ACTIVE' ? '请回到画面中，确保全身完整入镜'
      : !framing.valid && (courseSnapshot.state === 'PREPARING' || courseSnapshot.state === 'COUNTDOWN') && cameraMode !== 'idle' ? framing.hint ?? '请后退一些，确保全身完整入镜'
        : undefined

  return {
    debug,
    fast,
    synthetic,
    program,
    scope,
    chapters,
    chapter,
    chapterIndex,
    step,
    stageRef,
    cameraVideoRef,
    demoImageRef,
    overlayRef,
    cameraMode,
    cameraFailure,
    courseSnapshot,
    sessionStatus,
    stageStatus,
    stageDiagnostics,
    stageTime,
    mediaEnd,
    stagePlaying: courseSnapshot.state === 'ACTIVE' && sessionStatus === 'active',
    playbackRate,
    /** 今天的活力快筛是“轻一点”，示范整体放慢 */
    gentleDay,
    /** 示范等你：偏离原速时的倍速与状态（原速附近为 undefined） */
    pace,
    /** 未来的我：已确认的提前提醒部位 */
    futureRisks,
    futureEnabled,
    relaxation,
    presenter,
    trackStatus,
    match,
    techniqueRecord,
    analysisLive,
    feedback,
    framing,
    framingAssist,
    poseUnavailable,
    gesturePrompt,
    gestureProgress: gesturePrompt ? gestureStatus.progress : 0,
    gestureHolding: Boolean(gesturePrompt && gestureStatus.progress > 0),
    preparationMessage,
    voiceEnabled,
    voiceAvailable,
    voicePlayback,
    coveredSeconds,
    totalSeconds,
    completion,
    coachContext,
    startCamera,
    confirmStart,
    togglePause,
    toggleVoice,
    selectChapter,
    seekStage,
    finish,
    getStagePosition,
    onMediaStatus,
    onMediaFailure,
    reloadStage,
    debugData: [
      { label: 'Course state', value: courseSnapshot.state },
      { label: 'Session', value: sessionStatus },
      { label: 'Stage', value: `${stageStatus} · ${stageTime.toFixed(1)} s` },
      { label: 'Chapter', value: chapter.id },
      { label: 'Reference track', value: `${trackStatus}${matcherRef.current ? ` · ${matcherRef.current.frameCount} frames` : ''}` },
      { label: 'Match', value: match ? `${match.status} · ${Math.round(match.similarity * 100)}% · ${Math.round(match.timingOffsetMs)} ms${match.mirrored ? ' · mirrored' : ''}` : 'n/a' },
      { label: 'Covered', value: `${coveredSeconds} / ${Math.round(totalSeconds)} s` },
      { label: 'Record', value: recordRef.current?.id ?? 'none' },
      { label: 'Mode', value: `${trainingMode}${synthetic ? ' · synthetic' : ''}` },
    ],
  }
}

export type RoutineRuntime = ReturnType<typeof useRoutineRuntime>
