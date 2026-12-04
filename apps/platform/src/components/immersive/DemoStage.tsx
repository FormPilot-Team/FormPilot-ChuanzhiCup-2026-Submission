import { lazy, Suspense, useCallback, useState, type Ref, type RefObject } from 'react'
import { CircleAlert, LoaderCircle, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import type { CourseSnapshot } from '../../features/course/CourseController'
import { DEMO_PRESENTER_LABEL, type ResolvedDemo } from '../../features/demo/demoPresenter'
import { VIDEO_FAILURE_TEXT, videoDiagnosticsRows, type VideoDiagnosticsReport } from '../../features/diagnostics/videoDiagnostics'
import { chapterDisplayName, formatClock } from '../../features/routines/scope'
import type { RoutineChapter, RoutineProgram } from '../../features/routines/types'
import { cn } from '../../lib/cn'
import { DiagnosticsDetails } from '../diagnostics/DiagnosticsDetails'
import { ROUTINE_ACCENT } from '../routines/routineTheme'
import { DigitalHumanMedia } from './DigitalHumanMedia'

const LegacyModelDemo = lazy(() => import('./LegacyModelDemo'))

interface DemoStageProps {
  program: RoutineProgram
  /** The digital-human presenter; the synchronized source video is never shown. */
  demo: ResolvedDemo
  chapter: RoutineChapter
  stageRef: RefObject<HTMLVideoElement | null>
  /** The picture box, so the camera beside it can take the same height. */
  mediaRef?: Ref<HTMLDivElement>
  stageStatus: 'loading' | 'ready' | 'error'
  stageSlow?: boolean
  diagnostics?: VideoDiagnosticsReport
  stageTime: number
  course: CourseSnapshot
  manuallyPaused: boolean
  videoMuted: boolean
  onToggleSound: () => void
  onMetadata: () => void
  onError: () => void
  onReload?: () => void
  onPresenterFailure?: (src: string) => void
  catalogStatus?: string
}

function playbackLabel(course: CourseSnapshot, manuallyPaused: boolean): string {
  if (course.state === 'ACTIVE') return '示范播放中'
  if (course.state === 'PAUSED') return manuallyPaused ? '已暂停' : '等待回到画面'
  if (course.state === 'COUNTDOWN') return '即将开始'
  if (course.state === 'TRANSITION' || course.state === 'COURSE_COMPLETE') return '跟练完成'
  if (course.state === 'COURSE_INCOMPLETE') return '已结束'
  return '准备开始'
}

/**
 * DemoStage (Web V1.1, C5): the standard demonstration on the dark training shell.
 *
 * - Only the digital human is shown. The original routine video remains hidden and supplies the synchronized
 *   timeline, scoring reference, chapter times, pause, and seek behavior.
 * - The picture keeps its own proportions and is never zoomed: a pillarboxed source (4:3 inside 16:9) is shown at its
 *   content aspect with only the black bars cut; the source watermark stays in view (licensing note in the docs).
 * - The chapter name and cue are rendered by the page under the picture (the video's own burned-in subtitles are not
 *   relied on), so nothing is laid over the performer.
 */
export function DemoStage({
  program, demo, chapter, stageRef, mediaRef, stageStatus, stageSlow = false, diagnostics, stageTime, course, manuallyPaused, videoMuted, onToggleSound, onMetadata, onError, onReload, onPresenterFailure, catalogStatus,
}: DemoStageProps) {
  const [readySource, setReadySource] = useState<string | null>(null)
  const onDigitalReady = useCallback((src: string | null) => setReadySource(src), [])
  const onDigitalFailure = useCallback((src: string) => { setReadySource(null); onPresenterFailure?.(src) }, [onPresenterFailure])
  const digitalRequested = demo.requested === 'digital-human'
  const selectedDigital = demo.presenter === 'digital-human'
  const digitalVisible = selectedDigital && readySource === demo.src && stageStatus === 'ready'
  const digitalUnavailable = digitalRequested && !digitalVisible
  const visiblePresenter = digitalUnavailable ? 'unavailable' : demo.presenter
  const visiblePresenterLabel = visiblePresenter === 'unavailable' ? '数字人暂不可用' : DEMO_PRESENTER_LABEL[visiblePresenter]
  const accent = ROUTINE_ACCENT[program.accent]
  const frameAspect = program.video.width / program.video.height
  const cropsBars = Math.abs(frameAspect - demo.contentAspect) > 0.01
  const chapterLength = chapter.endSeconds - chapter.startSeconds
  const chapterElapsed = Math.min(chapterLength, Math.max(0, stageTime - chapter.startSeconds))
  const playing = course.state === 'ACTIVE'
  const stageProblem = stageStatus === 'error' || (stageStatus === 'loading' && stageSlow)
  return (
    <section
      className="imm-panel"
      aria-labelledby="routine-stage-title"
      data-testid="routine-stage"
      data-stage-status={stageStatus}
      data-stage-playing={playing ? 'true' : 'false'}
      data-stage-chapter={chapter.id}
      data-presenter={visiblePresenter}
      data-presenter-requested={demo.requested}
      data-presenter-fallback={demo.fallback ?? ''}
      data-renderer={demo.renderer ?? 'video'}
    >
      <div className="imm-panel-head">
        <h2 id="routine-stage-title" className="imm-chip"><i className="size-2 rounded-full bg-violet-300" aria-hidden="true" />标准示范 · {visiblePresenterLabel}</h2>
        {stageProblem ? null : <span className={cn('imm-chip max-w-[44%] truncate', accent.chip)} data-testid="routine-stage-chapter">{chapterDisplayName(chapter)}</span>}
        <span className="imm-chip ml-auto shrink-0 tabular-nums" data-testid="routine-stage-playback">
          {playing ? <Play size={13} fill="currentColor" aria-hidden="true" /> : <Pause size={13} fill="currentColor" aria-hidden="true" />}
          <span className="imm-hide-sm">{playbackLabel(course, manuallyPaused)}</span>
        </span>
        {stageProblem ? null : (
          <button
            type="button"
            onClick={onToggleSound}
            aria-pressed={!videoMuted}
            aria-label={videoMuted ? '开启视频原声' : '关闭视频原声'}
            className="imm-chip imm-chip-button"
            data-testid="routine-video-sound"
          >
            {videoMuted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}<span className="hidden sm:inline">原声</span>
          </button>
        )}
      </div>

      <div ref={mediaRef} className={cn('imm-demo-media', digitalVisible && 'imm-demo-transparent')} style={{ aspectRatio: String(demo.contentAspect) }} data-testid="routine-stage-media">
        <video
          ref={stageRef}
          src={program.video.src}
          poster={program.video.posterSrc}
          className={cn('size-full', cropsBars && demo.presenter === 'real' ? 'object-cover' : 'object-contain')}
          style={{ opacity: 0, pointerEvents: 'none' }}
          aria-hidden="true"
          playsInline
          preload="metadata"
          aria-label={`${program.title}训练同步视频`}
          onLoadedMetadata={onMetadata}
          onLoadedData={onMetadata}
          onCanPlay={onMetadata}
          onError={onError}
          data-testid="routine-stage-video"
        />
        {selectedDigital && demo.renderer === 'legacy-model' ? <Suspense fallback={null}><LegacyModelDemo key={demo.src} demo={demo} masterRef={stageRef} durationSeconds={program.video.durationSeconds} alignedTo={program.video.src} onReady={onDigitalReady} onFailure={onDigitalFailure} visible={digitalVisible} /></Suspense> : null}
        {selectedDigital && demo.renderer !== 'legacy-model' ? <DigitalHumanMedia key={demo.src} demo={demo} masterRef={stageRef} durationSeconds={program.video.durationSeconds} onReady={onDigitalReady} onFailure={onDigitalFailure} visible={digitalVisible} /> : null}

        {digitalUnavailable && stageStatus === 'ready' ? (
          <div className="imm-digital-unavailable" role="status" data-testid="routine-digital-unavailable">
            <strong>本段数字人示范暂不可用</strong>
            <p>{demo.fallbackDetail ?? (catalogStatus === 'loading' ? '正在检查数字人素材。' : demo.fallback === 'asset_missing' ? '本套功法尚未配置数字人素材。' : demo.fallback === 'not_aligned' ? '数字人素材与课程时间轴未对齐。' : demo.fallback === 'media_error' ? '数字人素材暂时无法播放。' : '当前章节没有可用的数字人画面。')}</p>
            <span>此页面仅显示数字人示范，不显示真人示范。</span>
          </div>
        ) : null}

        {stageStatus === 'loading' ? (
          <div className="absolute inset-0 overflow-y-auto bg-slate-950/70 p-4 text-center text-white" role="status" data-testid="routine-stage-loading" data-stage-slow={stageSlow ? 'true' : 'false'}>
            <div className="flex min-h-full flex-col items-center justify-center">
              <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <p className="mt-3 text-sm">{stageSlow ? '标准示范视频加载时间较长…' : '正在加载标准示范…'}</p>
              {stageSlow ? (
                <div className="mt-3 w-full max-w-md rounded-2xl bg-white/95 p-3 text-slate-700">
                  <p className="text-pretty text-xs">可以继续等待，或点“重新加载”；仍然不行时把诊断信息发给我们。</p>
                  {onReload ? <button type="button" onClick={onReload} className="secondary-button mt-2 inline-flex items-center gap-1.5 text-sm"><RotateCcw size={15} aria-hidden="true" />重新加载</button> : null}
                  <DiagnosticsDetails className="mt-2" title="FormPilot 视频诊断" rows={diagnostics ? videoDiagnosticsRows(diagnostics) : null} testId="routine-stage-diagnostics" />
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {stageStatus === 'error' ? (
          <div className="absolute inset-0 overflow-y-auto bg-slate-100 p-4 text-center sm:p-6" role="alert" data-testid="routine-stage-error" data-video-failure={diagnostics?.category ?? 'pending'}>
            <div className="flex min-h-full flex-col items-center justify-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-white text-coral-600 shadow-sm"><CircleAlert size={22} aria-hidden="true" /></span>
          <p className="mt-3 font-semibold text-slate-800">训练同步视频暂时无法播放</p>
              <p className="mt-1 text-pretty text-sm text-slate-600">{diagnostics ? VIDEO_FAILURE_TEXT[diagnostics.category].reason : '视频没有加载成功。'}可以点“重新加载”再试一次；仍然不行时，点“查看诊断信息”并把内容发给我们。</p>
              {onReload ? <button type="button" onClick={onReload} className="primary-button mt-3 inline-flex items-center gap-1.5"><RotateCcw size={16} aria-hidden="true" />重新加载</button> : null}
              <DiagnosticsDetails className="mt-3 max-w-xl" title="FormPilot 视频诊断" rows={diagnostics ? videoDiagnosticsRows(diagnostics) : null} testId="routine-stage-diagnostics" />
            </div>
          </div>
        ) : null}

        {/* The big 3-2-1 is on the camera (where the user checks their position); the video only dims. */}
        {stageStatus === 'ready' && course.state === 'COUNTDOWN' ? (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/35" data-testid="routine-countdown">
            <p className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-sm">即将开始</p>
          </div>
        ) : null}

        {stageStatus === 'ready' && course.state === 'PAUSED' ? (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/35" data-testid="routine-stage-paused">
            <p className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-sm">
              <Pause size={16} aria-hidden="true" />{manuallyPaused ? '示范已暂停' : '已自动暂停，回到画面后继续'}
            </p>
          </div>
        ) : null}
      </div>

      <div className="imm-guidance imm-caption" data-testid="routine-stage-caption">
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-2">
            <b className="shrink-0 text-sm text-white">{chapter.kind === 'form' ? chapter.name : chapter.label}</b>
            <span className="min-w-0 truncate text-xs text-slate-300" title={chapter.cue}>{chapter.cue}</span>
          </p>
          <div className="imm-hide-sm mt-1.5 flex min-w-0 items-center gap-2 text-[11px] text-slate-400">
            <span className="shrink-0">本段</span>
            <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div className={cn('h-full rounded-full', accent.fill)} style={{ width: `${chapterLength > 0 ? (chapterElapsed / chapterLength) * 100 : 0}%` }} />
            </div>
            <span className="shrink-0 tabular-nums">{formatClock(chapterElapsed)} / {formatClock(chapterLength)}</span>
          </div>
        </div>
      </div>
      <div className="imm-presenter-toolbar">
        <div className="imm-presenter-options" aria-label="示范人物">
          <span className="imm-chip" data-testid="routine-presenter-digital-human">数字人示范</span>
        </div>
        <p role="status" className="imm-presenter-note" data-testid="routine-presenter-note">
          {catalogStatus === 'loading' ? '正在检查数字人素材。' : catalogStatus === 'invalid' ? '数字人配置未通过校验。' : catalogStatus === 'unavailable' ? '暂时无法读取数字人配置。' : demo.fallback ? '本段数字人画面暂不可用。' : selectedDigital && !digitalVisible ? '正在准备数字人示范。' : '透明数字人示范'}
          {demo.fallbackDetail ? <span>（{demo.fallbackDetail}）</span> : null}
        </p>
      </div>

    </section>
  )
}
