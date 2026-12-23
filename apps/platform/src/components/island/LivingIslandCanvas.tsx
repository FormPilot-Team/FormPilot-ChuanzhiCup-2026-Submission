import { useEffect, useRef } from 'react'
import { LAMP_AT } from '../../features/island/grown'
import { ISLAND_GAMES } from '../../features/island/session'

interface LivingIslandCanvasProps {
  imageRef: React.RefObject<HTMLImageElement | null>
  visitedIds: readonly string[]
  hoveredGameId: string | null
  reducedMotion: boolean
  /** How far the orchard has blossomed and how tall the lighthouse is (0-4). */
  orchard: number
  lighthouse: number
}

interface ShimmerPoint {
  x: number
  y: number
  phase: number
  speed: number
  len: number
}

interface Seagull {
  cx: number
  cy: number
  rx: number
  ry: number
  speed: number
  phase: number
  scale: number
}

interface CloudShadow {
  x: number
  y: number
  rx: number
  ry: number
  speed: number
  alpha: number
}

/** Petals in the air at each blossom level, and the crowns they come from. */
const PETALS = [0, 6, 12, 20, 32]
const CROWNS = [[0.347, 0.31], [0.304, 0.306], [0.387, 0.29], [0.359, 0.268], [0.33, 0.28]] as const
const BOAT_RIPPLES = [
  { x: 0.743, y: 0.146, phase: 0.0, size: 1.0 },
  { x: 0.924, y: 0.848, phase: 1.7, size: 1.1 },
  { x: 0.518, y: 0.935, phase: 0.8, size: 0.85 },
  { x: 0.576, y: 0.868, phase: 2.6, size: 0.8 },
]

const SEAGULLS: readonly Seagull[] = [
  { cx: 0.84, cy: 0.24, rx: 0.09, ry: 0.05, speed: 0.22, phase: 0.4, scale: 1.0 },
  { cx: 0.14, cy: 0.18, rx: 0.08, ry: 0.045, speed: 0.18, phase: 2.3, scale: 0.85 },
  { cx: 0.88, cy: 0.68, rx: 0.075, ry: 0.055, speed: 0.24, phase: 4.1, scale: 0.9 },
  { cx: 0.22, cy: 0.84, rx: 0.09, ry: 0.04, speed: 0.19, phase: 5.2, scale: 0.8 },
]

const CLOUDS: readonly CloudShadow[] = [
  { x: 0.15, y: 0.28, rx: 0.19, ry: 0.095, speed: 0.0085, alpha: 0.055 },
  { x: 0.58, y: 0.56, rx: 0.22, ry: 0.11, speed: 0.0068, alpha: 0.05 },
  { x: 0.86, y: 0.36, rx: 0.16, ry: 0.08, speed: 0.0095, alpha: 0.045 },
]

