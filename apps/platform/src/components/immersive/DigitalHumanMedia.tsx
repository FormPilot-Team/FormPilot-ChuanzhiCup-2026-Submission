import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { ResolvedDemo } from '../../features/demo/demoPresenter'
import { ALIGNMENT_TOLERANCE_SECONDS } from '../../features/demo/demoPresenter'
import { applySplitAlpha, followPresenterClock } from '../../features/demo/presenterPlayback'

interface Props {
  demo: ResolvedDemo
  masterRef: RefObject<HTMLVideoElement | null>
  durationSeconds: number
  onReady: (src: string | null) => void
  onFailure: (src: string) => void
  visible: boolean
}

/** Only the selected routine's media is mounted. RGB+mask MP4 is composited locally into an alpha canvas. */
export function DigitalHumanMedia({ demo, masterRef, durationSeconds, onReady, onFailure, visible }: Props) {
  const displayRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const split = demo.transparency?.mode === 'split-alpha'

  useEffect(() => {
    const master = masterRef.current, display = displayRef.current, canvas = canvasRef.current
    if (!master || !display) return
    let disposed = false, frameId: number | undefined, raf = 0, presented = false, shown = false, failed = false, lastDrawnTime = -1
    let lastDecodedAt = performance.now()
    const source = demo.src
    const maskCanvas = document.createElement('canvas')
    const maskContext = maskCanvas.getContext('2d', { willReadFrequently: true })
    const outputContext = canvas?.getContext('2d', { willReadFrequently: true })
    const fail = () => {
      if (disposed || failed) return
      failed = true
      display.pause()
      onFailure(source)
    }
    const hide = () => {
      if (disposed || !shown) return
      shown = false
      onReady(null)
    }
    const synchronize = () => {
      if (disposed || failed) return
      try { followPresenterClock(master, display, master.paused || master.seeking, fail) } catch { fail() }
    }
    const draw = (decodedTime = display.currentTime) => {
      if (disposed || failed || display.readyState < 2 || display.seeking || Math.abs(decodedTime - master.currentTime) > 0.2) return
      if (decodedTime === lastDrawnTime && presented) return
      lastDrawnTime = decodedTime
      try {
        if (split) {
          if (!canvas || !outputContext || !maskContext || display.videoWidth % 2) { fail(); return }
          const sourceWidth = display.videoWidth / 2, sourceHeight = display.videoHeight
          const width = Math.min(sourceWidth, 960), height = Math.max(1, Math.round(sourceHeight * width / sourceWidth))
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = maskCanvas.width = width
            canvas.height = maskCanvas.height = height
          }
          const alphaX = demo.transparency?.alphaSide === 'left' ? 0 : sourceWidth
          const colorX = alphaX === 0 ? sourceWidth : 0
          outputContext.drawImage(display, colorX, 0, sourceWidth, sourceHeight, 0, 0, width, height)
          maskContext.drawImage(display, alphaX, 0, sourceWidth, sourceHeight, 0, 0, width, height)
          const color = outputContext.getImageData(0, 0, width, height)
          applySplitAlpha(color.data, maskContext.getImageData(0, 0, width, height).data, demo.transparency?.invertAlpha)
          outputContext.putImageData(color, 0, 0)
        }
        lastDecodedAt = performance.now()
        presented = true
        if (!shown) { shown = true; onReady(source) }
      } catch { fail() }
    }
    let lastFrameNumber = -1
    const loop = (_now?: number, frame?: VideoFrameCallbackMetadata) => {
      const frameNumber = display.getVideoPlaybackQuality().totalVideoFrames
      if (frame || frameNumber !== lastFrameNumber) { draw(frame?.mediaTime); lastFrameNumber = frameNumber }
      if (disposed || failed) return
      if ('requestVideoFrameCallback' in display) frameId = display.requestVideoFrameCallback(loop)
      else raf = requestAnimationFrame(loop)
    }
    const metadata = () => {
      if (disposed || failed) return
      if (!Number.isFinite(display.duration) || Math.abs(display.duration - durationSeconds) > ALIGNMENT_TOLERANCE_SECONDS || display.videoWidth !== demo.width || display.videoHeight !== demo.height) { fail(); return }
      synchronize()
    }
    const loaded = () => { metadata(); draw() }
    const seeked = () => { lastDrawnTime = -1; draw() }
    let masterFrameId: number | undefined
    const checkClock = () => {
      if (disposed || failed) return
      synchronize()
      if ('requestVideoFrameCallback' in master) masterFrameId = master.requestVideoFrameCallback(checkClock)
    }
    // Monitor actual decoded frames. Seeking currentTime alone is not evidence that the decoder advanced.
    const health = window.setInterval(() => {
      if (disposed || failed) return
      if (master.paused || master.ended || master.seeking || master.readyState < 3) {
        lastDecodedAt = performance.now()
        return
      }
      const elapsed = performance.now() - lastDecodedAt
      if (display.seeking || display.readyState < 2 || elapsed > 600) hide()
      if (presented && elapsed > 4000) fail()
    }, 250)
    const syncEvents = ['play', 'pause', 'seeking', 'seeked', 'ratechange', 'timeupdate', 'ended', 'waiting', 'playing'] as const
    syncEvents.forEach((event) => master.addEventListener(event, synchronize))
    display.addEventListener('loadedmetadata', metadata)
    display.addEventListener('loadeddata', loaded)
    display.addEventListener('seeked', seeked)
    display.addEventListener('seeking', hide)
    display.addEventListener('waiting', hide)
    display.addEventListener('error', fail)
    const timeout = window.setTimeout(() => { if (!presented) fail() }, 12_000)
    // StrictMode replays effects on the same DOM node after the cleanup unloads it.
    if (display.getAttribute('src') !== source) {
      display.setAttribute('src', source)
      display.load()
    }
    if (display.readyState >= 1) metadata()
    loop()
    checkClock()
    return () => {
      disposed = true
      onReady(null)
      window.clearTimeout(timeout)
      window.clearInterval(health)
      syncEvents.forEach((event) => master.removeEventListener(event, synchronize))
      display.removeEventListener('loadedmetadata', metadata)
      display.removeEventListener('loadeddata', loaded)
      display.removeEventListener('seeked', seeked)
      display.removeEventListener('seeking', hide)
      display.removeEventListener('waiting', hide)
      display.removeEventListener('error', fail)
      display.pause()
      if (frameId !== undefined) display.cancelVideoFrameCallback(frameId)
      if (masterFrameId !== undefined) master.cancelVideoFrameCallback(masterFrameId)
      cancelAnimationFrame(raf)
      display.removeAttribute('src')
      display.load()
    }
  }, [demo.src, demo.width, demo.height, demo.transparency, durationSeconds, masterRef, onFailure, onReady, split])

  return (
    <div className="imm-digital-human-layer" style={{ opacity: visible ? 1 : 0 }} data-testid="routine-digital-layer" aria-hidden="true">
      <video ref={displayRef} src={demo.src} className={split ? 'imm-digital-source' : 'imm-digital-picture'} muted playsInline preload="auto" data-testid="routine-digital-video" />
      {split ? <canvas ref={canvasRef} className="imm-digital-picture" data-testid="routine-digital-canvas" /> : null}
    </div>
  )
}
