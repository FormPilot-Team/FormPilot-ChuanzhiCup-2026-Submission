import { normalizePoseFrame } from '../pose/PoseNormalizer'
import type { PoseLandmark } from '../pose/types'
import { CustomActionRecognizer, type RecognizerSnapshot } from '../workshop/recognition/recognizer'
import { LocalStorageCustomActionRepository } from '../workshop/store'
import type { CustomActionDefinition } from '../workshop/types'
import type { GameBinding, WorkshopControlSignal } from './session'

export function playableActions() {
  return new LocalStorageCustomActionRepository().load().actions.filter(a => new CustomActionRecognizer(a).setup.ready)
}

export function gameBinding(gameId: string, actionId: string): GameBinding | undefined {
  if (!actionId || (gameId !== 'archery' && gameId !== 'boating')) return
  return { gameId, slots: {
    [gameId === 'boating' ? 'stroke' : 'fire']: { actionId, signal: 'pulse' },
    progress: { actionId, signal: 'analog' },
  } }
}

export function workshopSignal(actionId: string, snapshot: RecognizerSnapshot): WorkshopControlSignal {
  const visible = snapshot.quality === 'good' && snapshot.progress !== null && Number.isFinite(snapshot.progress)
  return {
    actionId, analog: visible ? Math.max(0, Math.min(1, snapshot.progress!)) : null,
    pulse: visible && !!snapshot.repEvent?.passed,
    holding: visible && snapshot.phase === 'HOLDING', holdMs: visible ? snapshot.holdMs : 0,
  }
}

interface Sample {
  landmarks: PoseLandmark[] | null
  frameTime: number
  imageWidth: number
  imageHeight: number
}

// Use the game's unmodified 33-point camera sample. Never open a second camera or use predicted frames.
export function workshopController(action: CustomActionDefinition, gameId: string) {
  const recognizer = new CustomActionRecognizer(action)
  let count = 0
  let last = -Infinity
  let progress = 0
  let peak = 0
  let peakSamples: number[] = []
  let lastPulse = -Infinity

  function reset() {
    recognizer.reset()
    peakSamples = []
    progress = peak = count = 0
    last = lastPulse = -Infinity
  }

  function update(sample: Sample, options: { amplitude: number; drawSide: string }) {
    const { frameTime: timestamp, landmarks } = sample
    if (!Number.isFinite(timestamp) || timestamp <= last) return []
    if (timestamp - last > 500) reset()
    last = timestamp
    const aspect = sample.imageWidth / sample.imageHeight
    const pose = landmarks?.length === 33 && Number.isFinite(aspect) && aspect > 0
      ? normalizePoseFrame({ timestamp, landmarks, confidence: 1 }) : null
    const snapshot = recognizer.process(pose, timestamp, aspect)
    const signal = workshopSignal(action.id, snapshot)
    if (signal.analog === null) {
      reset()
      return []
    }
    progress = signal.analog
    peak = Math.max(peak, progress)
    if (progress >= 0.7) {
      peakSamples.push(progress)
      if (peakSamples.length > 30) peakSamples.shift()
    }
    const event = snapshot.repEvent
    if (!signal.pulse || !event) {
      if (snapshot.phase === 'READY') { peak = 0; peakSamples = [] }
      return []
    }
    count++
    lastPulse = timestamp
    const ratio = Math.min(1, Math.max(peak, event.peakProgress))
    const variation = peakSamples.length > 1 ? Math.max(...peakSamples) - Math.min(...peakSamples) : null
    peakSamples = []
    peak = 0
    if (gameId === 'boating') {
      return [{ type: count % 2 ? 'STROKE_LEFT' : 'STROKE_RIGHT', timestamp, cycleId: count,
        amplitude: options.amplitude * ratio, durationMs: event.durationMs }]
    }
    // Accuracy remains the original game's result. Control quality depends on the actual range and steadiness.
    return [{ type: 'FIRE', timestamp, side: options.drawSide, attemptId: count,
      drawAmount: ratio, drawRatio: ratio, holdStability: variation === null ? 0 : 1 - variation,
      aim: { x: 0, y: 1 - ratio }, returnMs: event.durationMs }]
  }

  function display(state: Record<string, unknown>) {
    if (gameId === 'archery') {
      return { ...state, drawRatio: progress, holdProgress: progress,
        phase: progress > 0.8 ? 'armed' : progress > 0.1 ? 'draw' : 'wait-ready', hint: action.name }
    }
    const next = count % 2 ? 'right' : 'left'
    const prev = next === 'left' ? 'right' : 'left'
    return { ...state, [next]: { ...state[next] as object, progress, phase: 'out' },
      [prev]: { ...state[prev] as object, lastStrokeAt: lastPulse } }
  }
  return { update, reset, display }
}
