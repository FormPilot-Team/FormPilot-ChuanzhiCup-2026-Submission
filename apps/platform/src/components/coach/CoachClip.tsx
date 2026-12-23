import { useCallback, useEffect, useRef, useState } from 'react'
import { COACH_CLIPS, type CoachClipName, type CoachShow } from '../../features/coach/clips'
import { detectCoachMode, type CoachMode } from '../../features/demo/digitalHuman/coachMode'
import { createPackedAlphaCompositor } from '../../features/demo/digitalHuman/packedAlphaCompositor'
import { cn } from '../../lib/cn'

const BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/coach/clips/`
const FADE_MS = 300
/** A film that has not begun by then is shown as a picture. */
const PATIENCE_MS = 6000

const film = (clip: CoachClipName, mode: CoachMode) => `${BASE}${clip}.${mode === 'packed' ? 'mp4' : 'webm'}`

interface Layer extends CoachShow { id: number }

/** One film. It says when its first picture is there, so the one before it can fade out. */
function Film({ show, on, mode, onReady }: { show: Layer; on: boolean; mode: CoachMode; onReady: (id: number) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [still, setStill] = useState(mode === 'mp4')
  const { id, clip, mirrored } = show
  const { hold } = COACH_CLIPS[clip]

  useEffect(() => {
    const video = videoRef.current
    if (still) { onReady(id); return }
    if (!video) return
    const canvas = canvasRef.current
    const compositor = canvas ? createPackedAlphaCompositor(video, canvas) : undefined
    if (canvas && !compositor) { setStill(true); return }
    const giveUp = () => setStill(true)
    const patience = window.setTimeout(giveUp, PATIENCE_MS)
    const ready = () => { window.clearTimeout(patience); void video.play().catch(() => undefined); onReady(id) }
    // While a position is held only the held part repeats.
    const again = () => { video.currentTime = hold ?? 0; void video.play().catch(() => undefined) }
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) ready()
    else video.addEventListener('loadeddata', ready, { once: true })
    video.addEventListener('ended', again)
    video.addEventListener('error', giveUp)
    return () => {
      window.clearTimeout(patience)
      video.removeEventListener('loadeddata', ready)
      video.removeEventListener('ended', again)
      video.removeEventListener('error', giveUp)
      compositor?.dispose()
    }
  }, [hold, id, onReady, still])

  return (
    <span className="coach-film" data-on={on} data-clip={clip} data-mirrored={mirrored || undefined}>
      {still ? <img src={`${BASE}${clip}.webp`} alt="" /> : (
        <>
          <video ref={videoRef} src={film(clip, mode)} muted playsInline preload="auto" loop={hold === undefined} disablePictureInPicture tabIndex={-1} data-hidden={mode === 'packed' || undefined} />
          {mode === 'packed' ? <canvas ref={canvasRef} width={720} height={800} /> : null}
        </>
      )}
    </span>
  )
}

/** Our digital human coach from head to foot. A new movement fades in once its first picture is there; at most two films are open. */
export function CoachClip({ clip, mirrored = false, label, className, testId }: CoachShow & { label: string; className?: string; testId?: string }) {
  const [mode] = useState(() => detectCoachMode())
  const [layers, setLayers] = useState<Layer[]>([{ id: 0, clip, mirrored }])
  const [active, setActive] = useState(-1)
  const newest = layers[layers.length - 1]
  if (newest.clip !== clip || (newest.mirrored ?? false) !== mirrored) setLayers([...layers.filter((layer) => layer.id === active), { id: newest.id + 1, clip, mirrored }])
  const ready = useCallback((id: number) => setActive((now) => Math.max(now, id)), [])
  useEffect(() => {
    if (active < 0) return
    const timer = window.setTimeout(() => setLayers((all) => (all[0].id < active ? all.filter((layer) => layer.id >= active) : all)), FADE_MS + 60)
    return () => window.clearTimeout(timer)
  }, [active])
  // The other films are fetched ahead, so a change is not kept waiting.
  const started = active >= 0
  useEffect(() => {
    if (!started || mode === 'mp4') return
    const control = new AbortController()
    void (async () => { for (const name of Object.keys(COACH_CLIPS) as CoachClipName[]) await fetch(film(name, mode), { signal: control.signal }).then((answer) => answer.blob()) })().catch(() => undefined)
    return () => control.abort()
  }, [mode, started])

  return (
    <div role="img" aria-label={label} className={cn('coach-clip', className)} data-clip={clip} data-testid={testId}>
      {layers.map((layer) => <Film key={layer.id} show={layer} on={layer.id === active} mode={mode} onReady={ready} />)}
    </div>
  )
}
