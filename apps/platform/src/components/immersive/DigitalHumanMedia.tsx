import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { ResolvedDemo } from '../../features/demo/demoPresenter'
import { ALIGNMENT_TOLERANCE_SECONDS } from '../../features/demo/demoPresenter'
import { applySplitAlpha, followPresenterClock } from '../../features/demo/presenterPlayback'
import { createPackedAlphaCompositor, type PackedAlphaCompositor } from '../../features/demo/digitalHuman/packedAlphaCompositor'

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
  const packed = demo.transparency?.mode === 'stacked-alpha'

  useEffect(() => {
    const master = masterRef.current, display = displayRef.current, canvas = canvasRef.current
    if (!master || !display) return
    let disposed = false, frameId: number | undefined, raf = 0, presented = false, shown = false, failed = false, lastDrawnTime = -1
    let lastDecodedAt = performance.now()
    let compositor: PackedAlphaCompositor | undefined
    const source = demo.src
    const maskCanvas = document.createElement('canvas')
    const maskContext = split ? maskCanvas.getContext('2d', { willReadFrequently: true }) : null
    const outputContext = split ? canvas?.getContext('2d', { willReadFrequently: true }) : null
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
    const preparePackedAlpha = () => {
      if (!packed || compositor) return true
      if (!canvas) { fail(); return false }
      try { compositor = createPackedAlphaCompositor(display, canvas, { autoRender: false }) ?? undefined } catch { compositor = undefined }
      if (!compositor) { fail(); return false }
      return true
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
        } else if (packed) {
          if (!preparePackedAlpha()) return
          compositor?.draw()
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
      const durationTolerance = demo.mediaDurationToleranceSeconds ?? ALIGNMENT_TOLERANCE_SECONDS
      if (!Number.isFinite(display.duration) || Math.abs(display.duration - durationSeconds) > durationTolerance || display.videoWidth !== demo.width || display.videoHeight !== demo.height) { fail(); return }
      if (!preparePackedAlpha()) return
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
      compositor?.dispose()
      if (frameId !== undefined) display.cancelVideoFrameCallback(frameId)
      if (masterFrameId !== undefined) master.cancelVideoFrameCallback(masterFrameId)
      cancelAnimationFrame(raf)
      display.removeAttribute('src')
      display.load()
    }
  }, [demo.src, demo.width, demo.height, demo.transparency, demo.mediaDurationToleranceSeconds, durationSeconds, masterRef, onFailure, onReady, split, packed])

  const digitalMode = split ? 'split-alpha' : packed ? 'stacked-alpha' : demo.transparency?.mode ?? 'opaque'
  return (
    <div className="imm-digital-human-layer" style={{ opacity: visible ? 1 : 0 }} data-digital-mode={digitalMode} data-testid="routine-digital-layer" aria-hidden="true">
      <video ref={displayRef} src={demo.src} poster={demo.posterSrc} className={split || packed ? 'imm-digital-source' : 'imm-digital-picture'} muted playsInline preload="auto" data-testid="routine-digital-video" />
      {split || packed ? <canvas ref={canvasRef} width={demo.width} height={packed ? Math.floor(demo.height / 2) : demo.height} className="imm-digital-picture" data-testid="routine-digital-canvas" /> : null}
    </div>
  )
}
