import { useEffect, useRef } from 'react'
import { useAirUi, type AirTargetRect } from '../../features/airUi/airUiContextCore'

const CURSOR_EDGE_PAD = 36
const AMBIENT_COUNT = 42
const TRAIL_MAX = 14
const STREAM_COUNT = 18
const ORBIT_COUNT = 16

interface AmbientParticle {
  baseX: number
  baseY: number
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  phase: number
  color: string
}

interface BurstParticle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  radius: number
  color: string
}

const AMBIENT_COLORS = ['rgba(59,130,246,0.22)', 'rgba(56,189,248,0.24)', 'rgba(139,92,246,0.20)', 'rgba(14,165,233,0.22)']
const BURST_COLORS = ['#38bdf8', '#2563eb', '#10b981', '#a855f7', '#7dd3fc']

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** Samples a point at normalized perimeter parameter t in [0, 1) around a rounded rectangle. */
function pointOnRoundedRect(rect: AirTargetRect, tRaw: number): { x: number; y: number } {
  const { left, top, width, height } = rect
  const r = Math.min(rect.radius, width / 2, height / 2)
  const w = Math.max(0, width - 2 * r)
  const h = Math.max(0, height - 2 * r)
  const arc = (Math.PI / 2) * r
  const total = 2 * w + 2 * h + 4 * arc
  if (total <= 0) return { x: left + width / 2, y: top + height / 2 }

  let d = (((tRaw % 1) + 1) % 1) * total

  if (d < w) return { x: left + r + d, y: top }
  d -= w
  if (d < arc) {
    const a = -Math.PI / 2 + (d / Math.max(1, arc)) * (Math.PI / 2)
    return { x: left + width - r + Math.cos(a) * r, y: top + r + Math.sin(a) * r }
  }
  d -= arc
  if (d < h) return { x: left + width, y: top + r + d }
  d -= h
  if (d < arc) {
    const a = (d / Math.max(1, arc)) * (Math.PI / 2)
    return { x: left + width - r + Math.cos(a) * r, y: top + height - r + Math.sin(a) * r }
  }
  d -= arc
  if (d < w) return { x: left + width - r - d, y: top + height }
  d -= w
  if (d < arc) {
    const a = Math.PI / 2 + (d / Math.max(1, arc)) * (Math.PI / 2)
    return { x: left + r + Math.cos(a) * r, y: top + height - r + Math.sin(a) * r }
  }
  d -= arc
  if (d < h) return { x: left, y: top + height - r - d }
  d -= h
  const a = Math.PI + (d / Math.max(1, arc)) * (Math.PI / 2)
  return { x: left + r + Math.cos(a) * r, y: top + r + Math.sin(a) * r }
}

/** Draws a partial rounded-rectangle perimeter stroke from t=0 to t=progress in [0, 1]. */
function strokeRoundedRectProgress(ctx: CanvasRenderingContext2D, rect: AirTargetRect, progress: number) {
  const steps = Math.max(12, Math.round(96 * progress))
  ctx.beginPath()
  for (let i = 0; i <= steps; i += 1) {
    const p = pointOnRoundedRect(rect, (i / steps) * progress)
    if (i === 0) ctx.moveTo(p.x, p.y)
    else ctx.lineTo(p.x, p.y)
  }
  ctx.stroke()
}

/**
 * Unified shell-level 2D particle canvas for site-wide Air UI:
 * 1. Subtle ambient background particles that disperse on open palm and gather on fist.
 * 2. Luminous particle cursor cluster + short comet tail (viewport-clamped so never clipped).
 * 3. Magnetic particle stream & closing luminous border around hovered `[data-air-target]` elements.
 * 4. Radial particle burst upon confirmed click.
 * Pauses on `document.hidden` and disables completely under `prefers-reduced-motion: reduce`.
 */
