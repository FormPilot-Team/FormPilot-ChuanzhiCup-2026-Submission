import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { BONES, BUST_FLOOR, sculptFigure, type FigureKind } from '../../features/particleCoach/figure'
import { CoachRig, PoseFollower, type CoachPose } from '../../features/particleCoach/pose'
import { cn } from '../../lib/cn'

export type CoachTone = 'blue' | 'violet' | 'mint'

interface ParticleCoachProps {
  /** The whole figure, or head and shoulders for close-up lessons. */
  kind: FigureKind
  /** Asked for every picture: what the coach is doing now. */
  pose: (now: number) => CoachPose
  /** Extra light on the figure, 0–1: a held stretch, a finished count. */
  glow?: (now: number) => number
  tone?: CoachTone
  label: string
  className?: string
  testId?: string
}

const TONES: Readonly<Record<CoachTone, { deep: string; light: string; rim: string }>> = {
  blue: { deep: '#3d82f5', light: '#d3edff', rim: '#8fd3ff' },
  violet: { deep: '#7f68f5', light: '#e8e0ff', rim: '#b7a4ff' },
  mint: { deep: '#25aea3', light: '#d2fff3', rim: '#91e6d2' },
}
/** `near`: the camera comes closer while no arm is up over the head. */
const VIEWS: Readonly<Record<FigureKind, { fov: number; y: number; height: number; width: number; dot: number; near?: { y: number; height: number; width: number } }>> = {
  body: { fov: 26, y: 1.03, height: 2.32, width: 1.5, dot: 0.0098, near: { y: 0.9, height: 1.9, width: 1.12 } },
  bust: { fov: 24, y: 1.505, height: 0.62, width: 0.56, dot: 0.0047 },
}

const VERTEX = `
attribute vec3 aNormal;
attribute vec3 aBones;
attribute vec3 aWeights;
attribute float aLift;
attribute float aSeed;
uniform mat4 uBones[${BONES.length}];
uniform float uTime, uScale, uDot, uAppear, uFloor, uSolid, uShrug, uBreath;
varying float vShade, vRim, vAlpha;
void main() {
  mat4 bone = uBones[int(aBones.x + 0.5)] * aWeights.x + uBones[int(aBones.y + 0.5)] * aWeights.y + uBones[int(aBones.z + 0.5)] * aWeights.z;
  vec4 world = modelMatrix * bone * vec4(position, 1.0);
  vec3 normal = normalize(mat3(modelMatrix) * mat3(bone) * aNormal);
  world.y += aLift * (0.05 * uShrug + 0.007 * uBreath);
  float chest = smoothstep(1.08, 1.26, position.y) * (1.0 - smoothstep(1.36, 1.44, position.y)) * step(abs(position.x), 0.17);
  world.xyz += normal * chest * 0.011 * uBreath;
  float a = aSeed * 6.2831;
  // The figure gathers out of drifting dust, each grain in its own time.
  float gather = smoothstep(0.0, 1.0, clamp(uAppear * 1.6 - aSeed * 0.6, 0.0, 1.0));
  world.xyz += (1.0 - gather) * vec3(sin(a * 3.0) * 0.5, cos(a * 5.0) * 0.35 - 0.1, cos(a * 7.0) * 0.4);
  world.xyz += normal * 0.0009 * sin(uTime * 1.7 + a * 4.0);
  // The lower edge of a bust runs out like sand.
  float edge = 1.0 - smoothstep(uFloor, uFloor + 0.11, position.y);
  world.y -= edge * (0.03 + 0.09 * fract(aSeed * 13.0 + uTime * 0.07));
  world.xz += edge * 0.02 * vec2(sin(a * 9.0 + uTime * 0.4), cos(a * 6.0));
  vec4 view = viewMatrix * world;
  vec3 eye = normalize(-view.xyz);
  float facing = dot(normalize(mat3(viewMatrix) * normal), eye);
  float key = max(dot(normal, normalize(vec3(-0.55, 0.62, 0.62))), 0.0);
  float fill = max(dot(normal, normalize(vec3(0.75, 0.1, 0.5))), 0.0);
  vShade = 0.1 + 0.78 * pow(key, 1.25) + 0.22 * fill;
  vRim = pow(1.0 - clamp(facing, 0.0, 1.0), 2.6);
  vAlpha = smoothstep(-0.02, 0.22, facing) * (1.0 - edge * (0.55 + 0.4 * aSeed)) * mix(0.12, 1.0, gather);
  // The unseen first pass lays a closed skin just under the dots, so an arm hides what is behind it.
  if (uSolid > 0.5) {
    view.xyz -= eye * 0.012;
    gl_Position = projectionMatrix * view;
    gl_PointSize = facing > -0.1 && gather > 0.95 && edge < 0.4 ? uDot * uScale / -view.z * 2.1 : 0.0;
    return;
  }
  gl_Position = projectionMatrix * view;
  gl_PointSize = uDot * uScale / -view.z * (0.66 + 0.42 * vShade + 0.3 * vRim) * (0.88 + 0.24 * aSeed);
}`

const FRAGMENT = `
precision highp float;
uniform vec3 uDeep, uLight, uRim;
uniform float uGlow, uSolid;
varying float vShade, vRim, vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (uSolid > 0.5) { if (d > 1.0) discard; gl_FragColor = vec4(0.0); return; }
  float dot = 1.0 - smoothstep(0.55, 1.0, d);
  float alpha = dot * vAlpha * (0.5 + 0.6 * vShade + 0.6 * vRim);
  if (alpha < 0.012) discard;
  vec3 color = mix(uDeep, uLight, smoothstep(0.1, 0.9, vShade)) + uRim * vRim * 0.7;
  gl_FragColor = vec4(color * (1.0 + 0.45 * uGlow), min(1.0, alpha * (1.0 + 0.5 * uGlow)));
}`

