import type { LessonState } from '@formpilot/motion-core/lesson-runner'
import type { render, SyntheticPose } from '@formpilot/motion-core/test/synthetic.js'
import type { PoseFrame } from '../pose/types'

const FULL: Readonly<Record<string, SyntheticPose>> = {
  turnLeft: { turn: -48 }, turnRight: { turn: 44 }, tiltLeft: { roll: -27 }, tiltRight: { roll: 25 }, lookDown: { pitch: -28 }, shrug: { shrug: 0.05 },
}

/** Development only: somebody who follows the lesson, drawn by the same camera model as the tests of motion-core. */
export class LessonFixture {
  private at = 0
  private last = 0
  constructor(private readonly draw: typeof render, private readonly speed: number) {}

  frame(state: LessonState, now: number): PoseFrame {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000)) * this.speed
    this.last = now
    const go = state.move && !state.waiting && state.phase === 'run' && state.movePhase !== 'returning' ? 1 : 0
    this.at = Math.max(0, Math.min(1, this.at + Math.max(-1, Math.min(1, (go - this.at) * 6)) * dt / 1.6))
    const share = this.at * this.at * (3 - 2 * this.at)
    const pose = Object.fromEntries(Object.entries(FULL[state.move ?? ''] ?? {}).map(([key, value]) => [key, (value as number) * share]))
    const result = this.draw({ distance: 0.85, y: 0.02, ...pose }, { width: 1280, height: 720 }) as { landmarks: PoseFrame['landmarks'][]; worldLandmarks: PoseFrame['landmarks'][] }
    return { timestamp: now, landmarks: result.landmarks[0], worldLandmarks: result.worldLandmarks[0], aspect: 16 / 9, confidence: 0.98 }
  }
}
