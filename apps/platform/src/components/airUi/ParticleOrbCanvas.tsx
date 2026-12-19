import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useAirUi } from '../../features/airUi/airUiContextCore'

export interface ParticleOrbCanvasProps {
  /** `home`: full-bleed atmospheric hero orb; `coach`: centered stage orb on AI Coach intro. */
  variant: 'home' | 'coach'
  className?: string
  testId?: string
  onWebGlError?: () => void
}

const PARTICLE_COUNT = 2400

// Palettes tuned to match each page's signature orb while staying crisp and dimensional on light surfaces.
const HOME_PALETTE = ['#1d4ed8', '#2563eb', '#3b82f6', '#38bdf8', '#60a5fa', '#818cf8', '#79d7e5', '#f5b8a8']
const COACH_PALETTE = ['#2563eb', '#06b6d4', '#38bdf8', '#8b5cf6', '#a855f7', '#ec4899', '#e879f9', '#6366f1']

/** Deterministic PRNG so particle distribution is visually balanced on every load. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Soft luminous circular particle sprite rendered once on an offscreen 2D canvas. */
function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)')
    grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.92)')
    grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.34)')
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.needsUpdate = true
  return texture
}

interface ParticleBuffers {
  basePos: Float32Array
  scatterPos: Float32Array
  phases: Float32Array
  speeds: Float32Array
  positions: Float32Array
  colors: Float32Array
}

function buildParticleBuffers(variant: 'home' | 'coach'): ParticleBuffers {
  const rand = mulberry32(variant === 'home' ? 20261218 : 20261219)
  const palette = (variant === 'home' ? HOME_PALETTE : COACH_PALETTE).map((hex) => new THREE.Color(hex))
  const basePos = new Float32Array(PARTICLE_COUNT * 3)
  const scatterPos = new Float32Array(PARTICLE_COUNT * 3)
  const phases = new Float32Array(PARTICLE_COUNT)
  const speeds = new Float32Array(PARTICLE_COUNT)
  const positions = new Float32Array(PARTICLE_COUNT * 3)
  const colors = new Float32Array(PARTICLE_COUNT * 3)

  const goldenAngle = Math.PI * (3 - Math.sqrt(5))
  const coreRadius = variant === 'home' ? 1.52 : 0.96
  const scatterScaleX = variant === 'home' ? 3.45 : 1.54
  const scatterScaleY = variant === 'home' ? 2.25 : 1.52
  const scatterScaleZ = variant === 'home' ? 1.35 : 1.05
  const maxCoachScatterRadius = 1.66

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const i3 = i * 3
    const layerPick = i / PARTICLE_COUNT
    let bx: number
    let by: number
    let bz: number

    if (layerPick < 0.74) {
      // Main Fibonacci luminous orb shell
      const t = i / (PARTICLE_COUNT * 0.74)
      const y = 1 - t * 2
      const rSlice = Math.sqrt(Math.max(0, 1 - y * y))
      const theta = goldenAngle * i
      const jitter = 0.96 + rand() * 0.08
      const r = coreRadius * jitter
      bx = Math.cos(theta) * rSlice * r
      by = y * r
      bz = Math.sin(theta) * rSlice * r
    } else if (layerPick < 0.88) {
      // Volumetric inner core for 3D depth
      const u = rand()
      const v = rand()
      const theta = u * Math.PI * 2
      const phi = Math.acos(2 * v - 1)
      const r = coreRadius * (0.35 + Math.cbrt(rand()) * 0.56)
      bx = r * Math.sin(phi) * Math.cos(theta)
      by = r * Math.cos(phi)
      bz = r * Math.sin(phi) * Math.sin(theta)
    } else {
      // Outer gossamer stardust halo ring
      const angle = rand() * Math.PI * 2
      const tilt = (rand() - 0.5) * 0.55
      const r = coreRadius * (1.08 + rand() * 0.22)
      bx = Math.cos(angle) * r
      by = Math.sin(tilt) * r * 0.55 + (rand() - 0.5) * 0.24
      bz = Math.sin(angle) * r
    }

    basePos[i3] = bx
    basePos[i3 + 1] = by
    basePos[i3 + 2] = bz

    positions[i3] = bx
    positions[i3 + 1] = by
    positions[i3 + 2] = bz

    // Helical bloom-out destination for open-palm cloud (inspired by 3D particle tree dispersion).
    const baseLen = Math.max(0.08, Math.hypot(bx, by, bz))
    const nx = bx / baseLen
    const ny = by / baseLen
    const nz = bz / baseLen
    const swirl = (rand() - 0.5) * 1.65 + Math.atan2(bz, bx)
    const expand = variant === 'home' ? 1.45 + rand() * 1.45 : 1.15 + rand() * 0.72
    const radial = Math.hypot(nx, nz) * expand
    let sx = Math.cos(swirl) * radial * scatterScaleX + (rand() - 0.5) * (variant === 'home' ? 0.65 : 0.28)
    let sy = ny * expand * scatterScaleY + (rand() - 0.5) * (variant === 'home' ? 0.55 : 0.28)
    let sz = Math.sin(swirl) * radial * scatterScaleZ + (rand() - 0.5) * (variant === 'home' ? 0.5 : 0.24)
    if (variant === 'coach') {
      const dist = Math.hypot(sx, sy, sz)
      if (dist > maxCoachScatterRadius) {
        const k = maxCoachScatterRadius / dist
        sx *= k
        sy *= k
        sz *= k
      }
    }
    scatterPos[i3] = sx
    scatterPos[i3 + 1] = sy
    scatterPos[i3 + 2] = sz

    phases[i] = rand() * Math.PI * 2
    speeds[i] = 0.65 + rand() * 1.15

    const color = palette[Math.floor(rand() * palette.length)]
    // Brighten core particles slightly for luminous depth.
    const boost = layerPick >= 0.64 && layerPick < 0.84 ? 1.12 : 1.0
    colors[i3] = Math.min(1, color.r * boost)
    colors[i3 + 1] = Math.min(1, color.g * boost)
    colors[i3 + 2] = Math.min(1, color.b * boost)
  }

  return { basePos, scatterPos, phases, speeds, positions, colors }
}

