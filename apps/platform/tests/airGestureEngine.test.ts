import { describe, expect, it } from 'vitest'
import {
  AIR_CLICK_COOLDOWN_MS,
  AIR_DWELL_MS,
  AIR_HAND_LOST_MS,
  AIR_PINCH_HOLD_MS,
  AirClickController,
  buildSyntheticHandLandmarks,
  classifyHandLandmarks,
  mapCameraToScreen,
  mapScreenToCamera,
  type HandLandmark,
} from '../src/features/airUi/airGestureEngine'

describe('airGestureEngine: coordinate mapping and gesture classification', () => {
  it('maps camera coordinates symmetrically with mirroring and ergonomic edge margins', () => {
    const cam = mapScreenToCamera(0.75, 0.25)
    const back = mapCameraToScreen(cam.x, cam.y)
    expect(back.x).toBeCloseTo(0.75, 5)
    expect(back.y).toBeCloseTo(0.25, 5)

    // Clamps outside comfortable active box cleanly to [0, 1].
    expect(mapCameraToScreen(0.99, 0.01)).toEqual({ x: 0, y: 0 })
    expect(mapCameraToScreen(0.01, 0.99)).toEqual({ x: 1, y: 1 })
  })

  it('classifies synthetic open palm, closed fist, pinch, and pointing gestures', () => {
    const open = classifyHandLandmarks(buildSyntheticHandLandmarks('open', 0.65, 0.4))
    expect(open.valid).toBe(true)
    expect(open.gesture).toBe('open')
    expect(open.rawDispersion).toBe(1)
    expect(open.pointerRaw.x).toBeCloseTo(0.65, 3)
    expect(open.pointerRaw.y).toBeCloseTo(0.4, 3)

    const fist = classifyHandLandmarks(buildSyntheticHandLandmarks('fist', 0.35, 0.55))
    expect(fist.valid).toBe(true)
    expect(fist.gesture).toBe('fist')
    expect(fist.rawDispersion).toBe(0)

    const pinch = classifyHandLandmarks(buildSyntheticHandLandmarks('pinch', 0.5, 0.5))
    expect(pinch.valid).toBe(true)
    expect(pinch.gesture).toBe('pinch')
    expect(pinch.pinchRatio).toBeLessThan(0.36)

    const point = classifyHandLandmarks(buildSyntheticHandLandmarks('point', 0.2, 0.8))
    expect(point.valid).toBe(true)
    expect(point.gesture).toBe('point')
    expect(point.pointerRaw.x).toBeCloseTo(0.2, 3)
    expect(point.pointerRaw.y).toBeCloseTo(0.8, 3)
  })

  it('tracks lateral hand movement via mirrored palm center', () => {
    const left = classifyHandLandmarks(buildSyntheticHandLandmarks('open', 0.2, 0.5))
    const right = classifyHandLandmarks(buildSyntheticHandLandmarks('open', 0.8, 0.5))
    expect(right.palmCenter.x).toBeGreaterThan(left.palmCenter.x + 0.35)
  })

  it('handles missing or malformed landmarks safely', () => {
    expect(classifyHandLandmarks(null).valid).toBe(false)
    expect(classifyHandLandmarks([]).gesture).toBe('none')
    const malformed: HandLandmark[] = Array.from({ length: 21 }, () => ({ x: Number.NaN, y: 0.5 }))
    expect(classifyHandLandmarks(malformed).valid).toBe(false)
  })
})

