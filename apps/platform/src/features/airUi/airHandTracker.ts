import { buildSyntheticHandLandmarks, type AirGestureKind, type HandLandmark } from './airGestureEngine'

export interface AirUiTestHandState {
  present?: boolean
  gesture?: AirGestureKind
  x?: number
  y?: number
  landmarks?: HandLandmark[]
}

export type AirUiWindow = Window & {
  __airUiTestHand?: AirUiTestHandState | null
}

export interface AirTrackerFrame {
  now: number
  landmarks: readonly HandLandmark[] | null
}

export interface AirHandTrackerCallbacks {
  onReady: () => void
  onFrame: (frame: AirTrackerFrame) => void
  onFallback: () => void
}

interface MediaPipeHandLandmarker {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): { landmarks?: HandLandmark[][] }
  close(): void
}

interface MediaPipeVisionModule {
  FilesetResolver: {
    forVisionTasks(wasmPath: string): Promise<unknown>
  }
  HandLandmarker: {
    createFromOptions(
      vision: unknown,
      options: {
        baseOptions: { modelAssetPath: string }
        runningMode: 'VIDEO'
        numHands: number
        minHandDetectionConfidence: number
        minTrackingConfidence: number
      },
    ): Promise<MediaPipeHandLandmarker>
  }
}

const ISLAND_VISION_MODULE = '/island/hands/vision.mjs'
const ISLAND_HAND_MODEL = '/island/hands/hand.task'
const LOCAL_WASM_ROOT = '/wasm'
/** ~20 fps inference cadence (inside the 15-30 fps budget). */
const INFERENCE_INTERVAL_MS = 50

const activeStoppers = new Set<() => void>()

/** Synchronously stops every running Air UI camera stream (called before leaving Home / AI Coach). */
export function releaseAllAirUiCameras(): void {
  for (const stop of [...activeStoppers]) {
    try {
      stop()
    } catch {
      /* ignore cleanup errors */
    }
  }
}

function getDevTestHand(): AirUiTestHandState | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null
  return (window as AirUiWindow).__airUiTestHand ?? null
}

async function loadLocalHandLandmarker(): Promise<MediaPipeHandLandmarker> {
  const visionUrl = new URL(ISLAND_VISION_MODULE, window.location.origin).href
  const visionModule = (await import(/* @vite-ignore */ visionUrl)) as MediaPipeVisionModule
  const vision = await visionModule.FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT)
  return visionModule.HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: ISLAND_HAND_MODEL },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: 0.55,
    minTrackingConfidence: 0.5,
  })
}

export interface AirHandTrackerHandle {
  stop: () => void
}

/**
 * Starts local hand tracking (or the DEV-only `window.__airUiTestHand` stream when present).
 * Never throws or prompts UI errors on failure: stops tracks and invokes `onFallback`.
 */
export function startAirHandTracker(callbacks: AirHandTrackerCallbacks): AirHandTrackerHandle {
  let stopped = false
  let rafId = 0
  let stream: MediaStream | null = null
  let video: HTMLVideoElement | null = null
  let detector: MediaPipeHandLandmarker | null = null

  const stop = () => {
    if (stopped) return
    stopped = true
    activeStoppers.delete(stop)
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop()
        } catch {
          /* ignore */
        }
      }
      stream = null
    }
    if (video) {
      try {
        video.pause()
        video.srcObject = null
      } catch {
        /* ignore */
      }
      video = null
    }
    if (detector) {
      try {
        detector.close()
      } catch {
        /* ignore */
      }
      detector = null
    }
  }

  activeStoppers.add(stop)

  const runDevTestLoop = () => {
    callbacks.onReady()
    let lastEmit = -Infinity
    const tick = (now: number) => {
      if (stopped) return
      if (!document.hidden && now - lastEmit >= 32) {
        lastEmit = now
        const testHand = getDevTestHand()
        if (!testHand || testHand.present === false || testHand.gesture === 'none') {
          callbacks.onFrame({ now, landmarks: null })
        } else if (testHand.landmarks && testHand.landmarks.length === 21) {
          callbacks.onFrame({ now, landmarks: testHand.landmarks })
        } else {
          const gesture = testHand.gesture ?? 'point'
          const landmarks = buildSyntheticHandLandmarks(gesture, testHand.x ?? 0.5, testHand.y ?? 0.5)
          callbacks.onFrame({ now, landmarks })
        }
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
  }

  const startRealCamera = async () => {
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        stop()
        callbacks.onFallback()
        return
      }
      const media = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: false,
      })
      if (stopped) {
        for (const track of media.getTracks()) track.stop()
        return
      }
      stream = media
      const el = document.createElement('video')
      el.muted = true
      el.playsInline = true
      el.autoplay = true
      el.srcObject = media
      video = el
      await el.play()
      if (stopped) {
        stop()
        return
      }
      const loaded = await loadLocalHandLandmarker()
      if (stopped) {
        loaded.close()
        return
      }
      detector = loaded
      callbacks.onReady()

      let lastInference = -Infinity
      let lastVideoTime = -1
      const tick = (now: number) => {
        if (stopped) return
        if (
          !document.hidden &&
          video &&
          detector &&
          video.readyState >= 2 &&
          now - lastInference >= INFERENCE_INTERVAL_MS &&
          video.currentTime !== lastVideoTime
        ) {
          lastInference = now
          lastVideoTime = video.currentTime
          try {
            const result = detector.detectForVideo(video, now)
            const firstHand = result.landmarks?.[0] ?? null
            callbacks.onFrame({ now, landmarks: firstHand })
          } catch {
            callbacks.onFrame({ now, landmarks: null })
          }
        }
        rafId = requestAnimationFrame(tick)
      }
      rafId = requestAnimationFrame(tick)
    } catch {
      stop()
      callbacks.onFallback()
    }
  }

  if (getDevTestHand() !== null) {
    runDevTestLoop()
  } else {
    void startRealCamera()
  }

  return { stop }
}
