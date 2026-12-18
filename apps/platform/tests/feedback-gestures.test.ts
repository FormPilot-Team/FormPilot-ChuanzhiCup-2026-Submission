import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createExerciseDemoPoseFrame, createGestureDemoPoseFrame, type DemoGesture } from '../src/data/demoPose'
import { FEEDBACK_GESTURE_HOLD_MS, FEEDBACK_STILL_TOLERANCE, GestureRuntimeController } from '../src/features/gesture/GestureRuntimeController'
import { DEFAULT_GESTURE_HOLD_CONFIG } from '../src/features/gesture/GestureHoldController'
import { detectHandsOnHipsGesture, detectPauseGesture, detectRaisedHandGesture, detectStartGesture } from '../src/features/gesture/gestureDetection'
import { normalizePoseFrame } from '../src/features/pose/PoseNormalizer'
import type { PoseFrame } from '../src/features/pose/types'
import { FEEDBACK_GESTURES_ENABLED, USER_FEEDBACK_ENABLED } from '../src/features/adaptiveTraining/feedbackAvailability'
import { EXERCISES, coachPoseFrame, exerciseFrames, holdFrames, positiveCases, runStream } from '../scripts/adaptive-training/gestures/falseTriggers'

const base = createExerciseDemoPoseFrame('squat', 0)
const pose = (gesture: DemoGesture, timestamp = 0, frame?: PoseFrame) => {
  const p = normalizePoseFrame(frame ?? createGestureDemoPoseFrame(timestamp, gesture, base))
  if (!p) throw new Error('fixture must normalize')
  return p
}
const mirrored = (gesture: DemoGesture) => {
  const f = createGestureDemoPoseFrame(0, gesture, base)
  return pose(gesture, 0, { ...f, landmarks: f.landmarks.map(l => ({ ...l, x: 1 - l.x })) })
}
const detectors = (p: ReturnType<typeof pose>) => [detectStartGesture(p), detectPauseGesture(p), detectRaisedHandGesture(p), detectHandsOnHipsGesture(p)]
const active = (controller: GestureRuntimeController, gesture: DemoGesture, t: number, frame?: PoseFrame) =>
  controller.update({ courseState: 'ACTIVE', framingValid: true, pose: pose(gesture, t, frame ? { ...frame, timestamp: t } : undefined) })

describe('反馈手势 · 识别', () => {
  it('each gesture is recognised by its own detector only, mirrored too', () => {
    expect(detectors(pose('confused'))).toEqual([false, false, true, false])
    expect(detectors(pose('tired'))).toEqual([false, false, false, true])
    expect(detectors(mirrored('confused'))).toEqual([false, false, true, false])
    expect(detectors(mirrored('tired'))).toEqual([false, false, false, true])
    for (const g of ['none', 'start', 'pause'] as const) {
      expect(detectRaisedHandGesture(pose(g)), g).toBe(false)
      expect(detectHandsOnHipsGesture(pose(g)), g).toBe(false)
    }
  })
  it('rejects low-confidence landmarks', () => {
    const f = createGestureDemoPoseFrame(0, 'confused', base)
    const low = { ...f, confidence: 0.4, landmarks: f.landmarks.map(l => ({ ...l, visibility: 0.4, presence: 0.4 })) }
    expect(detectRaisedHandGesture(pose('confused', 0, low))).toBe(false)
  })
})

