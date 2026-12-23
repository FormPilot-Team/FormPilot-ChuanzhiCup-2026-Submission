import { useEffect, useRef } from 'react'
import { LAMP_AT } from '../../features/island/grown'

type Tone = 'warm' | 'market' | 'red' | 'moon'
/** Windows, lamps and lanterns of the map that glow at night: x and y as a share of the map, size, tone. */
const LIGHTS: ReadonlyArray<readonly [number, number, number, Tone]> = [
  [0.206, 0.257, 1, 'warm'], [0.242, 0.262, 0.8, 'warm'], [0.3875, 0.156, 0.9, 'warm'], [0.417, 0.193, 0.8, 'warm'],
  [0.488, 0.262, 1.2, 'market'], [0.538, 0.258, 1.2, 'market'], [0.597, 0.243, 1.2, 'market'], [0.642, 0.262, 1.2, 'market'], [0.8375, 0.23, 0.7, 'warm'],
  [0.4146, 0.447, 0.8, 'warm'], [0.4326, 0.514, 0.9, 'warm'], [0.484, 0.48, 0.8, 'warm'], [0.486, 0.563, 1.4, 'warm'], [0.538, 0.47, 0.7, 'warm'], [0.51, 0.55, 1.2, 'warm'], [0.5306, 0.501, 0.7, 'market'], [0.528, 0.569, 1.1, 'warm'], [0.4535, 0.464, 0.6, 'market'],
  [0.127, 0.528, 0.8, 'market'], [0.217, 0.493, 0.8, 'market'], [0.182, 0.6185, 0.8, 'warm'], [0.209, 0.627, 0.8, 'warm'], [0.241, 0.625, 0.8, 'warm'], [0.2806, 0.594, 0.8, 'warm'],
  [0.4167, 0.711, 1.7, 'warm'], [0.347, 0.736, 1.4, 'warm'], [0.611, 0.415, 2, 'warm'], [0.642, 0.39, 1.5, 'warm'], [0.62, 0.631, 0.7, 'warm'],
  [0.722, 0.528, 0.9, 'red'], [0.8556, 0.557, 0.8, 'red'], [0.868, 0.548, 0.8, 'red'], [0.88, 0.541, 0.8, 'red'], [0.769, 0.474, 0.8, 'red'], [0.809, 0.53, 2.3, 'market'],
  [0.728, 0.773, 1, 'market'], [0.816, 0.768, 1, 'market'], [0.7535, 0.8716, 0.9, 'market'], [0.7917, 0.859, 0.9, 'market'], [0.5347, 0.785, 1, 'market'], [0.1475, 0.459, 1.3, 'moon'],
  [0.306, 0.318, 0.8, 'market'], [0.349, 0.327, 0.9, 'market'], [0.386, 0.3, 0.8, 'market'], [0.352, 0.272, 0.6, 'market'], [0.7997, 0.215, 0.7, 'warm'],
]
const GLOW: Readonly<Record<Tone, readonly [string, string]>> = { warm: ['255, 230, 158', '255, 184, 86'], market: ['255, 214, 134', '255, 158, 72'], red: ['255, 142, 98', '255, 92, 58'], moon: ['236, 242, 255', '150, 178, 255'] }
/** What a light does to the painted colours around it. */
const SHINE: Readonly<Record<Tone, string>> = { warm: '255, 232, 184', market: '255, 220, 164', red: '255, 172, 140', moon: '206, 220, 255' }
/** One wish for every lantern the family lit. */
const WISHES = ['福', '安', '康', '乐', '顺', '喜', '宁']
const SMALL = 26

function sprite(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx) paint(ctx)
  return canvas
}

const glowSprite = (tone: Tone) => sprite(128, 128, (ctx) => {
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  glow.addColorStop(0, `rgba(${GLOW[tone][0]}, .72)`)
  glow.addColorStop(0.22, `rgba(${GLOW[tone][1]}, .3)`)
  glow.addColorStop(0.55, `rgba(${GLOW[tone][1]}, .09)`)
  glow.addColorStop(1, `rgba(${GLOW[tone][1]}, 0)`)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 128, 128)
})