export function AirParticleStage() {
  const airUi = useAirUi()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !airUi || airUi.status !== 'active' || airUi.reducedMotion) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = window.innerWidth
    let height = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    // Seed ambient background particles distributed softly along viewport edges & breathable field.
    const ambient: AmbientParticle[] = Array.from({ length: AMBIENT_COUNT }, (_, i) => {
      const angle = (i / AMBIENT_COUNT) * Math.PI * 2 + (i % 5) * 0.27
      const dist = 0.24 + ((i * 37) % 100) / 145
      const bx = 0.5 + Math.cos(angle) * dist * 0.52
      const by = 0.5 + Math.sin(angle) * dist * 0.52
      return {
        baseX: clamp(bx, 0.04, 0.96),
        baseY: clamp(by, 0.06, 0.94),
        x: clamp(bx, 0.04, 0.96) * width,
        y: clamp(by, 0.06, 0.94) * height,
        vx: 0,
        vy: 0,
        radius: 2 + (i % 4) * 0.85,
        phase: i * 0.61,
        color: AMBIENT_COLORS[i % AMBIENT_COLORS.length],
      }
    })

    const trail: Array<{ x: number; y: number; alpha: number }> = []
    const bursts: BurstParticle[] = []
    let lastBurstAt = -Infinity
    let smoothDispersion = 0.15
    let smoothHandX = 0.5
    let smoothHandY = 0.5
    let lastTime = performance.now()
    let rafId = 0

    const spawnClickBurst = (rect: AirTargetRect | null, cx: number, cy: number) => {
      for (let i = 0; i < 28; i += 1) {
        const origin = rect ? pointOnRoundedRect(rect, i / 28) : { x: cx, y: cy }
        const centerX = rect ? rect.left + rect.width / 2 : cx
        const centerY = rect ? rect.top + rect.height / 2 : cy
        const ang = Math.atan2(origin.y - centerY, origin.x - centerX) + (Math.random() - 0.5) * 0.65
        const speed = 95 + Math.random() * 170
        bursts.push({
          x: origin.x,
          y: origin.y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.2,
          radius: 2.2 + Math.random() * 2.5,
          color: BURST_COLORS[i % BURST_COLORS.length],
        })
      }
    }

    const render = (now: number) => {
      rafId = requestAnimationFrame(render)
      if (document.hidden) {
        lastTime = now
        return
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const t = now * 0.001

      const frame = airUi.getLatestFrame()
      const targetDisp = frame.present ? frame.rawDispersion : 0.12
      const targetHx = frame.present ? frame.handCenter.x : 0.5
      const targetHy = frame.present ? frame.handCenter.y : 0.5

      smoothDispersion += (targetDisp - smoothDispersion) * (1 - Math.exp(-5.5 * dt))
      smoothHandX += (targetHx - smoothHandX) * (1 - Math.exp(-6.0 * dt))
      smoothHandY += (targetHy - smoothHandY) * (1 - Math.exp(-6.0 * dt))

      ctx.clearRect(0, 0, width, height)

      // 1. Ambient background particles responding to open palm (scatter) / fist (gather).
      const centerX = width * (0.5 + (smoothHandX - 0.5) * 0.16)
      const centerY = height * (0.5 + (smoothHandY - 0.5) * 0.12)
      const spreadScale = 0.52 + smoothDispersion * 0.68

      for (let i = 0; i < ambient.length; i += 1) {
        const p = ambient[i]
        const dxBase = p.baseX * width - width * 0.5
        const dyBase = p.baseY * height - height * 0.5
        const tx = centerX + dxBase * spreadScale + Math.sin(t * 0.7 + p.phase) * (10 + smoothDispersion * 16)
        const ty = centerY + dyBase * spreadScale + Math.cos(t * 0.65 + p.phase) * (8 + smoothDispersion * 14)
        p.x += (tx - p.x) * (1 - Math.exp(-4.2 * dt))
        p.y += (ty - p.y) * (1 - Math.exp(-4.2 * dt))

        ctx.beginPath()
        ctx.fillStyle = p.color
        ctx.arc(p.x, p.y, p.radius * (0.9 + smoothDispersion * 0.3), 0, Math.PI * 2)
        ctx.fill()
      }

      // 2. Particle cursor, comet tail, and target edge stream.
      if (frame.click.visible && frame.click.pointer) {
        const px = clamp(frame.click.pointer.x * width, CURSOR_EDGE_PAD, Math.max(CURSOR_EDGE_PAD, width - CURSOR_EDGE_PAD))
        const py = clamp(frame.click.pointer.y * height, CURSOR_EDGE_PAD, Math.max(CURSOR_EDGE_PAD, height - CURSOR_EDGE_PAD))

        if (frame.lastConfirmedAt > lastBurstAt && frame.lastConfirmedAt > 0) {
          lastBurstAt = frame.lastConfirmedAt
          spawnClickBurst(frame.lastConfirmedRect, px, py)
        }

        const prev = trail[trail.length - 1]
        if (!prev || Math.hypot(px - prev.x, py - prev.y) > 1.5) {
          trail.push({ x: px, y: py, alpha: 1 })
          if (trail.length > TRAIL_MAX) trail.shift()
        }
        for (let i = trail.length - 1; i >= 0; i -= 1) {
          trail[i].alpha -= dt * 3.2
          if (trail[i].alpha <= 0) trail.splice(i, 1)
        }

        // Comet tail ribbon
        for (let i = 0; i < trail.length; i += 1) {
          const node = trail[i]
          const ratio = (i + 1) / trail.length
          const rad = 2.2 + ratio * 5.2
          ctx.beginPath()
          ctx.fillStyle = `rgba(56, 189, 248, ${(node.alpha * ratio * 0.42).toFixed(3)})`
          ctx.arc(node.x, node.y, rad, 0, Math.PI * 2)
          ctx.fill()
        }

        const hoveredRect = frame.hoveredRect
        const progress = Math.max(frame.click.dwellProgress, frame.click.pinchProgress)
        const isPinching = frame.gesture === 'pinch'

        // 3. Target edge glow + streaming particles + closing progress contour
        if (hoveredRect) {
          const padRect: AirTargetRect = {
            left: hoveredRect.left - 3,
            top: hoveredRect.top - 3,
            width: hoveredRect.width + 6,
            height: hoveredRect.height + 6,
            radius: hoveredRect.radius + 3,
          }

          // Subtle luminous base contour (layered alpha stroke avoids expensive shadowBlur)
          ctx.save()
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)'
          ctx.lineWidth = 7
          strokeRoundedRectProgress(ctx, padRect, 1)
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)'
          ctx.lineWidth = 2.5
          strokeRoundedRectProgress(ctx, padRect, 1)

          // Closing progress perimeter (dwell 0..0.8 s or pinch hold)
          if (progress > 0.01) {
            ctx.lineCap = 'round'
            ctx.strokeStyle = isPinching ? 'rgba(245, 158, 11, 0.28)' : 'rgba(16, 185, 129, 0.28)'
            ctx.lineWidth = 10
            strokeRoundedRectProgress(ctx, padRect, Math.min(1, progress))
            ctx.strokeStyle = isPinching ? '#f59e0b' : '#10b981'
            ctx.lineWidth = 4.5
            strokeRoundedRectProgress(ctx, padRect, Math.min(1, progress))
          }
          ctx.restore()

          // Particles streaming from cursor onto target perimeter & orbiting edge
          for (let i = 0; i < STREAM_COUNT; i += 1) {
            const frac = (t * 0.85 + i / STREAM_COUNT) % 1
            const dest = pointOnRoundedRect(padRect, (t * 0.22 + i / STREAM_COUNT) % 1)
            const sx = i % 2 === 0 ? px + (dest.x - px) * frac : dest.x
            const sy = i % 2 === 0 ? py + (dest.y - py) * frac : dest.y
            const r = i % 2 === 0 ? 2.4 * (1 - frac * 0.35) : 2.8
            ctx.beginPath()
            ctx.fillStyle = isPinching ? 'rgba(245, 158, 11, 0.88)' : 'rgba(16, 185, 129, 0.86)'
            ctx.arc(sx, sy, r, 0, Math.PI * 2)
            ctx.fill()
          }
        }

        // Orbiting glowing cursor particle cluster
        const clusterRadius = hoveredRect ? (isPinching ? 13 : 20) : 17
        for (let i = 0; i < ORBIT_COUNT; i += 1) {
          const ang = t * (2.6 + (i % 3) * 0.6) + (i / ORBIT_COUNT) * Math.PI * 2
          const rWave = clusterRadius + Math.sin(t * 4 + i * 1.4) * 3.5
          const ox = px + Math.cos(ang) * rWave
          const oy = py + Math.sin(ang) * rWave
          ctx.beginPath()
          ctx.fillStyle = hoveredRect
            ? isPinching
              ? 'rgba(245, 158, 11, 0.92)'
              : 'rgba(16, 185, 129, 0.9)'
            : i % 2 === 0
              ? 'rgba(37, 99, 235, 0.9)'
              : 'rgba(56, 189, 248, 0.92)'
          ctx.arc(ox, oy, 2.1 + (i % 3) * 0.7, 0, Math.PI * 2)
          ctx.fill()
        }

        // Luminous cursor core glow
        const coreGrad = ctx.createRadialGradient(px, py, 0, px, py, 20)
        coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
        coreGrad.addColorStop(0.35, hoveredRect ? 'rgba(16, 185, 129, 0.65)' : 'rgba(56, 189, 248, 0.65)')
        coreGrad.addColorStop(1, 'rgba(56, 189, 248, 0)')
        ctx.beginPath()
        ctx.fillStyle = coreGrad
        ctx.arc(px, py, 20, 0, Math.PI * 2)
        ctx.fill()
      } else {
        trail.length = 0
      }

      // 4. Click burst sparks
      for (let i = bursts.length - 1; i >= 0; i -= 1) {
        const b = bursts[i]
        b.life += dt
        if (b.life >= b.maxLife) {
          bursts.splice(i, 1)
          continue
        }
        b.x += b.vx * dt
        b.y += b.vy * dt
        b.vx *= Math.pow(0.08, dt)
        b.vy *= Math.pow(0.08, dt)
        const alpha = 1 - b.life / b.maxLife
        ctx.beginPath()
        ctx.globalAlpha = alpha
        ctx.fillStyle = b.color
        ctx.arc(b.x, b.y, b.radius * (0.6 + alpha * 0.6), 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
      }
    }

    rafId = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
    }
  }, [airUi])

  if (!airUi || airUi.status !== 'active' || airUi.reducedMotion) return null

  return (
    <canvas
      ref={canvasRef}
      className="fp-air-stage-canvas"
      aria-hidden="true"
      data-testid="air-particle-stage"
    />
  )
}
