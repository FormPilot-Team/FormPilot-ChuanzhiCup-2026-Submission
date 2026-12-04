import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, Pause, Play, RotateCcw } from 'lucide-react'
import { DIGITAL_HUMAN_ASPECT, useRoutinePresenter } from '../../features/demo/useRoutinePresenter'
import { demonstrationEnd } from '../../features/routines/playback'
import { chapterAt, formatClock } from '../../features/routines/scope'
import type { RoutineProgram } from '../../features/routines/types'
import { DigitalHumanMedia, type DigitalMediaStatus } from '../immersive/DigitalHumanMedia'

export interface DemoRequest {
  /** Changes each time a chapter is selected, so the same section can be replayed. */
  token: number
  startSeconds: number
  label: string
}

interface Props {
  program: RoutineProgram
  request: DemoRequest | null
  onPlayFull: () => void
  onActiveChapterChange?: (chapterId: string) => void
}

/** Watch the same digital-human formats as training, without opening the camera. */
export function RoutineDemoVideo({ program, request, onPlayFull, onActiveChapterChange }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const positionRef = useRef(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [mediaStatus, setMediaStatus] = useState<DigitalMediaStatus>('loading')
  const [playing, setPlaying] = useState(false)
  const presenter = useRoutinePresenter(program)
  const end = demonstrationEnd(program)
  const activeChapter = chapterAt(program, currentTime)
  const visible = request !== null && presenter.status === 'ready' && mediaStatus === 'ready'
  const getPosition = useCallback(() => positionRef.current, [])

  const seek = useCallback((seconds: number) => {
    const target = Math.min(end - 0.04, Math.max(0, seconds))
    positionRef.current = target
    setCurrentTime(target)
    const video = videoRef.current
    if (video && video.readyState >= HTMLMediaElement.HAVE_METADATA && Math.abs(video.currentTime - target) > 0.001) {
      setMediaStatus('loading')
      video.currentTime = target
    }
  }, [end])

  useEffect(() => {
    if (!request) return
    seek(request.startSeconds)
    setPlaying(true)
  }, [request, seek])

  useEffect(() => {
    if (request) onActiveChapterChange?.(activeChapter.id)
  }, [activeChapter.id, onActiveChapterChange, request])

  useEffect(() => {
    if (!playing || !visible) return
    let animationId: number
    let lastUpdateAt = 0
    const tick = (now: number) => {
      const video = videoRef.current
      if (video && !video.seeking && !document.hidden) {
        if (video.currentTime >= end || video.ended && Math.abs(video.currentTime - end) <= 0.12) {
          video.pause()
          positionRef.current = end
          setCurrentTime(end)
          setPlaying(false)
          return
        }
        positionRef.current = Math.max(positionRef.current, video.currentTime)
        if (now - lastUpdateAt > 100) {
          lastUpdateAt = now
          setCurrentTime(positionRef.current)
        }
      }
      animationId = requestAnimationFrame(tick)
    }
    animationId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(animationId)
  }, [end, playing, visible])

  const toggle = () => {
    if (!playing && positionRef.current >= end) seek(0)
    if (playing) videoRef.current?.pause()
    setPlaying(!playing)
  }
  const retry = () => {
    setMediaStatus('loading')
    presenter.reload()
  }

  return (
    <figure className="min-w-0" data-testid="routine-demo" data-presenter={visible ? 'digital-human' : request ? 'unavailable' : 'poster'} data-chapter={activeChapter.id}>
      <div className="imm-demo-media imm-demo-transparent" style={{ aspectRatio: DIGITAL_HUMAN_ASPECT }}>
        {presenter.digitalPosterSrc && !request ? (
          <img src={presenter.digitalPosterSrc} alt="" className="size-full object-contain" data-testid="routine-demo-poster" />
        ) : null}
        {request && presenter.media ? (
          <DigitalHumanMedia
            key={presenter.attempt + ':' + presenter.media.src}
            media={presenter.media}
            videoRef={videoRef}
            getPosition={getPosition}
            onStatus={setMediaStatus}
            onFailure={presenter.onMediaFailure}
            playing={playing}
            playableEnd={end}
            visible={visible}
            testId="routine-demo-video"
          />
        ) : null}
        {!request && presenter.status === 'ready' ? (
          <button
            type="button"
            onClick={onPlayFull}
            className="absolute inset-0 grid place-items-center bg-slate-950/15 text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
            data-testid="routine-demo-play"
          >
            <span className="inline-flex items-center gap-2 rounded-full bg-white/95 px-5 py-2.5 text-sm font-bold text-slate-900 shadow-lg">
              <Play size={16} fill="currentColor" aria-hidden="true" /> 播放数字人示范
            </span>
          </button>
        ) : null}
        {presenter.status === 'loading' || (request && presenter.status === 'ready' && !visible) ? (
          <div className="imm-digital-unavailable" role="status" data-testid="routine-demo-loading">
            <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <p>正在准备数字人示范</p>
          </div>
        ) : null}
        {presenter.status === 'error' ? (
          <div className="imm-digital-unavailable" role="alert" data-testid="routine-demo-error">
            <strong>数字人示范暂时无法播放</strong>
            <button type="button" onClick={retry} className="primary-button inline-flex items-center gap-1.5"><RotateCcw size={15} aria-hidden="true" />重新加载</button>
          </div>
        ) : null}
        {request && presenter.status !== 'error' ? (
          <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent px-3 pb-2 pt-8 text-white sm:px-4" data-testid="routine-demo-controls">
            <input
              type="range"
              aria-label="示范进度"
              min={0}
              max={end}
              step="any"
              value={currentTime}
              onChange={(event) => seek(event.currentTarget.valueAsNumber)}
              className="h-1.5 w-full cursor-pointer accent-lime-300"
              data-testid="routine-demo-progress"
            />
            <div className="mt-1.5 flex items-center gap-3 text-xs">
              <button type="button" onClick={toggle} aria-label={playing ? '暂停示范' : '继续示范'} className="rounded-full p-1.5 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="routine-demo-toggle">
                {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} fill="currentColor" aria-hidden="true" />}
              </button>
              <span className="tabular-nums" data-testid="routine-demo-time">{formatClock(currentTime)} / {formatClock(end)}</span>
              <span className="min-w-0 flex-1 truncate text-right" data-testid="routine-demo-current-chapter">{activeChapter.name}</span>
            </div>
          </div>
        ) : null}
      </div>
      <figcaption className="mt-2 text-xs text-slate-500" data-testid="routine-demo-caption">
        {program.id === 'wuqinxi' ? '收势放松引导在跟练中提供，播放示范无需开启摄像头。' : '播放示范无需开启摄像头。'}
      </figcaption>
    </figure>
  )
}
