import { useEffect, useRef } from 'react'

interface RoutineCardParticlesProps {
  /** Whether this routine card is currently hovered (air cursor or mouse). */
  active: boolean
  /** Incremented when an air-click confirms on this card to trigger particle convergence toward the CTA. */
  burstNonce: number
  /** Accent particle color matching the routine poster theme. */
  accent: string
  /** Optional image element to extract the real digital-human silhouette contour from. */
  imageRef: React.RefObject<HTMLImageElement | null>
}

interface SilhouettePoint {
  x: number
  y: number
}

interface CardSpark {
  baseX: number
  baseY: number
  x: number
  y: number
  phase: number
  speed: number
  size: number
  offset: number
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** Samples boundary pixels of the digital-human PNG (same-origin) into normalized [0, 1] points. */
function extractSilhouettePoints(img: HTMLImageElement | null): SilhouettePoint[] {
  const fallback = (): SilhouettePoint[] => {
    const pts: SilhouettePoint[] = []
    for (let i = 0; i < 64; i += 1) {
      const t = (i / 64) * Math.PI * 2
      pts.push({ x: 0.5 + Math.cos(t) * 0.24, y: 0.52 + Math.sin(t) * 0.36 })
    }
    return pts
  }

  if (!img || !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
    return fallback()
  }

  try {
    const sw = 80
    const sh = 64
    const off = document.createElement('canvas')
    off.width = sw
    off.height = sh
    const octx = off.getContext('2d', { willReadFrequently: true })
    if (!octx) return fallback()
    octx.drawImage(img, 0, 0, sw, sh)
    const { data } = octx.getImageData(0, 0, sw, sh)

    // Detect silhouette against transparent OR uniform light background.
    const bgR = data[0]
    const bgG = data[1]
    const bgB = data[2]
    const bgA = data[3]
    const isSolid = (idx: number) => {
      const a = data[idx + 3]
      if (bgA < 20) return a > 40
      const dr = Math.abs(data[idx] - bgR)
      const dg = Math.abs(data[idx + 1] - bgG)
      const db = Math.abs(data[idx + 2] - bgB)
      return a > 40 && dr + dg + db > 42
    }

    const edges: SilhouettePoint[] = []
    for (let y = 1; y < sh - 1; y += 1) {
      for (let x = 1; x < sw - 1; x += 1) {
        const idx = (y * sw + x) * 4
        if (!isSolid(idx)) continue
        const n = isSolid(((y - 1) * sw + x) * 4)
        const s = isSolid(((y + 1) * sw + x) * 4)
        const w = isSolid((y * sw + (x - 1)) * 4)
        const e = isSolid((y * sw + (x + 1)) * 4)
        if (!n || !s || !w || !e) {
          edges.push({ x: x / sw, y: y / sh })
        }
      }
    }

    if (edges.length < 20) return fallback()
    const targetCount = 86
    const step = Math.max(1, Math.floor(edges.length / targetCount))
    const sampled: SilhouettePoint[] = []
    for (let i = 0; i < edges.length && sampled.length < targetCount; i += step) {
      sampled.push(edges[i])
    }
    return sampled
  } catch {
    return fallback()
  }
}

/**
 * Digital-human silhouette particle aura for `/routines` cards.
 * - Idle: zero animation loop, zero CPU cost.
 * - Hover: luminous particles outline the digital-human silhouette and float gently upward.
 * - Air click confirm: particles gather swiftly toward the bottom-right CTA button.
 */
export function RoutineCardParticles({ active, burstNonce, accent, imageRef }: RoutineCardParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const convergingRef = useRef<number>(0)

  useEffect(() => {
    if (burstNonce > 0) {
      convergingRef.current = performance.now()
    }
  }, [burstNonce])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || (!active && burstNonce === 0) || prefersReducedMotion()) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const host = canvas.parentElement
    if (!host) return

    let width = Math.max(100, host.clientWidth)
    let height = Math.max(100, host.clientHeight)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const silhouette = extractSilhouettePoints(imageRef.current)
    const sparks: CardSpark[] = silhouette.map((pt, idx) => ({
      baseX: pt.x * width,
      baseY: pt.y * height,
      x: pt.x * width,
      y: pt.y * height,
      phase: idx * 0.43,
      speed: 1.1 + (idx % 5) * 0.25,
      size: 1.8 + (idx % 3) * 0.85,
      offset: 4 + (idx % 4) * 2.5,
    }))

    let rafId = 0
    let lastTime = performance.now()
    let opacity = 0

    const tick = (now: number) => {
      if (document.hidden) {
        lastTime = now
        rafId = requestAnimationFrame(tick)
        return
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const t = now * 0.001

      const convergeAge = convergingRef.current > 0 ? (now - convergingRef.current) / 260 : -1
      const isConverging = convergeAge >= 0 && convergeAge <= 1.2
      const targetOpacity = active || isConverging ? 1 : 0
      opacity += (targetOpacity - opacity) * (1 - Math.exp(-9 * dt))

      ctx.clearRect(0, 0, width, height)
      if (opacity < 0.02 && !active && !isConverging) {
        return
      }

      const sinkX = width * 0.82
      const sinkY = height * 1.04

      for (let i = 0; i < sparks.length; i += 1) {
        const s = sparks[i]
        let tx = s.baseX + Math.sin(t * s.speed + s.phase) * s.offset
        let ty = s.baseY - ((t * 14 + s.phase * 10) % 18) + Math.cos(t * s.speed + s.phase) * 2.5

        if (isConverging) {
          const pull = Math.min(1, convergeAge * 1.35)
          tx = tx + (sinkX - tx) * pull
          ty = ty + (sinkY - ty) * pull
        }

        s.x += (tx - s.x) * (1 - Math.exp(-8 * dt))
        s.y += (ty - s.y) * (1 - Math.exp(-8 * dt))

        const twinkle = 0.55 + 0.45 * Math.sin(t * 3.2 + s.phase)
        const baseAlpha = opacity * twinkle * (isConverging ? Math.max(0.2, 1 - convergeAge * 0.65) : 0.88)
        // Soft outer halo (fast zero-shadowBlur draw for locked 60fps on laptops)
        ctx.beginPath()
        ctx.globalAlpha = baseAlpha * 0.28
        ctx.fillStyle = accent
        ctx.arc(s.x, s.y, s.size * 2.5, 0, Math.PI * 2)
        ctx.fill()

        // Crisp luminous core
        ctx.beginPath()
        ctx.globalAlpha = baseAlpha
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : accent
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      if (host.clientWidth !== width || host.clientHeight !== height) {
        width = Math.max(100, host.clientWidth)
        height = Math.max(100, host.clientHeight)
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }

      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(rafId)
      ctx.clearRect(0, 0, width, height)
    }
  }, [accent, active, burstNonce, imageRef])

  return (
    <canvas
      ref={canvasRef}
      className="fp-routine-card-particles"
      aria-hidden="true"
      data-active={active ? 'true' : 'false'}
    />
  )
}