/** Computes a pixel-accurate sea shimmer sample set directly from the loaded `island.png` watercolor map. */
function sampleWaterShimmers(img: HTMLImageElement | null): ShimmerPoint[] {
  const fallback = (): ShimmerPoint[] => {
    const pts: ShimmerPoint[] = []
    const bands = [
      [0.03, 0.28, 0.04, 0.22],
      [0.72, 0.97, 0.04, 0.28],
      [0.80, 0.97, 0.65, 0.94],
      [0.03, 0.22, 0.72, 0.95],
      [0.50, 0.64, 0.18, 0.23],
      [0.07, 0.22, 0.42, 0.53],
    ]
    let idx = 0
    for (const [x0, x1, y0, y1] of bands) {
      for (let i = 0; i < 14; i += 1) {
        const fx = ((idx * 37) % 100) / 100
        const fy = ((idx * 61) % 100) / 100
        pts.push({
          x: x0 + (x1 - x0) * fx,
          y: y0 + (y1 - y0) * fy,
          phase: idx * 0.73,
          speed: 1.1 + (idx % 5) * 0.24,
          len: 0.008 + (idx % 4) * 0.004,
        })
        idx += 1
      }
    }
    return pts
  }

  if (!img || !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
    return fallback()
  }

  try {
    const sw = 192
    const sh = 108
    const off = document.createElement('canvas')
    off.width = sw
    off.height = sh
    const octx = off.getContext('2d', { willReadFrequently: true })
    if (!octx) return fallback()
    octx.drawImage(img, 0, 0, sw, sh)
    const { data } = octx.getImageData(0, 0, sw, sh)

    const waterCells: Array<{ x: number; y: number }> = []
    for (let y = 3; y < sh - 3; y += 2) {
      for (let x = 3; x < sw - 3; x += 2) {
        const idx = (y * sw + x) * 4
        const r = data[idx]
        const g = data[idx + 1]
        const b = data[idx + 2]
        // Watercolor sea & pond hues: blue clearly dominates red, moderate-high cyan-teal saturation.
        if (b > r + 16 && b >= 115 && g >= 100 && r <= 155) {
          waterCells.push({ x: x / sw, y: y / sh })
        }
      }
    }

    if (waterCells.length < 40) return fallback()
    const targetCount = 92
    const step = Math.max(1, Math.floor(waterCells.length / targetCount))
    const sampled: ShimmerPoint[] = []
    for (let i = 0; i < waterCells.length && sampled.length < targetCount; i += step) {
      const cell = waterCells[i]
      sampled.push({
        x: cell.x,
        y: cell.y,
        phase: i * 0.89,
        speed: 1.0 + (i % 6) * 0.22,
        len: 0.007 + (i % 4) * 0.0038,
      })
    }
    return sampled
  } catch {
    return fallback()
  }
}

/**
 * Lightweight 2D Canvas ambient animation layer over `island.png`:
 * - Pixel-masked ocean shimmer & glints (strictly on sea & pond water)
 * - Soft drifting cloud shadows
 * - Rotating warm lighthouse beam
 * - Coastal soaring seagulls & gentle boat water ripples
 * - Warm glowing firefly sparkles on lit (visited) landmarks
 * Pauses completely when `document.hidden` and stops under `prefers-reduced-motion: reduce`.
 */
