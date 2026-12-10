import { useEffect, useRef, type RefObject } from 'react'
import type { PresenterAsset } from '../../features/demo/demoPresenter'
import { createPackedAlphaCompositor, type PackedAlphaCompositor } from '../../features/demo/digitalHuman/packedAlphaCompositor'

export type DigitalMediaStatus = 'loading' | 'ready'

interface Props {
  media: PresenterAsset
  videoRef: RefObject<HTMLVideoElement | null>
  getPosition: () => number
  onStatus: (status: DigitalMediaStatus) => void
  onFailure: (src: string) => void
  playing: boolean
  rate?: number
  playableEnd: number
  previewLoop?: { start: number; end: number }
  visible: boolean
  testId: string
}

const LOAD_TIMEOUT_MS = 12_000
const BUFFER_NOTICE_MS = 700
const STALL_TIMEOUT_MS = 8_000

/** The decoded demonstration itself supplies the time for every format. Packed Alpha draws the same frames to a canvas. */
export function DigitalHumanMedia({ media, videoRef, getPosition, onStatus, onFailure, playing, rate = 1, playableEnd, previewLoop, visible, testId }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const playingRef = useRef(playing)
  const updatePlaybackRef = useRef<() => void>(() => undefined)
  const packed = media.transparency?.mode === 'stacked-alpha'
  const previewStart = previewLoop?.start
  const previewEnd = previewLoop?.end

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const canvas = canvasRef.current
    let compositor: PackedAlphaCompositor | undefined
    let disposed = false
    let failed = false
    let metadataReady = false
    let hasFrame = false
    let status: DigitalMediaStatus = 'loading'
    let lastProgressAt = performance.now()
    let lastFrameTime = -1
    let frameId: number | undefined
    let animationId: number | undefined
    let playPending = false

    const report = (next: DigitalMediaStatus) => {
      if (disposed || failed || next === status) return
      status = next
      onStatus(next)
    }
    const fail = () => {
      if (disposed || failed) return
      report('loading')
      failed = true
      video.pause()
      onFailure(media.src)
    }
    const updatePlayback = () => {
      if (disposed || failed) return
      if (!playingRef.current || document.hidden) {
        video.pause()
        lastProgressAt = performance.now()
        return
      }
      if (!hasFrame || video.seeking || !video.paused || video.ended || playPending) return
      playPending = true
      lastProgressAt = performance.now()
      void video.play().catch((error: unknown) => {
        if (playingRef.current && !document.hidden
          && !(error instanceof DOMException && error.name === 'AbortError')) fail()
      }).finally(() => { playPending = false })
    }
    const draw = (frameTime = video.currentTime) => {
      if (disposed || failed || !metadataReady || video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
      if (frameTime !== lastFrameTime) {
        try { compositor?.draw() } catch { fail(); return }
        lastFrameTime = frameTime
        lastProgressAt = performance.now()
      }
      hasFrame = true
      report('ready')
      updatePlayback()
    }
    const metadata = () => {
      if (disposed || failed || metadataReady) return
      const tolerance = media.mediaDurationToleranceSeconds ?? 0.08
      const originalDuration = Math.abs(video.duration - media.durationSeconds) <= tolerance
      const trimmedDuration = playableEnd < media.durationSeconds && Math.abs(video.duration - playableEnd) <= tolerance
      if (!Number.isFinite(video.duration) || !(originalDuration || trimmedDuration)
        || video.videoWidth !== media.width || video.videoHeight !== media.height) { fail(); return }

      if (packed) {
        try {
          if (canvas) compositor = createPackedAlphaCompositor(video, canvas, { autoRender: false }) ?? undefined
        } catch { /* A missing or unusable WebGL context tries the ordinary MP4. */ }
        if (!compositor) { fail(); return }
      }
      metadataReady = true
      video.playbackRate = rate
      const position = Math.min(getPosition(), video.duration)
      if (Math.abs(video.currentTime - position) > 0.001) video.currentTime = position
      draw()
    }
    const seeking = () => {
      lastFrameTime = -1
      lastProgressAt = performance.now()
      report('loading')
    }
    const frameLoop = (_now?: number, frame?: VideoFrameCallbackMetadata) => {
      if (disposed || failed) return
      if (frame || video.currentTime !== lastFrameTime) draw(frame?.mediaTime)
      if ('requestVideoFrameCallback' in video) frameId = video.requestVideoFrameCallback(frameLoop)
      else animationId = requestAnimationFrame(frameLoop)
    }
    const drawnData = () => draw()
    const restartLoop = () => {
      if (previewStart === undefined || previewEnd === undefined || !playingRef.current || video.seeking || !metadataReady) return
      if (video.ended || video.currentTime >= previewEnd) video.currentTime = previewStart
    }
    const waiting = () => { if (!video.paused) report('loading') }
    const contextLost = (event: Event) => { event.preventDefault(); fail() }

    updatePlaybackRef.current = updatePlayback
    onStatus('loading')
    const dataEvents = ['loadeddata', 'canplay', 'seeked', 'playing'] as const
    dataEvents.forEach((name) => video.addEventListener(name, drawnData))
    video.addEventListener('loadedmetadata', metadata)
    video.addEventListener('seeking', seeking)
    if (previewStart !== undefined) {
      video.addEventListener('timeupdate', restartLoop)
      video.addEventListener('ended', restartLoop)
    }
    video.addEventListener('waiting', waiting)
    video.addEventListener('error', fail)
    canvas?.addEventListener('webglcontextlost', contextLost)
    document.addEventListener('visibilitychange', updatePlayback)
    const watchdog = window.setInterval(() => {
      if (failed || disposed) return
      if (document.hidden) { lastProgressAt = performance.now(); return }
      const idleMs = performance.now() - lastProgressAt
      if (!hasFrame || video.seeking) {
        if (idleMs > LOAD_TIMEOUT_MS) fail()
      } else if (playingRef.current && !video.ended) {
        if (idleMs > STALL_TIMEOUT_MS) fail()
        else if (idleMs > BUFFER_NOTICE_MS) report('loading')
      }
    }, 250)

    video.src = media.src
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) metadata()
    frameLoop()
    return () => {
      disposed = true
      window.clearInterval(watchdog)
      dataEvents.forEach((name) => video.removeEventListener(name, drawnData))
      video.removeEventListener('loadedmetadata', metadata)
      video.removeEventListener('seeking', seeking)
      video.removeEventListener('timeupdate', restartLoop)
      video.removeEventListener('ended', restartLoop)
      video.removeEventListener('waiting', waiting)
      video.removeEventListener('error', fail)
      canvas?.removeEventListener('webglcontextlost', contextLost)
      document.removeEventListener('visibilitychange', updatePlayback)
      if (frameId !== undefined) video.cancelVideoFrameCallback(frameId)
      if (animationId !== undefined) cancelAnimationFrame(animationId)
      compositor?.dispose()
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [getPosition, media, onFailure, onStatus, packed, playableEnd, previewEnd, previewStart, rate, videoRef])

  useEffect(() => {
    playingRef.current = playing
    updatePlaybackRef.current()
  }, [playing])

  const mode = media.transparency?.mode ?? 'opaque'
  return (
    <div className="imm-digital-human-layer" style={{ visibility: visible ? 'visible' : 'hidden' }} data-digital-mode={mode} data-testid={previewLoop ? 'routine-preparation-preview-layer' : 'routine-digital-layer'} aria-hidden="true">
      <video ref={videoRef} className={packed ? 'imm-digital-source' : 'imm-digital-picture'} muted playsInline preload="auto" tabIndex={-1} data-testid={testId} />
      {packed ? <canvas ref={canvasRef} width={media.width} height={media.height / 2} className="imm-digital-picture" data-testid={previewLoop ? 'routine-preparation-preview-canvas' : 'routine-digital-canvas'} /> : null}
    </div>
  )
}