describe('反馈手势 · 控制器', () => {
  it('is off unless asked for: the raised hand is ignored and nothing else changes', () => {
    const c = new GestureRuntimeController()
    for (let t = 0; t <= 3000; t += 100) {
      const s = active(c, 'confused', t)
      expect(s.action).toBe('pause')
      expect(s.triggered).toBeUndefined()
    }
  })
  it('fires 没看懂 after 1.5 s and 累了 after 2 s, once until the hand comes down', () => {
    expect(FEEDBACK_GESTURE_HOLD_MS).toEqual({ confused: 1500, tired: 2000 })
    const c = new GestureRuntimeController(DEFAULT_GESTURE_HOLD_CONFIG, { feedback: true })
    expect(active(c, 'confused', 0).action).toBe('confused')
    expect(active(c, 'confused', 1499).triggered).toBeUndefined()
    expect(active(c, 'confused', 1500).triggered).toBe('confused')
    // 手还举着：不重复触发，也不当作训练动作
    for (let t = 1600; t <= 6000; t += 200) {
      const s = active(c, 'confused', t)
      expect(s.triggered).toBeUndefined()
      expect(s.holding).toBe(true)
    }
    active(c, 'none', 6100)
    expect(active(c, 'tired', 6200).action).toBe('tired')
    expect(active(c, 'tired', 8199).triggered).toBeUndefined()
    expect(active(c, 'tired', 8200).triggered).toBe('tired')
  })
  it('restarts the hold when the body moves (stepping, squatting)', () => {
    const c = new GestureRuntimeController(DEFAULT_GESTURE_HOLD_CONFIG, { feedback: true })
    const still = createGestureDemoPoseFrame(0, 'tired', base)
    const shifted = { ...still, landmarks: still.landmarks.map(l => ({ ...l, y: l.y + 0.24 * (FEEDBACK_STILL_TOLERANCE + 0.05) })) }
    active(c, 'tired', 0, still)
    active(c, 'tired', 1500, still)
    expect(active(c, 'tired', 1600, shifted).progress).toBe(0)
    expect(active(c, 'tired', 2100, shifted).triggered).toBeUndefined()
    expect(active(c, 'tired', 3600, shifted).triggered).toBe('tired')
  })
  it('only listens while training is active', () => {
    const c = new GestureRuntimeController(DEFAULT_GESTURE_HOLD_CONFIG, { feedback: true })
    for (const courseState of ['PREPARING', 'PAUSED', 'COUNTDOWN'] as const) {
      for (let t = 0; t <= 3000; t += 100) {
        const s = c.update({ courseState, framingValid: true, pose: pose('confused', t) })
        expect(s.triggered).not.toBe('confused')
      }
    }
  })
  it('the crossed-arms pause still works with feedback gestures on', () => {
    const c = new GestureRuntimeController(DEFAULT_GESTURE_HOLD_CONFIG, { feedback: true })
    expect(active(c, 'pause', 0).action).toBe('pause')
    expect(active(c, 'pause', 1200).triggered).toBe('pause')
  })
  it('is on in the product together with the buttons', () => {
    expect(FEEDBACK_GESTURES_ENABLED).toBe(USER_FEEDBACK_ENABLED)
    expect(USER_FEEDBACK_ENABLED).toBe(true)
  })
})

describe('反馈手势 · 误触发与识别（G1–G4）', () => {
  it('G1: never fires during the six synthetic exercises (1 min each here; 3 min in the check)', () => {
    for (const id of EXERCISES) {
      const r = runStream(exerciseFrames(id, 60), 16 / 9)
      expect(r.triggers.confused + r.triggers.tired, id).toBe(0)
    }
  })
  it('G2: never fires on the six coach key poses held still for 5 s', () => {
    for (const name of ['knee-raise', 'lateral-raise', 'overhead-raise', 'shoulder-rotation', 'squat', 'step-jack']) {
      const json = JSON.parse(readFileSync(resolve(__dirname, `../public/assets/coach-${name}.pose.json`), 'utf8'))
      const { frame, aspect } = coachPoseFrame(json)
      const r = runStream(holdFrames(frame, 5, name.length), aspect)
      expect(r.triggers.confused + r.triggers.tired, name).toBe(0)
    }
  })
  it('G3/G4: recognised under position, distance, aspect, mirror and jitter; never from standing or hands together', () => {
    const cases = positiveCases(80, 7)
    for (const c of cases) {
      if (c.expected) expect(c.triggered, c.gesture).toEqual([c.expected])
      else expect(c.triggered.filter(k => k === 'confused' || k === 'tired'), c.gesture).toEqual([])
    }
  })
  it('the recorded check passed every gate', () => {
    const check = JSON.parse(readFileSync(resolve(__dirname, '../docs/adaptive-training/gesture-check.json'), 'utf8'))
    expect(check.pass).toBe(true)
    expect(check.recognition.confused.recognised).toBeGreaterThanOrEqual(0.98)
    expect(check.recognition.tired.recognised).toBeGreaterThanOrEqual(0.98)
  })
})