/** A paper sky lantern in its own light: round shoulders, narrower at the open bottom. The paper is 2 × 1.9 of `UNIT`. */
const UNIT = 52
const lanternSprite = (wish?: string) => sprite(UNIT * 6, UNIT * 6, (ctx) => {
  const s = UNIT
  ctx.translate(s * 3, s * 2.9)
  const halo = ctx.createRadialGradient(0, s * 0.2, 0, 0, s * 0.2, s * 2.8)
  halo.addColorStop(0, 'rgba(255, 178, 84, .5)')
  halo.addColorStop(1, 'rgba(255, 150, 60, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(-s * 3, -s * 2.9, s * 6, s * 6)
  ctx.beginPath()
  ctx.moveTo(-s * 0.52, s * 0.78)
  ctx.bezierCurveTo(-s * 0.72, s * 0.2, -s * 0.86, -s * 0.5, -s * 0.5, -s * 0.86)
  ctx.bezierCurveTo(-s * 0.26, -s * 1.02, s * 0.26, -s * 1.02, s * 0.5, -s * 0.86)
  ctx.bezierCurveTo(s * 0.86, -s * 0.5, s * 0.72, s * 0.2, s * 0.52, s * 0.78)
  ctx.closePath()
  const paper = ctx.createLinearGradient(0, s * 0.8, 0, -s)
  paper.addColorStop(0, '#fff3b4')
  paper.addColorStop(0.35, '#ffc163')
  paper.addColorStop(0.75, '#f28540')
  paper.addColorStop(1, '#c9532f')
  ctx.fillStyle = paper
  ctx.fill()
  ctx.lineWidth = 2.6
  ctx.strokeStyle = 'rgba(112, 44, 26, .7)'
  ctx.stroke()
  ctx.globalAlpha = 0.24
  ctx.beginPath()
  for (const side of [-1, 1]) { ctx.moveTo(side * s * 0.2, s * 0.78); ctx.bezierCurveTo(side * s * 0.32, 0, side * s * 0.3, -s * 0.6, side * s * 0.16, -s * 0.95) }
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.ellipse(0, s * 0.78, s * 0.52, s * 0.1, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#fffbe0'
  ctx.fill()
  if (!wish) return
  ctx.fillStyle = 'rgba(122, 32, 18, .94)'
  ctx.font = `700 ${s * 0.92}px "STKaiti", "KaiTi", "Kaiti SC", serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(wish, 0, -s * 0.08)
})

interface SkyLantern { image: HTMLCanvasElement; x: number; size: number; start: number; rise: number; sway: number; phase: number }

function lanterns(): SkyLantern[] {
  const spread = (index: number, step: number) => (index * step) % 1
  const plain = lanternSprite()
  return [
    ...Array.from({ length: SMALL }, (_, index) => ({
      image: plain, x: 0.05 + 0.9 * spread(index + 1, 0.618), size: 0.009 + 0.009 * spread(index + 1, 0.37), start: spread(index + 1, 0.271), rise: 26 + 16 * spread(index + 1, 0.53), sway: 0.006 + 0.008 * spread(index, 0.41), phase: index * 1.9,
    })),
    ...WISHES.map((wish, index) => ({ image: lanternSprite(wish), x: 0.12 + 0.127 * index, size: 0.03 - 0.002 * (index % 3), start: spread(index * 3 + 1, 1 / 7), rise: 30 + (index % 3) * 4, sway: 0.008, phase: index * 2.3 })),
  ].sort((a, b) => a.size - b.size)
}

/** Dusk over the painted map, multiplied into it: blue everywhere, but the paint near a light keeps its colours. */
export function IslandDusk() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const { width, height } = ctx.canvas
    const night = ctx.createLinearGradient(0, 0, 0, height)
    night.addColorStop(0, '#36498a')
    night.addColorStop(0.5, '#4b5795')
    night.addColorStop(1, '#775f98')
    ctx.fillStyle = night
    ctx.fillRect(0, 0, width, height)
    for (const [x, y, size, tone] of LIGHTS) {
      const radius = width * 0.05 * Math.sqrt(size)
      const shine = ctx.createRadialGradient(x * width, y * height, 0, x * width, y * height, radius)
      shine.addColorStop(0, `rgba(${SHINE[tone]}, .82)`)
      shine.addColorStop(0.4, `rgba(${SHINE[tone]}, .4)`)
      shine.addColorStop(1, `rgba(${SHINE[tone]}, 0)`)
      ctx.fillStyle = shine
      ctx.fillRect(x * width - radius, y * height - radius, radius * 2, radius * 2)
    }
  }, [])
  return <canvas ref={ref} width={960} height={540} className="island-dusk" aria-hidden="true" />
}

/** 灯会: the windows of the island light up and the family's seven lanterns rise among many small ones. */
export function FestivalLights({ still, lighthouse }: { still: boolean; lighthouse: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let width = 0, height = 0, raf = 0
    const sky = lanterns()
    const glows: Record<Tone, HTMLCanvasElement> = { warm: glowSprite('warm'), market: glowSprite('market'), red: glowSprite('red'), moon: glowSprite('moon') }
    const lamp = LAMP_AT[lighthouse]
    const began = performance.now()
    const draw = (now: number) => {
      const t = still ? 14 : (now - began) / 1000
      const lit = still ? 1 : Math.min(1, t / 2.4)
      ctx.clearRect(0, 0, width, height)
      ctx.globalCompositeOperation = 'lighter'
      for (const [index, [x, y, size, tone]] of LIGHTS.entries()) {
        // One after the other, as if somebody went round with a match.
        const on = Math.min(1, Math.max(0, lit * 1.8 - (index % 9) * 0.1))
        const radius = width * 0.026 * size
        ctx.globalAlpha = on * (0.86 + 0.14 * Math.sin(t * (1.7 + (index % 5) * 0.4) + index))
        ctx.drawImage(glows[tone], x * width - radius, y * height - radius, radius * 2, radius * 2)
      }
      // The lighthouse sweeps the night sea.
      ctx.globalAlpha = lit
      const lx = lamp.x * width, ly = lamp.y * height, reach = width * 0.3, angle = t * 0.38
      const beam = ctx.createRadialGradient(lx, ly, 0, lx, ly, reach)
      beam.addColorStop(0, 'rgba(255, 238, 178, .62)')
      beam.addColorStop(0.35, 'rgba(255, 226, 150, .2)')
      beam.addColorStop(1, 'rgba(255, 226, 150, 0)')
      ctx.fillStyle = beam
      ctx.beginPath()
      ctx.moveTo(lx, ly)
      ctx.arc(lx, ly, reach, angle - 0.17, angle + 0.17)
      ctx.closePath()
      ctx.fill()
      ctx.drawImage(glows.warm, lx - width * 0.035, ly - width * 0.035, width * 0.07, width * 0.07)
      ctx.globalCompositeOperation = 'source-over'
      for (const lantern of sky) {
        // The first wave starts from the ground, not in mid-air.
        if (!still && t < lantern.rise * lantern.start * 0.35) continue
        const way = (t / lantern.rise + lantern.start) % 1
        const x = (lantern.x + Math.sin(t * 0.32 + lantern.phase) * lantern.sway + way * 0.02) * width
        const y = (1.06 - way * 1.2) * height
        const scale = (lantern.size * width * (1 - way * 0.35)) / UNIT
        ctx.globalAlpha = Math.min(1, way * 9, (1 - way) * 6) * lit * (0.93 + 0.07 * Math.sin(t * 2.6 + lantern.phase))
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(Math.sin(t * 0.5 + lantern.phase) * 0.07)
        ctx.scale(scale, scale)
        ctx.drawImage(lantern.image, -UNIT * 3, -UNIT * 2.9)
        ctx.restore()
      }
      ctx.globalAlpha = 1
      if (!still) raf = requestAnimationFrame(draw)
    }
    const observer = new ResizeObserver(() => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      if (still) draw(began)
    })
    observer.observe(canvas)
    if (!still) raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); observer.disconnect() }
  }, [lighthouse, still])
  return <canvas ref={ref} className="island-festival-canvas" aria-hidden="true" />
}