describe('airGestureEngine: click confirmation and anti-mistouch', () => {
  it('confirms a click after holding pinch over a target and enforces post-click cooldown', () => {
    const ctrl = new AirClickController()
    const pos = { x: 0.5, y: 0.5 }

    // Initial hover (not pinching yet)
    const s0 = ctrl.step({ now: 0, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'btn-start' })
    expect(s0.visible).toBe(true)
    expect(s0.confirmedTargetId).toBeNull()

    // Brief single-frame pinch (< AIR_PINCH_HOLD_MS) must NOT fire click (anti-mistouch)
    const s1 = ctrl.step({ now: 60, present: true, gesture: 'pinch', pointerRaw: pos, hoveredTargetId: 'btn-start' })
    expect(s1.confirmedTargetId).toBeNull()
    expect(s1.pinchProgress).toBeGreaterThan(0)
    expect(s1.pinchProgress).toBeLessThan(1)

    // Holding pinch past AIR_PINCH_HOLD_MS confirms click
    const s2 = ctrl.step({
      now: 60 + AIR_PINCH_HOLD_MS,
      present: true,
      gesture: 'pinch',
      pointerRaw: pos,
      hoveredTargetId: 'btn-start',
    })
    expect(s2.confirmedTargetId).toBe('btn-start')
    expect(s2.confirmedBy).toBe('pinch')
    expect(s2.cooldownActive).toBe(true)

    // Continued pinch during cooldown must NOT double-trigger
    const s3 = ctrl.step({
      now: 60 + AIR_PINCH_HOLD_MS + 200,
      present: true,
      gesture: 'pinch',
      pointerRaw: pos,
      hoveredTargetId: 'btn-start',
    })
    expect(s3.confirmedTargetId).toBeNull()
    expect(s3.cooldownActive).toBe(true)

    // Release pinch, wait past cooldown, and pinch again -> allowed
    ctrl.step({
      now: 60 + AIR_PINCH_HOLD_MS + AIR_CLICK_COOLDOWN_MS + 10,
      present: true,
      gesture: 'point',
      pointerRaw: pos,
      hoveredTargetId: 'btn-start',
    })
    ctrl.step({
      now: 60 + AIR_PINCH_HOLD_MS + AIR_CLICK_COOLDOWN_MS + 50,
      present: true,
      gesture: 'pinch',
      pointerRaw: pos,
      hoveredTargetId: 'btn-start',
    })
    const s4 = ctrl.step({
      now: 60 + AIR_PINCH_HOLD_MS + AIR_CLICK_COOLDOWN_MS + 50 + AIR_PINCH_HOLD_MS,
      present: true,
      gesture: 'pinch',
      pointerRaw: pos,
      hoveredTargetId: 'btn-start',
    })
    expect(s4.confirmedTargetId).toBe('btn-start')
    expect(s4.confirmedBy).toBe('pinch')
  })

  it('confirms a click after ~0.8 s steady dwell and does not spam clicks while staying on target', () => {
    const ctrl = new AirClickController()
    const pos = { x: 0.4, y: 0.6 }

    let t = 0
    ctrl.step({ now: t, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'card-routines' })

    // Advance 400 ms -> halfway progress, no click yet
    for (let i = 0; i < 4; i += 1) {
      t += 100
      const snap = ctrl.step({ now: t, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'card-routines' })
      expect(snap.confirmedTargetId).toBeNull()
    }
    const mid = ctrl.step({ now: t, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'card-routines' })
    expect(mid.dwellProgress).toBeCloseTo(400 / AIR_DWELL_MS, 2)

    // Reach 800 ms -> fires dwell click
    let fired = false
    for (let i = 0; i < 4; i += 1) {
      t += 100
      const snap = ctrl.step({ now: t, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'card-routines' })
      if (snap.confirmedTargetId === 'card-routines') {
        expect(snap.confirmedBy).toBe('dwell')
        fired = true
      }
    }
    expect(fired).toBe(true)

    // Staying on the same target after cooldown should NOT re-fire until user moves off target
    for (let i = 0; i < 16; i += 1) {
      t += 120
      const snap = ctrl.step({ now: t, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'card-routines' })
      expect(snap.confirmedTargetId).toBeNull()
    }
  })

  it('resets dwell when switching targets, ignores dwell on fist, and hides cursor when hand leaves', () => {
    const ctrl = new AirClickController()
    const pos = { x: 0.5, y: 0.5 }

    ctrl.step({ now: 0, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'a' })
    ctrl.step({ now: 150, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'a' })
    const moved = ctrl.step({ now: 300, present: true, gesture: 'point', pointerRaw: pos, hoveredTargetId: 'b' })
    expect(moved.dwellProgress).toBeLessThan(0.3)

    // Closed fist (gathering particles) must not accumulate dwell click
    let t = 400
    for (let i = 0; i < 10; i += 1) {
      t += 120
      const snap = ctrl.step({ now: t, present: true, gesture: 'fist', pointerRaw: pos, hoveredTargetId: 'b' })
      expect(snap.confirmedTargetId).toBeNull()
      expect(snap.dwellProgress).toBe(0)
    }

    // Hand disappears -> cursor immediately invisible, progress reset
    const lost = ctrl.step({ now: t + AIR_HAND_LOST_MS + 50, present: false, gesture: 'none', pointerRaw: null, hoveredTargetId: null })
    expect(lost.visible).toBe(false)
    expect(lost.pointer).toBeNull()
    expect(lost.dwellProgress).toBe(0)
    expect(lost.pinchProgress).toBe(0)
  })
})
