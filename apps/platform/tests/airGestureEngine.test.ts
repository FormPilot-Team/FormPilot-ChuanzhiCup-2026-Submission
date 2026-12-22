import { describe, expect, it } from 'vitest'
import {
  AIR_CLICK_COOLDOWN_MS,
  AIR_DWELL_MS,
  AIR_BRIDGE_MS,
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

  it('carries a briefly hidden hand on, holds the dwell progress and never confirms unseen', () => {
    const ctrl = new AirClickController()
    const at = (now: number, x: number) => ctrl.step({ now, present: true, gesture: 'point', pointerRaw: { x, y: 0.5 }, hoveredTargetId: 'a' })
    let seen = at(0, 0.4)
    for (let i = 1; i <= 10; i += 1) seen = at(i * 50, 0.4 + i * 0.01)
    const lost = (now: number) => ctrl.step({ now, present: false, gesture: 'none', pointerRaw: null, hoveredTargetId: null })
    const early = lost(550)
    const late = lost(500 + AIR_BRIDGE_MS)
    for (const snap of [early, late]) {
      expect(snap).toMatchObject({ visible: true, hoveredTargetId: 'a', confirmedTargetId: null, dwellProgress: seen.dwellProgress })
    }
    expect(early.pointer!.x).toBeGreaterThan(seen.pointer!.x)
    expect(late.pointer!.x - seen.pointer!.x).toBeLessThan(0.03)
    const back = at(500 + AIR_BRIDGE_MS + 20, 0.52)
    expect(back.dwellProgress).toBeGreaterThan(seen.dwellProgress)
    expect(back.dwellProgress).toBeLessThan(seen.dwellProgress + 0.1)
    expect(back.confirmedTargetId).toBeNull()
    expect(lost(500 + 2 * AIR_BRIDGE_MS + 100).visible).toBe(false)
  })
})

import {
  AIR_SCROLL_HOLD_MS,
  AirScrollController,
} from '../src/features/airUi/airGestureEngine'

describe('airGestureEngine: open-palm edge scrolling with deadzone', () => {
  it('stays completely idle inside the center deadzone and never scrolls on point/pinch/fist or while hovering a target', () => {
    const scroll = new AirScrollController()

    // Center deadzone with open palm -> zero scroll
    for (let t = 0; t <= 800; t += 80) {
      const s = scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.5 }, hoveringTarget: false })
      expect(s.zone).toBe('none')
      expect(s.active).toBe(false)
      expect(s.deltaY).toBe(0)
    }

    // Edge zone with normal pointing, pinching, or fist -> never scrolls
    for (const gesture of ['point', 'pinch', 'fist'] as const) {
      scroll.reset()
      for (let t = 0; t <= 800; t += 80) {
        const s = scroll.step({ now: t, present: true, gesture, pointer: { x: 0.5, y: 0.95 }, hoveringTarget: false })
        expect(s.active).toBe(false)
        expect(s.deltaY).toBe(0)
      }
    }

    // Open palm in edge zone while hovering an interactive target -> suppressed
    scroll.reset()
    for (let t = 0; t <= 800; t += 80) {
      const s = scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.95 }, hoveringTarget: true })
      expect(s.active).toBe(false)
      expect(s.deltaY).toBe(0)
    }
  })

  it('requires holding open palm at top/bottom edge past AIR_SCROLL_HOLD_MS before scrolling continuously', () => {
    const scroll = new AirScrollController()
    let t = 0

    // Brief wave into bottom edge (< holdMs) does not scroll
    const s0 = scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.92 }, hoveringTarget: false })
    expect(s0.zone).toBe('down')
    expect(s0.active).toBe(false)
    expect(s0.deltaY).toBe(0)

    t += 120
    const s1 = scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.92 }, hoveringTarget: false })
    expect(s1.active).toBe(false)
    expect(s1.holdProgress).toBeGreaterThan(0)
    expect(s1.deltaY).toBe(0)

    // Hold past AIR_SCROLL_HOLD_MS -> starts scrolling down
    while (t < AIR_SCROLL_HOLD_MS + 100) {
      t += 80
      scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.92 }, hoveringTarget: false })
    }
    t += 100
    const down = scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.95 }, hoveringTarget: false })
    expect(down.zone).toBe('down')
    expect(down.active).toBe(true)
    expect(down.deltaY).toBeGreaterThan(20)

    // Return to deadzone -> stops immediately
    t += 80
    const stop = scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.5 }, hoveringTarget: false })
    expect(stop.active).toBe(false)
    expect(stop.deltaY).toBe(0)

    // Hold at top edge -> scrolls up (negative deltaY)
    t += 80
    scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.08 }, hoveringTarget: false })
    for (let i = 0; i < 6; i += 1) {
      t += 80
      scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.08 }, hoveringTarget: false })
    }
    t += 100
    const up = scroll.step({ now: t, present: true, gesture: 'open', pointer: { x: 0.5, y: 0.06 }, hoveringTarget: false })
    expect(up.zone).toBe('up')
    expect(up.active).toBe(true)
    expect(up.deltaY).toBeLessThan(-20)
  })
})