/**
 * A coach made of light: a figure sculpted by our own code, drawn as points on the graphics card. It stands opposite the
 * person like a mirror and shows each movement as it is asked for.
 */
export function ParticleCoach({ kind, pose, glow, tone = 'blue', label, className, testId = 'particle-coach' }: ParticleCoachProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ pose, glow })
  latest.current = { pose, glow }
  const uniformsRef = useRef<Record<string, { value: unknown }> | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const colors = TONES[tone]
    const uniforms = uniformsRef.current
    if (!uniforms) return
    ;(uniforms.uDeep.value as THREE.Color).set(colors.deep)
    ;(uniforms.uLight.value as THREE.Color).set(colors.light)
    ;(uniforms.uRim.value as THREE.Color).set(colors.rim)
  }, [tone])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const view = VIEWS[kind]
    const colors = TONES[tone]
    let renderer: THREE.WebGLRenderer | undefined
    let geometry: THREE.BufferGeometry | undefined
    let materials: THREE.ShaderMaterial[] = []
    let raf = 0
    let gone = false
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'high-performance' })
    } catch {
      setFailed(true)
      return
    }
    const gl = renderer
    gl.setClearColor(0x000000, 0)
    gl.domElement.className = 'size-full'
    gl.domElement.setAttribute('aria-hidden', 'true')
    host.replaceChildren(gl.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(view.fov, 1, 0.1, 20)
    const rig = new CoachRig()
    const follower = new PoseFollower()
    const uniforms = {
      uBones: { value: rig.apply({}) }, uTime: { value: 0 }, uScale: { value: 1 }, uDot: { value: view.dot }, uAppear: { value: 0 }, uShrug: { value: 0 }, uBreath: { value: 0 },
      uFloor: { value: kind === 'bust' ? BUST_FLOOR : -1 }, uGlow: { value: 0 },
      uDeep: { value: new THREE.Color(colors.deep) }, uLight: { value: new THREE.Color(colors.light) }, uRim: { value: new THREE.Color(colors.rim) },
    }
    uniformsRef.current = uniforms
    let near = view.near ? 1 : 0
    let half = 1
    const place = () => {
      const part = (far: number, close: number | undefined) => far + ((close ?? far) - far) * near
      const y = part(view.y, view.near?.y)
      camera.position.set(0, y, Math.max(part(view.height, view.near?.height) / 2 / half, part(view.width, view.near?.width) / 2 / (half * camera.aspect)))
      camera.lookAt(0, y, 0)
    }
    const fit = () => {
      const width = Math.max(60, host.clientWidth), height = Math.max(60, host.clientHeight)
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      half = Math.tan((view.fov * Math.PI) / 360)
      camera.aspect = width / height
      place()
      camera.updateProjectionMatrix()
      gl.setPixelRatio(ratio)
      gl.setSize(width, height, false)
      // Pixels per metre at one metre: points keep their real size at any window size.
      uniforms.uScale.value = (height * ratio) / (2 * half)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(host)
    void sculptFigure(kind).then((cloud) => {
      if (gone) return
      geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3))
      geometry.setAttribute('aNormal', new THREE.BufferAttribute(cloud.normals, 3))
      geometry.setAttribute('aBones', new THREE.BufferAttribute(cloud.bones, 3))
      geometry.setAttribute('aWeights', new THREE.BufferAttribute(cloud.weights, 3))
      geometry.setAttribute('aLift', new THREE.BufferAttribute(cloud.lifts, 1))
      geometry.setAttribute('aSeed', new THREE.BufferAttribute(cloud.seeds, 1))
      const shape = geometry
      const layer = (solid: boolean) => {
        const material = new THREE.ShaderMaterial({
          uniforms: { ...uniforms, uSolid: { value: solid ? 1 : 0 } }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
          transparent: true, depthTest: true, depthWrite: solid, colorWrite: !solid, blending: THREE.NormalBlending,
        })
        const points = new THREE.Points(shape, material)
        points.frustumCulled = false
        points.renderOrder = solid ? 0 : 1
        scene.add(points)
        return material
      }
      materials = [layer(true), layer(false)]
      const born = performance.now()
      host.dataset.ready = 'true'
      const draw = () => {
        raf = requestAnimationFrame(draw)
        if (document.hidden) return
        const now = performance.now()
        const next = follower.follow(latest.current.pose(now), now)
        rig.apply(next)
        if (view.near) {
          const up = Math.min(1, Math.max(0, (Math.max(next.armLeft ?? 0, next.armRight ?? 0) - 78) / 50))
          near += (1 - up - near) * 0.07
          place()
        }
        uniforms.uShrug.value = next.shrug ?? 0
        uniforms.uBreath.value = next.breath ?? 0
        uniforms.uTime.value = (now - born) / 1000
        uniforms.uAppear.value = Math.min(1, (now - born) / 1500)
        uniforms.uGlow.value = latest.current.glow?.(now) ?? 0
        gl.render(scene, camera)
      }
      draw()
    })
    return () => {
      gone = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      geometry?.dispose()
      materials.forEach((material) => material.dispose())
      gl.dispose()
      gl.forceContextLoss()
      uniformsRef.current = null
      host.replaceChildren()
      delete host.dataset.ready
    }
    // The tone is applied above without rebuilding the figure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  return <div ref={hostRef} role="img" aria-label={label} className={cn('particle-coach', className)} data-testid={testId} data-failed={failed || undefined} />
}