/**
 * Three.js gesture-driven luminous particle orb.
 * - Open palm: smoothly disperses into a swirling 3D particle cloud.
 * - Closed fist: magnetically converges back into a coherent luminous sphere.
 * - Lateral/vertical hand movement: rotates and shifts the cloud smoothly in 3D space.
 */
export function ParticleOrbCanvas({ variant, className, testId, onWebGlError }: ParticleOrbCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const airUi = useAirUi()

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let renderer: THREE.WebGLRenderer | null = null
    let texture: THREE.CanvasTexture | null = null
    let geometry: THREE.BufferGeometry | null = null
    let material: THREE.PointsMaterial | null = null
    let rafId = 0
    let resizeObserver: ResizeObserver | null = null
    let disposed = false

    try {
      const width = Math.max(120, host.clientWidth || 640)
      const height = Math.max(120, host.clientHeight || 640)

      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100)
      camera.position.set(0, 0, variant === 'home' ? 6.1 : 5.45)
      camera.lookAt(0, 0, 0)

      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(width, height, false)
      renderer.setClearColor(0x000000, 0)
      renderer.domElement.className = 'fp-air-orb-webgl'
      host.replaceChildren(renderer.domElement)

      const buffers = buildParticleBuffers(variant)
      geometry = new THREE.BufferGeometry()
      const positionAttr = new THREE.BufferAttribute(buffers.positions, 3)
      geometry.setAttribute('position', positionAttr)
      geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3))

      texture = createGlowSpriteTexture()
      material = new THREE.PointsMaterial({
        size: variant === 'home' ? 0.105 : 0.105,
        sizeAttenuation: true,
        map: texture,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        vertexColors: true,
        blending: THREE.NormalBlending,
      })

      const group = new THREE.Group()
      const points = new THREE.Points(geometry, material)
      group.add(points)
      scene.add(group)

      // Live animation state smoothed every frame via exponential damping.
      let dispersion = 0.08
      let smoothHandX = 0.5
      let smoothHandY = 0.5
      let autoSpin = 0
      let lastTime = performance.now()
      let lastAttrSync = 0

      let targetDispersion = 0.08
      let targetHandX = 0.5
      let targetHandY = 0.5
      let currentGesture = 'none'

      const applyLiveFrame = (frame: ReturnType<NonNullable<typeof airUi>['getLatestFrame']>) => {
        if (!frame.present) {
          targetDispersion = 0.08
          targetHandX = 0.5
          targetHandY = 0.5
          currentGesture = 'none'
        } else {
          targetDispersion = frame.rawDispersion
          targetHandX = frame.handCenter.x
          targetHandY = frame.handCenter.y
          currentGesture = frame.gesture
        }
      }

      if (airUi) {
        applyLiveFrame(airUi.getLatestFrame())
      }
      const unsubscribe = airUi ? airUi.subscribeFrame(applyLiveFrame) : () => undefined

      const handleResize = () => {
        if (!renderer || !host || disposed) return
        const nextW = Math.max(120, host.clientWidth)
        const nextH = Math.max(120, host.clientHeight)
        camera.aspect = nextW / nextH
        camera.updateProjectionMatrix()
        renderer.setSize(nextW, nextH, false)
      }

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(handleResize)
        resizeObserver.observe(host)
      }

      const animate = (now: number) => {
        if (disposed || !renderer || !material) return
        rafId = requestAnimationFrame(animate)
        if (document.hidden) {
          lastTime = now
          return
        }

        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
        lastTime = now
        const t = now * 0.001

        // Slightly snappier gather (fist) than bloom (open palm) for crisp tactile feedback.
        const dispRate = targetDispersion < dispersion ? 7.2 : 5.2
        dispersion += (targetDispersion - dispersion) * (1 - Math.exp(-dispRate * dt))
        const handRate = 6.5
        smoothHandX += (targetHandX - smoothHandX) * (1 - Math.exp(-handRate * dt))
        smoothHandY += (targetHandY - smoothHandY) * (1 - Math.exp(-handRate * dt))

        const handOffsetX = (smoothHandX - 0.5) * 2
        const handOffsetY = (smoothHandY - 0.5) * 2

        autoSpin += dt * (0.28 + dispersion * 0.35)
        group.rotation.y = autoSpin + handOffsetX * 1.15
        group.rotation.x = handOffsetY * 0.45 + Math.sin(t * 0.6) * 0.08
        group.rotation.z = -handOffsetX * 0.18

        // Lateral & vertical follow: bounded on Coach so cloud never clips into side cards or toggle button.
        const shiftGain = variant === 'home' ? 0.55 + dispersion * 0.95 : 0.16 + dispersion * 0.18
        group.position.x = handOffsetX * shiftGain
        group.position.y = -handOffsetY * (variant === 'home' ? 0.22 + dispersion * 0.32 : 0.12 + dispersion * 0.14)

        const { basePos, scatterPos, phases, speeds, positions } = buffers
        const breath = 1 + Math.sin(t * 1.7) * 0.032 * (1 - dispersion * 0.6)
        const swirlAngle = dispersion * 0.85
        const cosSwirl = Math.cos(swirlAngle)
        const sinSwirl = Math.sin(swirlAngle)
        const driftAmp = 0.028 + dispersion * 0.14

        for (let i = 0; i < PARTICLE_COUNT; i += 1) {
          const i3 = i * 3
          const ph = phases[i]
          const sp = speeds[i]

          const bx = basePos[i3] * breath
          const by = basePos[i3 + 1] * breath
          const bz = basePos[i3 + 2] * breath

          const sx = scatterPos[i3]
          const sy = scatterPos[i3 + 1]
          const sz = scatterPos[i3 + 2]

          const lx = bx + (sx - bx) * dispersion
          const ly = by + (sy - by) * dispersion
          const lz = bz + (sz - bz) * dispersion

          // Subtle helical twist as particles bloom open
          const rx = lx * cosSwirl - lz * sinSwirl
          const rz = lx * sinSwirl + lz * cosSwirl

          positions[i3] = rx + Math.sin(t * sp + ph) * driftAmp
          positions[i3 + 1] = ly + Math.cos(t * sp * 0.9 + ph) * driftAmp
          positions[i3 + 2] = rz + Math.sin(t * sp * 0.7 + ph * 1.3) * driftAmp
        }

        positionAttr.needsUpdate = true
        material.size = (variant === 'home' ? 0.105 : 0.105) * (1 + dispersion * 0.22)
        renderer.render(scene, camera)

        // Sync observable attributes at ~10 Hz for E2E verification without thrashing DOM.
        if (now - lastAttrSync >= 100) {
          lastAttrSync = now
          host.dataset.dispersion = dispersion.toFixed(2)
          host.dataset.handGesture = currentGesture
          host.dataset.handX = smoothHandX.toFixed(2)
        }
      }

      host.dataset.dispersion = dispersion.toFixed(2)
      host.dataset.handGesture = currentGesture
      host.dataset.handX = smoothHandX.toFixed(2)
      rafId = requestAnimationFrame(animate)

      return () => {
        disposed = true
        unsubscribe()
        if (rafId) cancelAnimationFrame(rafId)
        resizeObserver?.disconnect()
        geometry?.dispose()
        material?.dispose()
        texture?.dispose()
        renderer?.dispose()
        host.replaceChildren()
      }
    } catch {
      disposed = true
      onWebGlError?.()
      return undefined
    }
  }, [airUi, onWebGlError, variant])

  return (
    <div
      ref={hostRef}
      className={className ? `fp-air-orb-host ${className}` : 'fp-air-orb-host'}
      aria-hidden="true"
      data-testid={testId}
      data-air-orb="particles"
      data-orb-variant={variant}
    />
  )
}

export default ParticleOrbCanvas
