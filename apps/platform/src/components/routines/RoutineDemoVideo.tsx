import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import type { RoutineProgram } from '../../features/routines/types'
import { useRoutinePresenter } from '../../features/demo/useRoutinePresenter'
import { formatClock } from '../../features/routines/scope'
import { DigitalHumanMedia } from '../immersive/DigitalHumanMedia'

const LegacyModelDemo = lazy(() => import('../immersive/LegacyModelDemo'))

export interface DemoRequest {
  /** Changes each time a chapter is selected, so the same section can be replayed. */
  token: number
  startSeconds: number
  label: string
}

type DemoState = 'poster' | 'loading' | 'playing' | 'paused' | 'error'

interface Props {
  program: RoutineProgram
  request: DemoRequest | null
  onPlayFull: () => void
  onActiveChapterChange?: (chapterId: string) => void
}

/** The detail-page demonstration uses the routine video only as a hidden playback clock. */
export function RoutineDemoVideo({ program, request, onPlayFull, onActiveChapterChange }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<DemoState>('poster')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(program.video.durationSeconds)
  const [readySource, setReadySource] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const activeChapter = program.chapters.find((chapter) => currentTime >= chapter.startSeconds && currentTime < chapter.endSeconds)
    ?? program.chapters[program.chapters.length - 1]
  const presenter = useRoutinePresenter(program, activeChapter.id, currentTime, true)
  const reportMediaFailure = presenter.onMediaFailure
  const onDigitalReady = useCallback((src: string | null) => setReadySource(src), [])
  const onDigitalFailure = useCallback((src: string) => {
    setReadySource(null)
    reportMediaFailure(src)
  }, [reportMediaFailure])

  useEffect(() => {
    if (state === 'playing' || state === 'paused') onActiveChapterChange?.(activeChapter.id)
  }, [activeChapter.id, onActiveChapterChange, state])

  useEffect(() => {
    if (!request) return
    const video = videoRef.current
    if (!video) return
    let cancelled = false
    setState('loading')
    const playFromRequest = () => {
      if (cancelled) return
      try { video.currentTime = request.startSeconds } catch { /* Metadata may not be ready yet. */ }
      void video.play().catch(() => { if (!cancelled) setState('paused') })
    }
    if (video.readyState >= 1) playFromRequest()
    else {
      video.addEventListener('loadedmetadata', playFromRequest, { once: true })
      video.load()
    }
    return () => {
      cancelled = true
      video.removeEventListener('loadedmetadata', playFromRequest)
    }
  }, [request])

  const play = () => {
    const video = videoRef.current
    if (!video) return
    setState('loading')
    void video.play().catch(() => setState('paused'))
  }

  const togglePlayback = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) play()
    else video.pause()
  }

  const seek = (value: number) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = value
    setCurrentTime(value)
  }

  const canStart = presenter.catalogStatus === 'ready'
  const loadingCatalog = presenter.catalogStatus === 'loading'
  const avatarPlaying = state === 'playing' || state === 'paused'
  const digitalVisible = avatarPlaying && presenter.demo.presenter === 'digital-human' && readySource === presenter.demo.src
  const unavailable = state !== 'poster' && state !== 'error' && presenter.demo.presenter === 'real'
  const preparingAvatar = avatarPlaying && presenter.demo.presenter === 'digital-human' && !digitalVisible
  const caption = state === 'poster'
    ? '点击播放数字人示范，不会开启摄像头'
    : state === 'error'
      ? '数字人示范暂时无法播放'
      : `正在播放：${request?.label ?? activeChapter.name}`

  return (
    <figure
      className="min-w-0"
      data-testid="routine-demo"
      data-presenter={digitalVisible ? 'digital-human' : unavailable ? 'unavailable' : 'poster'}
      data-renderer={presenter.demo.renderer ?? 'video'}
      data-chapter={activeChapter.id}
    >
      <div className="imm-demo-media imm-demo-transparent" style={{ aspectRatio: String(presenter.demo.contentAspect || 1200 / 1080) }}>
        <video
          ref={videoRef}
          src={program.video.src}
          className="pointer-events-none absolute left-0 top-0 size-px opacity-0"
          preload="none"
          playsInline
          muted={muted}
          aria-hidden="true"
          tabIndex={-1}
          onLoadedMetadata={(event) => {
            const nextDuration = event.currentTarget.duration
            if (Number.isFinite(nextDuration) && nextDuration > 0) setDuration(nextDuration)
          }}
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onPlaying={() => setState('playing')}
          onPause={() => setState((current) => current === 'poster' || current === 'error' ? current : 'paused')}
          onEnded={() => setState('paused')}
          onError={() => setState('error')}
          data-testid="routine-demo-video"
        />

        {state === 'poster' && presenter.digitalPosterSrc ? (
          <img src={presenter.digitalPosterSrc} alt="" className="size-full object-contain" data-testid="routine-demo-poster" />
        ) : null}

        {avatarPlaying && presenter.demo.presenter === 'digital-human' && presenter.demo.renderer === 'legacy-model' ? (
          <Suspense fallback={null}><LegacyModelDemo demo={presenter.demo} masterRef={videoRef} durationSeconds={program.video.durationSeconds} alignedTo={program.video.src} onReady={onDigitalReady} onFailure={onDigitalFailure} visible={digitalVisible} /></Suspense>
        ) : null}
        {avatarPlaying && presenter.demo.presenter === 'digital-human' && presenter.demo.renderer !== 'legacy-model' ? (
          <DigitalHumanMedia demo={presenter.demo} masterRef={videoRef} durationSeconds={program.video.durationSeconds} onReady={onDigitalReady} onFailure={onDigitalFailure} visible={digitalVisible} />
        ) : null}

        {state === 'poster' ? (
          <button
            type="button"
            onClick={onPlayFull}
            disabled={!canStart}
            className="absolute inset-0 grid place-items-center bg-slate-950/15 text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 disabled:cursor-wait"
            data-testid="routine-demo-play"
          >
            <span className="inline-flex items-center gap-2 rounded-full bg-white/95 px-5 py-2.5 text-sm font-bold text-slate-900 shadow-lg">
              {loadingCatalog ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
              {loadingCatalog ? '正在准备数字人示范' : canStart ? '播放数字人示范' : '数字人示范暂不可用'}
            </span>
          </button>
        ) : null}

        {state !== 'poster' && (loadingCatalog || unavailable || preparingAvatar) ? (
          <div className="imm-digital-unavailable" role="status" data-testid="routine-demo-unavailable">
            <strong>{loadingCatalog || preparingAvatar ? '正在准备数字人示范' : '本段数字人示范暂不可用'}</strong>
            <p>{loadingCatalog ? '正在检查本套功法的数字人素材。' : preparingAvatar ? '正在载入数字人画面。' : presenter.demo.fallbackDetail ?? (presenter.demo.fallback === 'media_error' ? '数字人素材暂时无法播放。' : presenter.catalogStatus === 'invalid' ? '数字人配置未通过校验。' : presenter.catalogStatus === 'unavailable' ? '暂时无法读取数字人配置。' : '当前章节没有可用的数字人画面。')}</p>
          </div>
        ) : null}

        {state === 'error' ? (
          <div className="imm-digital-unavailable" role="alert" data-testid="routine-demo-error">
            <strong>数字人示范暂时无法播放</strong>
            <p>课程时间轴暂时无法读取，可以重新播放或稍后重试。</p>
          </div>
        ) : null}

        {state !== 'poster' ? (
          <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent px-3 pb-2 pt-8 text-white sm:px-4" data-testid="routine-demo-controls">
            <label className="sr-only" htmlFor="routine-demo-progress">示范进度</label>
            <input
              id="routine-demo-progress"
              type="range"
              min={0}
              max={duration || program.video.durationSeconds}
              step={0.1}
              value={Math.min(currentTime, duration || program.video.durationSeconds)}
              onChange={(event) => seek(Number(event.currentTarget.value))}
              className="h-1.5 w-full cursor-pointer accent-lime-300"
              data-testid="routine-demo-progress"
            />
            <div className="mt-1.5 flex items-center gap-3 text-xs">
              <button type="button" onClick={togglePlayback} aria-label={state === 'playing' ? '暂停示范' : '继续示范'} className="rounded-full p-1.5 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="routine-demo-toggle">
                {state === 'playing' ? <Pause size={16} aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
              </button>
              <span className="tabular-nums" data-testid="routine-demo-time">{formatClock(currentTime)} / {formatClock(duration)}</span>
              <span className="min-w-0 flex-1 truncate text-right" data-testid="routine-demo-current-chapter">{activeChapter.name}</span>
              <button type="button" onClick={() => { const nextMuted = !muted; setMuted(nextMuted); if (videoRef.current) videoRef.current.muted = nextMuted }} aria-label={muted ? '开启示范原声' : '关闭示范原声'} className="rounded-full p-1.5 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="routine-demo-mute">
                {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <figcaption className="mt-2 text-xs text-slate-500" data-testid="routine-demo-caption">数字人示范 · {caption}</figcaption>
    </figure>
  )
}
