import { useCallback, useRef, useState, type Ref } from 'react'
import { LoaderCircle, Pause, Play, RotateCcw } from 'lucide-react'
import type { PresenterAsset } from '../../features/demo/demoPresenter'
import { DIGITAL_HUMAN_ASPECT } from '../../features/demo/useRoutinePresenter'
import { VIDEO_FAILURE_TEXT, videoDiagnosticsRows } from '../../features/diagnostics/videoDiagnostics'
import { WUQINXI_RELAXATION_CUE, WUQINXI_RELAXATION_START } from '../../features/routines/playback'
import { chapterDisplayName, formatClock } from '../../features/routines/scope'
import { cn } from '../../lib/cn'
import type { RoutineRuntime } from '../../pages/Routines/useRoutineRuntime'
import { DiagnosticsDetails } from '../diagnostics/DiagnosticsDetails'
import { ROUTINE_ACCENT } from '../routines/routineTheme'
import { DigitalHumanMedia, type DigitalMediaStatus } from './DigitalHumanMedia'

/** A separate player lets users preview the move while the training player stays at the assessment cursor. */
function PreparationPreview({ media, start, end, mediaEnd, rate }: { media: PresenterAsset; start: number; end: number; mediaEnd: number; rate: number }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<DigitalMediaStatus>('loading')
  const getPosition = useCallback(() => start, [start])
  const onFailure = useCallback(() => setStatus('loading'), [])

  return (
    <div className="routine-preparation-preview absolute inset-0" data-ready={status === 'ready'}>
      <DigitalHumanMedia
        media={media}
        videoRef={videoRef}
        getPosition={getPosition}
        onStatus={setStatus}
        onFailure={onFailure}
        playing
        rate={rate}
        playableEnd={mediaEnd}
        previewLoop={{ start, end }}
        visible={status === 'ready'}
        testId="routine-preparation-preview"
      />
    </div>
  )
}

