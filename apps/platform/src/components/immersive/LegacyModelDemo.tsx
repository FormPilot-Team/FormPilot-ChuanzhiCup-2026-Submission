import { useEffect, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { ResolvedDemo } from '../../features/demo/demoPresenter'
import { createLegacyRig } from '../../features/demo/legacyRig'
import { mapLegacyTargets, sampleLegacyPose } from '../../features/demo/legacyPose'
import { loadReferenceTrack, type ReferenceTrack } from '../../features/routines/followAlong/referenceTrack'
import { parseWorldTrack, sampleWorldPose, mapWorldTargets, type WorldPoseTrack } from '../../features/demo/worldPose'

interface Props {
  demo: ResolvedDemo
  masterRef: RefObject<HTMLVideoElement | null>
  durationSeconds: number
  alignedTo: string
  onReady: (source: string | null) => void
  onFailure: (source: string) => void
  visible: boolean
}

function disposeModel(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>()
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    node.geometry.dispose()
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      for (const property of Object.values(material)) if (property instanceof THREE.Texture) textures.add(property)
      material.dispose()
    }
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose()
  })
  for (const texture of textures) {
    const bitmap = texture.source.data as { close?: () => void } | undefined
    bitmap?.close?.()
    texture.dispose()
  }
}

/** Local PR #63 mesh driven by 2D references or display-only inferred world poses on the unchanged video clock. */
export default function LegacyModelDemo({ demo, masterRef, durationSeconds, alignedTo, onReady, onFailure, visible }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current, master = masterRef.current
    if (!canvas || !master || !demo.poseTrackSrc) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
    } catch { onFailure(demo.src); return }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.setClearColor(0x000000, 0)
    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-2, 2, 2.1, -0.15, 0.01, 30)
    camera.position.set(0, 0.975, 5)
    camera.lookAt(0, 0.975, 0)
    scene.add(new THREE.HemisphereLight(0xe9f5ff, 0x65718a, 2.4))
    const key = new THREE.DirectionalLight(0xfff0df, 3)
    key.position.set(-3, 4, 5)
    scene.add(key)
    const fill = new THREE.DirectionalLight(0xc8e9ff, 1.5)
    fill.position.set(3, 2, 2)
    scene.add(fill)
    const body = new THREE.Group()
    scene.add(body)
    let disposed = false, failed = false, shown = false, frame = 0, frames = 0
    let model: THREE.Object3D | undefined, rig: ReturnType<typeof createLegacyRig> | undefined
    let track: ReferenceTrack | undefined, worldTrack: WorldPoseTrack | undefined, lastTime = -1
    const controller = new AbortController()
    const setShown = (next: boolean) => {
      if (next === shown || disposed) return
      shown = next
      onReady(next ? demo.src : null)
    }
    const fail = () => {
      if (disposed || failed) return
      failed = true
      setShown(false)
      onFailure(demo.src)
    }
    const lost = (event: Event) => { event.preventDefault(); fail() }
    canvas.addEventListener('webglcontextlost', lost)
    const resize = () => {
      const width = canvas.clientWidth, height = canvas.clientHeight
      if (!width || !height || disposed) return
      const halfHeight = 1.125
      camera.left = -halfHeight * width / height
      camera.right = halfHeight * width / height
      camera.top = halfHeight
      camera.bottom = -halfHeight
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      lastTime = -1
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    const foot = new THREE.Vector3()
    const render = () => {
      if (disposed || failed) return
      const seconds = master.currentTime
      if (model && rig && (track || worldTrack) && (seconds !== lastTime || !shown)) {
        lastTime = seconds
        canvas.dataset.poseTime = seconds.toFixed(3)
        const sample = track && sampleLegacyPose(track, seconds)
        const worldSample = worldTrack && sampleWorldPose(worldTrack, seconds)
        const targets = worldTrack ? worldSample && mapWorldTargets(worldSample) : sample && mapLegacyTargets(sample.landmarks, sample.aspect)
        canvas.dataset.poseSource = worldTrack ? 'world-3d' : 'image-2d'
        // An occluded limb cannot be reconstructed from a 2D projection; show the real demonstration instead.
        const complete = targets && ['spine', 'upperArmL', 'forearmL', 'upperArmR', 'forearmR', 'thighL', 'shinL', 'thighR', 'shinR'].every((bone) => bone in targets.directions)
        canvas.dataset.poseValid = complete ? 'true' : 'false'
        if (complete && targets) {
          try {
            body.position.y = 0
            rig.apply(targets)
            body.updateMatrixWorld(true)
            const leftFoot = model.getObjectByName('foot_l'), rightFoot = model.getObjectByName('foot_r')
            if (leftFoot && rightFoot) {
              const low = Math.min(leftFoot.getWorldPosition(foot).y, rightFoot.getWorldPosition(foot).y)
              body.position.y = 0.04 - low
            }
            renderer.render(scene, camera)
            canvas.dataset.frames = String(++frames)
            canvas.dataset.bodyYaw = String(targets.bodyYaw ?? 0)
            if (import.meta.env.DEV) {
              const names = ['upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r']
              canvas.dataset.joints = JSON.stringify(Object.fromEntries(names.map((name) => [name, model!.getObjectByName(name)?.getWorldPosition(new THREE.Vector3()).toArray()])))
            }
            setShown(true)
          } catch { fail() }
        } else { setShown(false) }
      }
      frame = requestAnimationFrame(render)
    }
    frame = requestAnimationFrame(render)
    const timeout = window.setTimeout(() => { if (!rig || !track && !worldTrack) fail() }, 15_000)
    void (async () => {
      try {
        const [response, reference] = await Promise.all([
          fetch(demo.src, { signal: controller.signal, mode: 'same-origin', redirect: 'error' }),
          demo.worldTrackSrc ? fetch(demo.worldTrackSrc, { signal: controller.signal, mode: 'same-origin', redirect: 'error' })
            .then(async (response) => response.ok ? parseWorldTrack(await response.json()) : null)
            : loadReferenceTrack(demo.poseTrackSrc!),
        ])
        const source = reference && ('sourceVideo' in reference ? reference.sourceVideo : reference.asset)
        if (!response.ok || !reference || source !== alignedTo || Math.abs(reference.duration - durationSeconds) > 0.5) throw new Error('Legacy source mismatch')
        const data = await response.arrayBuffer()
        if (disposed) return
        const gltf = await new GLTFLoader().parseAsync(data, '/assets/digital-human/')
        if (disposed) { disposeModel(gltf.scene); return }
        model = gltf.scene
        // The old export marks these fully opaque textures as BLEND. Restore depth writing
        // so the back of the mouth cannot draw through the face. Hair/lashes keep their alpha.
        model.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return
          for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
            if (/\.(body|shoes05|female_sportsuit01)$/.test(material.name)) {
              material.transparent = false
              material.opacity = 1
              material.depthWrite = true
              material.needsUpdate = true
            }
          }
        })
        body.add(model)
        rig = createLegacyRig(model)
        if ('sourceVideo' in reference) worldTrack = reference
        else track = reference
        window.clearTimeout(timeout)
      } catch { if (!disposed) fail() }
    })()
    return () => {
      disposed = true
      controller.abort()
      window.clearTimeout(timeout)
      cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      onReady(null)
      if (model) disposeModel(model)
      scene.clear()
      renderer.dispose()
    }
  }, [demo.src, demo.poseTrackSrc, demo.worldTrackSrc, masterRef, durationSeconds, alignedTo, onReady, onFailure])
  return <div className="imm-digital-human-layer" style={{ opacity: visible ? 1 : 0 }} aria-hidden="true">
    <canvas ref={canvasRef} className="imm-digital-picture" data-testid="routine-legacy-canvas" data-pose-valid="false" data-frames="0" />
  </div>
}
