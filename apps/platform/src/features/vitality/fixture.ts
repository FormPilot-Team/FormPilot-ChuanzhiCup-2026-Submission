import type { PoseFrame } from '../pose/types'
import { standingPose } from '../workshop/fixture'
import type { CheckSnapshot } from './protocol'

/** DEV and tests only: a program-made person who follows the check. */
export interface CheckActor {
  /** How far the arms go up, degrees. */
  reach?: number
  /** Milliseconds per squat; 0 = stays standing. */
  squatMs?: number
  depth?: number
  /** Lifts a foot when asked. */
  oneLeg?: boolean
}

const HIP_DOWN = new Set(Array.from({ length: 25 }, (_, index) => index))

export function checkFixtureFrame(state: Pick<CheckSnapshot, 'stage' | 'phase' | 'side'>, now: number, actor: CheckActor = {}): PoseFrame {
  const { reach = 170, squatMs = 2100, depth = 0.3, oneLeg = true } = actor
  const running = state.phase === 'run'
  const wave = (period: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (now % period)) / period)
  const landmarks = standingPose(running && state.stage === 'reach' ? 8 + (reach - 8) * wave(2600) : 8)
  if (running && state.stage === 'squat' && squatMs > 0) {
    const down = depth * 0.36 * wave(squatMs)
    for (const [index, point] of landmarks.entries()) {
      if (HIP_DOWN.has(index)) point.y += down
      if (index === 25 || index === 26) { point.y += down * 0.3; point.x += (index === 25 ? 1 : -1) * down * 0.35 }
    }
  }
  if (running && state.stage === 'balance') {
    const sway = Math.sin(now / 700) * 0.006
    for (const point of landmarks) point.x += sway
    const foot = state.side === 1 ? [26, 28, 30, 32] : [25, 27, 29, 31]
    if (oneLeg) for (const index of foot) landmarks[index].y -= index === foot[0] ? 0.045 : 0.1
  }
  return { timestamp: now, landmarks, confidence: 0.98 }
}