export function LivingIslandCanvas({ imageRef, visitedIds, hoveredGameId, reducedMotion, orchard, lighthouse }: LivingIslandCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const visitedRef = useRef<Set<string>>(new Set(visitedIds))
  const hoveredRef = useRef<string | null>(hoveredGameId)
  const grown = useRef({ orchard, lighthouse })
  const lamp = useRef(LAMP_AT[lighthouse].y)
  useEffect(() => { grown.current = { orchard, lighthouse } }, [orchard, lighthouse])

  useEffect(() => {
    visitedRef.current = new Set(visitedIds)
  }, [visitedIds])

  useEffect(() => {
    hoveredRef.current = hoveredGameId
  }, [hoveredGameId])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || reducedMotion) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = Math.max(320, canvas.clientWidth || 1280)
    let height = Math.max(180, canvas.clientHeight || 720)
    let dpr = Math.min(window.devicePixelRatio || 1, 1.75)

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      width = rect.width
      height = rect.height
      dpr = Math.min(window.devicePixelRatio || 1, 1.75)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()

    let shimmers = sampleWaterShimmers(imageRef.current)
    const imgEl = imageRef.current
    const onImgLoad = () => {
      shimmers = sampleWaterShimmers(imageRef.current)
    }
    imgEl?.addEventListener('load', onImgLoad)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(resize)
      ro.observe(canvas)
    }

    let rafId = 0
    const startTime = performance.now()

    const drawFrame = (now: number) => {
      rafId = requestAnimationFrame(drawFrame)
      if (document.hidden) return

      const t = (now - startTime) * 0.001
      ctx.clearRect(0, 0, width, height)

      // 1. Pixel-masked sea glints & soft water shimmer
      ctx.save()
      ctx.lineCap = 'round'
      for (let i = 0; i < shimmers.length; i += 1) {
        const s = shimmers[i]
        const wave = 0.5 + 0.5 * Math.sin(t * s.speed + s.phase)
        if (wave < 0.25) continue
        const alpha = (wave - 0.25) * 0.58
        const x = (s.x + Math.sin(t * 0.35 + s.phase) * 0.004) * width
        const y = s.y * height
        const halfLen = s.len * width * (0.65 + wave * 0.55)

        ctx.strokeStyle = `rgba(240, 252, 255, ${alpha.toFixed(3)})`
        ctx.lineWidth = Math.max(1.2, width * 0.0014)
        ctx.beginPath()
        ctx.moveTo(x - halfLen, y)
        ctx.lineTo(x + halfLen, y)
        ctx.stroke()
      }
      ctx.restore()

      // 2. Gentle expanding harbor / sailboat water ripples
      ctx.save()
      for (const b of BOAT_RIPPLES) {
        const bx = b.x * width
        const by = b.y * height
        for (let ring = 0; ring < 2; ring += 1) {
          const cycle = (t * 0.28 + b.phase + ring * 0.5) % 1
          const rx = (0.012 + cycle * 0.028) * width * b.size
          const ry = rx * 0.34
          const alpha = (1 - cycle) * 0.32
          ctx.strokeStyle = `rgba(235, 252, 255, ${alpha.toFixed(3)})`
          ctx.lineWidth = 1.4
          ctx.beginPath()
          ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2)
          ctx.stroke()
        }
      }
      ctx.restore()

      // 3. Soft warm rotating lighthouse beam
      ctx.save()
      // The lamp climbs with the tower.
      const target = LAMP_AT[grown.current.lighthouse].y
      lamp.current += (target - lamp.current) * 0.03
      const lx = LAMP_AT[0].x * width
      const ly = lamp.current * height
      const beamAngle = t * 0.38
      const beamLen = width * 0.21
      const spread = 0.2
      const grad = ctx.createRadialGradient(lx, ly, 2, lx, ly, beamLen)
      grad.addColorStop(0, 'rgba(255, 245, 196, 0.55)')
      grad.addColorStop(0.28, 'rgba(254, 240, 138, 0.24)')
      grad.addColorStop(1, 'rgba(254, 240, 138, 0)')

      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(lx, ly)
      ctx.arc(lx, ly, beamLen, beamAngle - spread, beamAngle + spread)
      ctx.closePath()
      ctx.fill()

      // Warm lantern core glow
      const pulse = 0.8 + 0.2 * Math.sin(t * 2.4)
      const coreGrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, width * 0.018 * pulse)
      coreGrad.addColorStop(0, 'rgba(255, 252, 224, 0.92)')
      coreGrad.addColorStop(0.45, 'rgba(253, 224, 71, 0.42)')
      coreGrad.addColorStop(1, 'rgba(253, 224, 71, 0)')
      ctx.fillStyle = coreGrad
      ctx.beginPath()
      ctx.arc(lx, ly, width * 0.018 * pulse, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      // 4. Slow drifting translucent cloud shadows across the island
      ctx.save()
      for (const c of CLOUDS) {
        const cx = (((c.x + t * c.speed) % 1.45) - 0.22) * width
        const cy = (c.y + Math.sin(t * 0.12 + c.x * 6) * 0.015) * height
        const rx = c.rx * width
        const ry = c.ry * height
        const cGrad = ctx.createRadialGradient(cx, cy, rx * 0.15, cx, cy, rx)
        cGrad.addColorStop(0, `rgba(24, 48, 72, ${c.alpha})`)
        cGrad.addColorStop(0.6, `rgba(24, 48, 72, ${(c.alpha * 0.55).toFixed(4)})`)
        cGrad.addColorStop(1, 'rgba(24, 48, 72, 0)')
        ctx.fillStyle = cGrad
        ctx.beginPath()
        ctx.ellipse(cx, cy, rx, ry, -0.14, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()

      // 5. Soaring coastal seagulls
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)'
      ctx.lineCap = 'round'
      for (const g of SEAGULLS) {
        const ang = t * g.speed + g.phase
        const gx = (g.cx + Math.cos(ang) * g.rx) * width
        const gy = (g.cy + Math.sin(ang) * g.ry) * height
        const span = width * 0.0085 * g.scale
        const flap = Math.sin(t * 4.8 + g.phase * 2) * span * 0.42
        ctx.lineWidth = Math.max(1.5, width * 0.0014 * g.scale)
        ctx.beginPath()
        ctx.moveTo(gx - span, gy + flap)
        ctx.quadraticCurveTo(gx - span * 0.4, gy - span * 0.35, gx, gy)
        ctx.quadraticCurveTo(gx + span * 0.4, gy - span * 0.35, gx + span, gy + flap)
        ctx.stroke()
      }
      ctx.restore()

      // 5b. Petals drift off the blossoming orchard, down the wind and across the island
      const petals = PETALS[grown.current.orchard]
      if (petals) {
        ctx.save()
        for (let i = 0; i < petals; i += 1) {
          const life = 9 + (i % 5) * 1.7
          const way = (t / life + i * 0.381) % 1
          const [cx, cy] = CROWNS[i % (grown.current.orchard < 2 ? 1 : grown.current.orchard < 3 ? 2 : CROWNS.length)]
          const from = Math.sin(i * 12.9898) * 0.022
          const x = (cx + from + way * (0.09 + (i % 4) * 0.03) + Math.sin(t * 1.3 + i * 2.1) * 0.004) * width
          const y = (cy + from * 0.4 + way * way * 0.13 + way * 0.05 + Math.sin(t * 1.9 + i) * 0.004) * height
          const size = Math.max(2.4, width * 0.0024) * (0.8 + (i % 3) * 0.2)
          ctx.globalAlpha = Math.min(1, way * 7, (1 - way) * 5) * 0.95
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(t * (0.8 + (i % 3) * 0.5) + i)
          ctx.scale(1, 0.45 + 0.4 * Math.abs(Math.sin(t * 2.2 + i)))
          ctx.fillStyle = i % 3 ? '#ffe3ea' : '#f9bfd0'
          ctx.strokeStyle = 'rgba(168, 92, 116, .55)'
          ctx.lineWidth = 0.7
          ctx.beginPath()
          ctx.moveTo(-size, 0)
          ctx.quadraticCurveTo(-size * 0.2, -size, size, -size * 0.12)
          ctx.quadraticCurveTo(size * 0.72, 0, size, size * 0.12)
          ctx.quadraticCurveTo(-size * 0.2, size, -size, 0)
          ctx.fill()
          ctx.stroke()
          ctx.restore()
        }
        ctx.restore()
      }

      // 6. Warm golden firefly sparkles over lit (visited) or hovered landmarks
      const visited = visitedRef.current
      const hovered = hoveredRef.current
      if (visited.size > 0 || hovered) {
        ctx.save()
        for (const game of ISLAND_GAMES) {
          const isLit = visited.has(game.id)
          const isHov = hovered === game.id
          if (!isLit && !isHov) continue
          const gx = (game.x / 100) * width
          const gy = (game.y / 100) * height
          const count = isHov ? 10 : 6
          for (let i = 0; i < count; i += 1) {
            const ang = t * (0.9 + (i % 3) * 0.35) + i * 1.15
            const rad = (0.018 + (i % 4) * 0.007) * width
            const sx = gx + Math.cos(ang) * rad
            const sy = gy + Math.sin(ang * 0.8) * rad * 0.55 - ((t * 10 + i * 7) % 16)
            const twinkle = 0.45 + 0.55 * Math.sin(t * 3.4 + i * 1.7)
            ctx.fillStyle = isLit
              ? `rgba(254, 240, 138, ${(twinkle * 0.9).toFixed(3)})`
              : `rgba(186, 230, 253, ${(twinkle * 0.85).toFixed(3)})`
            ctx.beginPath()
            ctx.arc(sx, sy, isHov ? 2.6 : 2.1, 0, Math.PI * 2)
            ctx.fill()
          }
        }
        ctx.restore()
      }
    }

    rafId = requestAnimationFrame(drawFrame)
    return () => {
      cancelAnimationFrame(rafId)
      imgEl?.removeEventListener('load', onImgLoad)
      ro?.disconnect()
    }
  }, [imageRef, reducedMotion])

  if (reducedMotion) return null

  return (
    <canvas
      ref={canvasRef}
      className="island-ambient-canvas"
      aria-hidden="true"
      data-testid="island-ambient-canvas"
    />
  )
}