export function DemoStage({ runtime, mediaRef }: { runtime: RoutineRuntime; mediaRef: Ref<HTMLDivElement> }) {
  const { program, chapter, stageStatus, stageTime, relaxation, presenter, courseSnapshot } = runtime
  const paused = courseSnapshot.state === 'PAUSED'
  const playing = runtime.stagePlaying && stageStatus === 'ready'
  const previewEnd = Math.min(chapter.endSeconds, runtime.mediaEnd)
  const previewing = stageStatus === 'ready' && !relaxation && courseSnapshot.state === 'PREPARING'
    && runtime.sessionStatus === 'active' && (runtime.cameraMode === 'live' || runtime.cameraMode === 'demo')
    && previewEnd > chapter.startSeconds
  const accent = ROUTINE_ACCENT[program.accent]
  const chapterLength = chapter.endSeconds - chapter.startSeconds
  const chapterElapsed = Math.min(chapterLength, Math.max(0, stageTime - chapter.startSeconds))
  const guidanceRemaining = Math.max(0, runtime.step.endSeconds - stageTime)

  return (
    <section
      className="imm-panel"
      aria-labelledby="routine-stage-title"
      data-testid="routine-stage"
      data-stage-status={stageStatus}
      data-stage-playing={playing}
      data-stage-chapter={chapter.id}
      data-presenter={relaxation ? 'relaxation' : stageStatus === 'ready' ? 'digital-human' : 'unavailable'}
    >
      <div className="imm-panel-head">
        <h2 id="routine-stage-title" className="imm-chip">
          <i className="size-2 rounded-full bg-violet-300" aria-hidden="true" />
          {relaxation ? '收势放松' : '数字人示范'}
        </h2>
        <span className={cn('imm-chip max-w-[44%] truncate', accent.chip)} data-testid="routine-stage-chapter">{chapterDisplayName(chapter)}</span>
        <span className="imm-chip ml-auto shrink-0" data-testid="routine-stage-playback" data-pace={playing && runtime.pace ? runtime.pace.state : 'steady'}>
          {playing ? <Play size={13} fill="currentColor" aria-hidden="true" /> : <Pause size={13} fill="currentColor" aria-hidden="true" />}
          {playing && runtime.pace ? (
            // 示范等你：视频倍速跟着用户走
            <span className="tabular-nums">{runtime.pace.state === 'waiting' ? '示范在等你' : '示范跟上你'} · {(runtime.pace.rate * runtime.playbackRate).toFixed(1)}×</span>
          ) : runtime.gentleDay && (playing || previewing) ? (
            <span className="tabular-nums" data-testid="gentle-day">今天轻一点 · {runtime.playbackRate}×</span>
          ) : (
            <span className="imm-hide-sm">{playing ? '进行中' : paused ? '已暂停' : '课程示范'}</span>
          )}
        </span>
      </div>
      <div ref={mediaRef} className="imm-demo-media imm-demo-transparent" style={{ aspectRatio: DIGITAL_HUMAN_ASPECT }} data-testid="routine-stage-media">
        {!relaxation && presenter.media ? (
          <DigitalHumanMedia
            key={presenter.attempt + ':' + presenter.media.src}
            media={presenter.media}
            videoRef={runtime.stageRef}
            getPosition={runtime.getStagePosition}
            onStatus={runtime.onMediaStatus}
            onFailure={runtime.onMediaFailure}
            playing={runtime.stagePlaying}
            rate={runtime.playbackRate}
            playableEnd={runtime.mediaEnd}
            visible={stageStatus === 'ready'}
            testId="routine-stage-video"
          />
        ) : null}
        {previewing && presenter.media ? (
          <PreparationPreview key={presenter.media.src} media={presenter.media} start={chapter.startSeconds} end={previewEnd} mediaEnd={runtime.mediaEnd} rate={runtime.gentleDay ? runtime.playbackRate : 1} />
        ) : null}
        {relaxation ? (
          <div className="imm-relaxation" data-testid="routine-relaxation" data-relaxation-start={WUQINXI_RELAXATION_START}>
            <div className={cn('imm-relaxation-ring', playing && 'imm-relaxation-playing')} aria-hidden="true"><span /></div>
            <h3 className="text-lg font-semibold text-white sm:text-2xl">收势放松</h3>
            <p className="max-w-[26ch] text-sm leading-relaxed text-slate-200">{WUQINXI_RELAXATION_CUE}</p>
            <p className="text-xs text-slate-300">自主练习 · 剩余 <b className="tabular-nums text-white" data-testid="relaxation-remaining">{formatClock(Math.ceil(guidanceRemaining))}</b></p>
          </div>
        ) : null}
        {stageStatus === 'loading' ? (
          <div className="imm-digital-unavailable" role="status" data-testid="routine-stage-loading">
            <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <p>正在准备数字人示范</p>
          </div>
        ) : null}
        {stageStatus === 'error' ? (
          <div className="imm-digital-unavailable" role="alert" data-testid="routine-stage-error" data-video-failure={runtime.stageDiagnostics?.category ?? 'pending'}>
            <strong>数字人示范暂时无法播放</strong>
            <p>当前进度已保留，重新加载后可继续。</p>
            <button type="button" onClick={runtime.reloadStage} className="primary-button mt-1 inline-flex items-center gap-1.5"><RotateCcw size={15} aria-hidden="true" />重新加载</button>
            {runtime.stageDiagnostics ? (
              <>
                <p>{VIDEO_FAILURE_TEXT[runtime.stageDiagnostics.category].reason}</p>
                <DiagnosticsDetails title="FormPilot 视频诊断" rows={videoDiagnosticsRows(runtime.stageDiagnostics)} testId="routine-stage-diagnostics" />
              </>
            ) : null}
          </div>
        ) : null}
        {stageStatus === 'ready' && courseSnapshot.state === 'COUNTDOWN' ? (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/45" data-testid="routine-countdown">
            <p className="routine-stage-overlay-pill">即将开始</p>
          </div>
        ) : null}
        {stageStatus === 'ready' && paused && !relaxation ? (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/45" data-testid="routine-stage-paused">
            <p className="routine-stage-overlay-pill">
              <Pause size={22} aria-hidden="true" />{runtime.sessionStatus === 'paused' ? '示范已暂停' : '已自动暂停，回到画面后继续'}
            </p>
          </div>
        ) : null}
      </div>
      <div className="imm-guidance imm-caption" data-testid="routine-stage-caption">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline justify-between gap-3">
            <b className="routine-caption-title min-w-0 truncate text-white">{chapter.kind === 'form' ? chapter.name : chapter.label}</b>
            <span className="routine-caption-time imm-hide-sm shrink-0 tabular-nums text-slate-400">{formatClock(chapterElapsed)} / {formatClock(chapterLength)}</span>
          </div>
          <p className="routine-caption-cue text-pretty text-slate-200" title={chapter.cue}>{relaxation ? '按文字或语音引导完成收势' : chapter.cue}</p>
          <div className="imm-hide-sm mt-2 flex min-w-0 items-center" aria-hidden="true">
            <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
              <div className={cn('h-full rounded-full', accent.fill)} style={{ width: (chapterLength > 0 ? chapterElapsed / chapterLength * 100 : 0) + '%' }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
