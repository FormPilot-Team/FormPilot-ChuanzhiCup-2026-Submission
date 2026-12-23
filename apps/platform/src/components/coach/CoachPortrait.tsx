import { useEffect, useRef, useState } from 'react'
import { ease, PoseFollower, type CoachPose, type HeadMove } from '../../features/coach/pose'
import { PortraitStage } from '../../features/coach/portraitStage'
import { cn } from '../../lib/cn'

const BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/coach/portrait/`

interface CoachPortraitProps {
  /** Asked for every picture: what the coach is doing now. */
  pose: (now: number) => CoachPose
  /** The movements in the order they will be shown; their pictures arrive in this order. */
  first?: readonly HeadMove[]
  label: string
  className?: string
  testId?: string
}

/** A blink every few seconds: 70 ms down, 120 ms up. */
class Blink {
  private at?: number
  lids(now: number): number {
    this.at ??= now + 1600
    const t = now - this.at
    if (t > 190) this.at = now + 2600 + Math.random() * 3200
    return t <= 0 || t > 190 ? 0 : t < 70 ? ease(t / 70) : 1 - ease((t - 70) / 120)
  }
}

/** Our digital human coach from the chest up, close enough to see how the neck moves. Without WebGL2 a still picture. */
export function CoachPortrait({ pose, first, label, className, testId }: CoachPortraitProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ pose, first })
  useEffect(() => { latest.current = { pose, first } })
  const [mode, setMode] = useState<'loading' | 'moving' | 'still'>('loading')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let stage: PortraitStage
    try { stage = new PortraitStage(canvas, BASE) } catch { setMode('still'); return }
    let raf = 0
    let gone = false
    const stop = () => { cancelAnimationFrame(raf); if (!gone) setMode('still') }
    const lost = (event: Event) => { event.preventDefault(); stop() }
    canvas.addEventListener('webglcontextlost', lost)
    const size = { width: 0, height: 0 }
    const fit = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      size.width = Math.round(canvas.clientWidth * ratio)
      size.height = Math.round(canvas.clientHeight * ratio)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(canvas)
    const follower = new PoseFollower()
    const blink = new Blink()
    const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let shown = false
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (!stage.ready || document.hidden) return
      const look = follower.follow(latest.current.pose(now), now)
      // A person never stands quite still: a hint of sway, and the eyes blink.
      stage.draw(quiet ? look : { ...look, blink: look.calm > 0.5 ? 0 : blink.lids(now), sway: 0.35 * Math.sin(now / 2300) + 0.2 * Math.sin(now / 1370) }, size.width, size.height)
      if (!shown) { shown = true; setMode('moving') }
    }
    raf = requestAnimationFrame(draw)
    stage.load(latest.current.first).catch(() => { if (!stage.ready) stop() })
    return () => {
      gone = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      stage.dispose()
    }
  }, [])

  return (
    <div role="img" aria-label={label} className={cn('coach-portrait', className)} data-mode={mode} data-testid={testId}>
      <canvas ref={canvasRef} aria-hidden="true" />
      {mode === 'still' ? <img src={`${BASE}poster.webp`} alt="" /> : null}
    </div>
  )
}
