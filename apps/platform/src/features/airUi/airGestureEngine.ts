export interface HandLandmark {
  x: number
  y: number
  z?: number
}

export type AirGestureKind = 'none' | 'open' | 'fist' | 'pinch' | 'point'

export interface AirPoint {
  x: number
  y: number
}

export interface HandClassification {
  valid: boolean
  gesture: AirGestureKind
  /** Target dispersion in [0, 1]: 0 = tightly gathered orb (fist), 1 = scattered cloud (open palm). */
  rawDispersion: number
  extendedCount: number
  curledCount: number
  pinchRatio: number
  /** Mirrored palm center in [0, 1] x [0, 1]. */
  palmCenter: AirPoint
  /** Mirrored and edge-mapped index fingertip in [0, 1] x [0, 1]. */
  pointerRaw: AirPoint
}

export interface AirClickStepInput {
  now: number
  present: boolean
  gesture: AirGestureKind
  /** Normalized screen pointer [0, 1] x [0, 1], or null if hand is absent. */
  pointerRaw: AirPoint | null
  /** Currently hovered opt-in target identifier (`data-air-target`), or null if none. */
  hoveredTargetId: string | null
}

export interface AirClickSnapshot {
  visible: boolean
  pointer: AirPoint | null
  hoveredTargetId: string | null
  /** Dwell progress in [0, 1] over AIR_DWELL_MS (800 ms). */
  dwellProgress: number
  /** Pinch hold progress in [0, 1] over AIR_PINCH_HOLD_MS (180 ms). */
  pinchProgress: number
  cooldownActive: boolean
  confirmedTargetId: string | null
  confirmedBy: 'pinch' | 'dwell' | null
}

/** Confirmation dwell duration in milliseconds (~0.8 s). */
export const AIR_DWELL_MS = 800
/** Minimum pinch hold duration in milliseconds to avoid single-frame mistouches. */
export const AIR_PINCH_HOLD_MS = 180
/** Cooldown window after a confirmed click to prevent accidental double-triggers. */
export const AIR_CLICK_COOLDOWN_MS = 850
/** Grace window before hiding cursor when a hand leaves the frame. */
export const AIR_HAND_LOST_MS = 350
/** A hand hidden for a moment (blur, a finger in front, one dropped frame) keeps its cursor this long. */
export const AIR_BRIDGE_MS = 300
/** The carried-on movement slows down with this time constant, so a bridged cursor never shoots away. */
const AIR_BRIDGE_DECAY_MS = 90

/** Top edge threshold (normalized Y) for open-palm scroll up; [TOP..BOTTOM] is the center deadzone. */
export const AIR_SCROLL_TOP_ZONE = 0.2
/** Bottom edge threshold (normalized Y) for open-palm scroll down. */
export const AIR_SCROLL_BOTTOM_ZONE = 0.8
/** Hold duration inside an edge zone before scrolling engages (prevents accidental wave scrolls). */
export const AIR_SCROLL_HOLD_MS = 320
/** Scroll speed bounds in px/sec once engaged. */
export const AIR_SCROLL_MIN_SPEED_PX = 240
export const AIR_SCROLL_MAX_SPEED_PX = 580

export type AirScrollZone = 'up' | 'down' | 'none'

export interface AirScrollStepInput {
  now: number
  present: boolean
  gesture: AirGestureKind
  pointer: AirPoint | null
  /** Suppresses scroll while the user is hovering an interactive target. */
  hoveringTarget: boolean
}

export interface AirScrollSnapshot {
  zone: AirScrollZone
  active: boolean
  /** Hold progress in [0, 1] before scroll engages. */
  holdProgress: number
  /** Signed vertical scroll delta in CSS pixels for this frame (+ down, - up). */
  deltaY: number
}

/** Comfortable inner camera box mapped to full screen [0, 1] so corners are easy to reach. */
export const AIR_CAMERA_MARGIN_X = 0.1
export const AIR_CAMERA_MARGIN_Y = 0.1

const PINCH_ENTER_RATIO = 0.36
const PINCH_EXIT_RATIO = 0.46
const MIN_PALM_SCALE = 0.04

function clamp01(value: number): number {
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

function dist2d(a: HandLandmark, b: HandLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Maps a mirrored normalized camera coordinate into [0, 1] with ergonomic edge margins. */
export function mapCameraToScreen(cameraX: number, cameraY: number): AirPoint {
  const mirroredX = 1 - cameraX
  const sx = (mirroredX - AIR_CAMERA_MARGIN_X) / (1 - 2 * AIR_CAMERA_MARGIN_X)
  const sy = (cameraY - AIR_CAMERA_MARGIN_Y) / (1 - 2 * AIR_CAMERA_MARGIN_Y)
  return { x: clamp01(sx), y: clamp01(sy) }
}

/** Inverse of mapCameraToScreen, used by synthetic hand fixtures in tests and demos. */
export function mapScreenToCamera(screenX: number, screenY: number): AirPoint {
  const mirroredX = AIR_CAMERA_MARGIN_X + clamp01(screenX) * (1 - 2 * AIR_CAMERA_MARGIN_X)
  const cameraY = AIR_CAMERA_MARGIN_Y + clamp01(screenY) * (1 - 2 * AIR_CAMERA_MARGIN_Y)
  return { x: 1 - mirroredX, y: cameraY }
}

function hasValidLandmarks(landmarks: readonly HandLandmark[] | null | undefined): landmarks is readonly HandLandmark[] {
  if (!landmarks || landmarks.length !== 21) return false
  for (let i = 0; i < 21; i += 1) {
    const p = landmarks[i]
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false
  }
  return true
}

interface FingerJoints {
  mcp: number
  pip: number
  tip: number
}

const NON_THUMB_FINGERS: readonly FingerJoints[] = [
  { mcp: 5, pip: 6, tip: 8 },   // index
  { mcp: 9, pip: 10, tip: 12 }, // middle
  { mcp: 13, pip: 14, tip: 16 }, // ring
  { mcp: 17, pip: 18, tip: 20 }, // pinky
]

/**
 * Pure gesture classifier over MediaPipe's 21 normalized hand landmarks.
 * Classifies open palm (disperse orb), fist (gather orb), pinch (click), and index pointing.
 */
export function classifyHandLandmarks(
  landmarks: readonly HandLandmark[] | null | undefined,
  wasPinching = false,
): HandClassification {
  if (!hasValidLandmarks(landmarks)) {
    return {
      valid: false,
      gesture: 'none',
      rawDispersion: 0,
      extendedCount: 0,
      curledCount: 0,
      pinchRatio: 1,
      palmCenter: { x: 0.5, y: 0.5 },
      pointerRaw: { x: 0.5, y: 0.5 },
    }
  }

  const wrist = landmarks[0]
  const middleMcp = landmarks[9]
  const palmScale = Math.max(MIN_PALM_SCALE, dist2d(wrist, middleMcp))

  const extendedFlags: boolean[] = []
  const curledFlags: boolean[] = []
  let ratioSum = 0

  for (const f of NON_THUMB_FINGERS) {
    const tipToWrist = dist2d(landmarks[f.tip], wrist)
    const pipToWrist = Math.max(0.001, dist2d(landmarks[f.pip], wrist))
    const tipToMcpNorm = dist2d(landmarks[f.tip], landmarks[f.mcp]) / palmScale
    const wristRatio = tipToWrist / pipToWrist
    ratioSum += wristRatio

    const isExtended = wristRatio > 1.12 && tipToMcpNorm > 0.52
    const isCurled = wristRatio < 1.05 || tipToMcpNorm < 0.42
    extendedFlags.push(isExtended)
    curledFlags.push(isCurled)
  }

  const thumbTipToPinkyMcp = dist2d(landmarks[4], landmarks[17]) / palmScale
  const thumbTipToIndexMcp = dist2d(landmarks[4], landmarks[5]) / palmScale
  const thumbExtended = thumbTipToPinkyMcp > 1.02 && thumbTipToIndexMcp > 0.48

  const nonThumbExtended = extendedFlags.filter(Boolean).length
  const curledCount = curledFlags.filter(Boolean).length
  const extendedCount = nonThumbExtended + (thumbExtended ? 1 : 0)

  const pinchRatio = dist2d(landmarks[4], landmarks[8]) / palmScale
  const pinchThreshold = wasPinching ? PINCH_EXIT_RATIO : PINCH_ENTER_RATIO
  const indexForwardNorm = dist2d(landmarks[8], landmarks[5]) / palmScale
  const isFist = curledCount === 4 && (!thumbExtended || pinchRatio > 0.28 || indexForwardNorm < 0.42)
  const isPinch = pinchRatio < pinchThreshold && !isFist && (curledCount < 4 || indexForwardNorm >= 0.42)

  // Average palm center across wrist and MCP knuckles (mirrored X).
  const rawPalmX = (landmarks[0].x + landmarks[5].x + landmarks[9].x + landmarks[13].x + landmarks[17].x) / 5
  const rawPalmY = (landmarks[0].y + landmarks[5].y + landmarks[9].y + landmarks[13].y + landmarks[17].y) / 5
  const palmCenter = { x: clamp01(1 - rawPalmX), y: clamp01(rawPalmY) }
  const pointerRaw = mapCameraToScreen(landmarks[8].x, landmarks[8].y)

  let gesture: AirGestureKind
  let rawDispersion: number

  if (isFist) {
    gesture = 'fist'
    rawDispersion = 0
  } else if (isPinch) {
    gesture = 'pinch'
    rawDispersion = 0.15
  } else if (nonThumbExtended === 4 || (nonThumbExtended >= 3 && thumbExtended)) {
    gesture = 'open'
    rawDispersion = 1
  } else if (extendedFlags[0] && curledFlags[1] && curledFlags[2]) {
    gesture = 'point'
    rawDispersion = 0.22
  } else {
    const avgRatio = ratioSum / NON_THUMB_FINGERS.length
    rawDispersion = clamp01((avgRatio - 0.92) / 0.48)
    gesture = rawDispersion >= 0.65 ? 'open' : rawDispersion <= 0.25 ? 'fist' : 'point'
  }

  return {
    valid: true,
    gesture,
    rawDispersion,
    extendedCount,
    curledCount,
    pinchRatio,
    palmCenter,
    pointerRaw,
  }
}

/**
 * Generates anatomically consistent 21 hand landmarks for unit tests, Playwright E2E,
 * and demo recordings. `screenX`/`screenY` specify where the index fingertip should point
 * on screen in [0, 1] x [0, 1].
 */
export function buildSyntheticHandLandmarks(
  gesture: Exclude<AirGestureKind, 'none'>,
  screenX = 0.5,
  screenY = 0.5,
): HandLandmark[] {
  const tipCam = mapScreenToCamera(screenX, screenY)
  const scale = 0.14

  // Build local hand offsets relative to index fingertip (8), then translate so tip lands on tipCam.
  const pts: Array<[number, number, number]> = new Array(21)

  // Wrist and MCP base in local coordinates (origin = wrist).
  const wrist: [number, number, number] = [0, 0, 0]
  const thumbCmc: [number, number, number] = [-0.28, -0.22, -0.02]
  const thumbMcp: [number, number, number] = [-0.52, -0.48, -0.03]
  const indexMcp: [number, number, number] = [-0.26, -0.92, 0]
  const middleMcp: [number, number, number] = [0.0, -1.0, 0]
  const ringMcp: [number, number, number] = [0.24, -0.94, 0]
  const pinkyMcp: [number, number, number] = [0.46, -0.82, 0]

  const placeFinger = (
    mcp: [number, number, number],
    dx: number,
    extended: boolean,
    lengthScale: number,
  ): [[number, number, number], [number, number, number], [number, number, number]] => {
    if (extended) {
      return [
        [mcp[0] + dx * 0.14, mcp[1] - 0.36 * lengthScale, 0],
        [mcp[0] + dx * 0.24, mcp[1] - 0.64 * lengthScale, 0],
        [mcp[0] + dx * 0.32, mcp[1] - 0.92 * lengthScale, 0],
      ]
    }
    // Curled inward toward palm
    return [
      [mcp[0] + dx * 0.04, mcp[1] - 0.22 * lengthScale, -0.05],
      [mcp[0], mcp[1] + 0.08 * lengthScale, -0.08],
      [mcp[0] * 0.82, mcp[1] + 0.24 * lengthScale, -0.07],
    ]
  }

  let thumbIp: [number, number, number]
  let thumbTip: [number, number, number]
  let indexJoints: [[number, number, number], [number, number, number], [number, number, number]]
  let middleJoints: [[number, number, number], [number, number, number], [number, number, number]]
  let ringJoints: [[number, number, number], [number, number, number], [number, number, number]]
  let pinkyJoints: [[number, number, number], [number, number, number], [number, number, number]]

  if (gesture === 'open') {
    thumbIp = [-0.76, -0.72, -0.03]
    thumbTip = [-0.98, -0.95, -0.03]
    indexJoints = placeFinger(indexMcp, -0.35, true, 1.0)
    middleJoints = placeFinger(middleMcp, 0.0, true, 1.08)
    ringJoints = placeFinger(ringMcp, 0.25, true, 1.0)
    pinkyJoints = placeFinger(pinkyMcp, 0.5, true, 0.85)
  } else if (gesture === 'fist') {
    thumbIp = [-0.36, -0.58, -0.06]
    thumbTip = [-0.14, -0.62, -0.08]
    indexJoints = placeFinger(indexMcp, -0.1, false, 1.0)
    middleJoints = placeFinger(middleMcp, 0.0, false, 1.05)
    ringJoints = placeFinger(ringMcp, 0.1, false, 1.0)
    pinkyJoints = placeFinger(pinkyMcp, 0.2, false, 0.85)
  } else if (gesture === 'pinch') {
    indexJoints = [
      [indexMcp[0] - 0.06, indexMcp[1] - 0.34, -0.03],
      [indexMcp[0] - 0.14, indexMcp[1] - 0.56, -0.05],
      [indexMcp[0] - 0.24, indexMcp[1] - 0.66, -0.06],
    ]
    thumbIp = [-0.46, -1.16, -0.05]
    thumbTip = [indexJoints[2][0] - 0.04, indexJoints[2][1] + 0.04, -0.06]
    middleJoints = placeFinger(middleMcp, 0.08, true, 1.02)
    ringJoints = placeFinger(ringMcp, 0.2, true, 0.94)
    pinkyJoints = placeFinger(pinkyMcp, 0.35, true, 0.8)
  } else {
    // 'point': index extended, others curled
    thumbIp = [-0.42, -0.64, -0.05]
    thumbTip = [-0.26, -0.7, -0.06]
    indexJoints = placeFinger(indexMcp, -0.1, true, 1.0)
    middleJoints = placeFinger(middleMcp, 0.0, false, 1.05)
    ringJoints = placeFinger(ringMcp, 0.1, false, 1.0)
    pinkyJoints = placeFinger(pinkyMcp, 0.2, false, 0.85)
  }

  pts[0] = wrist
  pts[1] = thumbCmc
  pts[2] = thumbMcp
  pts[3] = thumbIp
  pts[4] = thumbTip
  pts[5] = indexMcp
  pts[6] = indexJoints[0]
  pts[7] = indexJoints[1]
  pts[8] = indexJoints[2]
  pts[9] = middleMcp
  pts[10] = middleJoints[0]
  pts[11] = middleJoints[1]
  pts[12] = middleJoints[2]
  pts[13] = ringMcp
  pts[14] = ringJoints[0]
  pts[15] = ringJoints[1]
  pts[16] = ringJoints[2]
  pts[17] = pinkyMcp
  pts[18] = pinkyJoints[0]
  pts[19] = pinkyJoints[1]
  pts[20] = pinkyJoints[2]

  const anchor = pts[8]
  return pts.map(([lx, ly, lz]) => ({
    x: tipCam.x + (lx - anchor[0]) * scale,
    y: tipCam.y + (ly - anchor[1]) * scale,
    z: (lz - anchor[2]) * scale,
  }))
}

export interface AirClickControllerOptions {
  dwellMs?: number
  pinchHoldMs?: number
  cooldownMs?: number
  handLostMs?: number
}

/**
 * Stateful anti-mistouch pointer smoother & click confirmation state machine.
 * - Adaptive EMA smoothing (inspired by Isleward color-match) with micro-jitter deadzone.
 * - Bridges a short loss: the cursor carries on for up to AIR_BRIDGE_MS and dwell progress waits; nothing is ever
 *   confirmed while the hand is not seen. After that the cursor hides and progress is cleared.
 * - Confirms click via pinch hold (~180 ms) OR steady hover dwell (~800 ms) on opted-in targets.
 * - Enforces post-click cooldown and prevents repeated dwell firing without leaving the target.
 */
export class AirClickController {
  private readonly dwellMs: number
  private readonly pinchHoldMs: number
  private readonly cooldownMs: number
  private readonly handLostMs: number

  private smoothed: AirPoint | null = null
  private velocity: AirPoint = { x: 0, y: 0 }
  private lastSeenAt = -Infinity
  private lastStepAt: number | null = null
  private currentTargetId: string | null = null
  private dwellAccum = 0
  private pinchAccum = 0
  private cooldownUntil = -Infinity
  private lockedDwellTargetId: string | null = null
  private pinchConsumed = false

  constructor(options: AirClickControllerOptions = {}) {
    this.dwellMs = options.dwellMs ?? AIR_DWELL_MS
    this.pinchHoldMs = options.pinchHoldMs ?? AIR_PINCH_HOLD_MS
    this.cooldownMs = options.cooldownMs ?? AIR_CLICK_COOLDOWN_MS
    this.handLostMs = options.handLostMs ?? AIR_HAND_LOST_MS
  }

  reset(): void {
    this.smoothed = null
    this.velocity = { x: 0, y: 0 }
    this.lastSeenAt = -Infinity
    this.lastStepAt = null
    this.currentTargetId = null
    this.dwellAccum = 0
    this.pinchAccum = 0
    this.cooldownUntil = -Infinity
    this.lockedDwellTargetId = null
    this.pinchConsumed = false
  }

  /** True while a briefly hidden hand is still being carried on. */
  bridging(now: number): boolean {
    return this.smoothed !== null && now - this.lastSeenAt <= AIR_BRIDGE_MS
  }

  private bridged(now: number): AirPoint | null {
    if (!this.smoothed) return null
    const travel = AIR_BRIDGE_DECAY_MS * (1 - Math.exp(-(now - this.lastSeenAt) / AIR_BRIDGE_DECAY_MS))
    return { x: clamp01(this.smoothed.x + this.velocity.x * travel), y: clamp01(this.smoothed.y + this.velocity.y * travel) }
  }

  /** Smooths raw pointer without advancing click confirmation timers (used before DOM hit-test). */
  smoothPointer(now: number, present: boolean, raw: AirPoint | null): AirPoint | null {
    if (!present || !raw) {
      if (now - this.lastSeenAt > this.handLostMs) {
        this.smoothed = null
      }
      return this.bridging(now) ? this.bridged(now) : this.smoothed
    }
    if (now - this.lastSeenAt > this.handLostMs) {
      this.smoothed = null
    }
    const since = now - this.lastSeenAt
    this.lastSeenAt = now
    if (!this.smoothed) {
      this.velocity = { x: 0, y: 0 }
      this.smoothed = { x: clamp01(raw.x), y: clamp01(raw.y) }
      return this.smoothed
    }
    const dx = raw.x - this.smoothed.x
    const dy = raw.y - this.smoothed.y
    const delta = Math.hypot(dx, dy)
    if (delta < 0.0025) {
      if (since > 0) this.velocity = { x: 0, y: 0 }
      return this.smoothed
    }
    // Fast response on deliberate hand travel, calm damping while holding over a button.
    const alpha = delta > 0.045 ? 0.72 : 0.34
    if (since > 0) this.velocity = { x: alpha * dx / Math.max(since, 16), y: alpha * dy / Math.max(since, 16) }
    this.smoothed = {
      x: clamp01(this.smoothed.x + alpha * dx),
      y: clamp01(this.smoothed.y + alpha * dy),
    }
    return this.smoothed
  }

  step(input: AirClickStepInput): AirClickSnapshot {
    const { now, present, gesture, pointerRaw, hoveredTargetId } = input
    const dt = this.lastStepAt === null ? 0 : Math.max(0, Math.min(200, now - this.lastStepAt))
    this.lastStepAt = now

    if ((!present || !pointerRaw) && this.bridging(now)) {
      const waiting = this.currentTargetId !== null && now >= this.cooldownUntil
      return {
        visible: true,
        pointer: this.bridged(now),
        hoveredTargetId: this.currentTargetId,
        dwellProgress: waiting ? clamp01(this.dwellAccum / this.dwellMs) : 0,
        pinchProgress: waiting ? clamp01(this.pinchAccum / this.pinchHoldMs) : 0,
        cooldownActive: now < this.cooldownUntil,
        confirmedTargetId: null,
        confirmedBy: null,
      }
    }

    if (!present || !pointerRaw) {
      this.currentTargetId = null
      this.dwellAccum = 0
      this.pinchAccum = 0
      this.lockedDwellTargetId = null
      this.pinchConsumed = false
      if (now - this.lastSeenAt > this.handLostMs) {
        this.smoothed = null
      }
      return {
        visible: false,
        pointer: null,
        hoveredTargetId: null,
        dwellProgress: 0,
        pinchProgress: 0,
        cooldownActive: now < this.cooldownUntil,
        confirmedTargetId: null,
        confirmedBy: null,
      }
    }

    const pointer = this.smoothPointer(now, present, pointerRaw)
    const cooldownActive = now < this.cooldownUntil

    if (gesture !== 'pinch') {
      this.pinchConsumed = false
      this.pinchAccum = 0
    }

    if (hoveredTargetId !== this.currentTargetId) {
      this.currentTargetId = hoveredTargetId
      this.dwellAccum = 0
      this.pinchAccum = 0
      if (hoveredTargetId !== this.lockedDwellTargetId) {
        this.lockedDwellTargetId = null
      }
    }

    let confirmedTargetId: string | null = null
    let confirmedBy: 'pinch' | 'dwell' | null = null

    if (hoveredTargetId && !cooldownActive) {
      if (gesture === 'pinch' && !this.pinchConsumed) {
        this.pinchAccum += dt
        if (this.pinchAccum >= this.pinchHoldMs) {
          confirmedTargetId = hoveredTargetId
          confirmedBy = 'pinch'
          this.pinchConsumed = true
          this.pinchAccum = 0
          this.dwellAccum = 0
          this.cooldownUntil = now + this.cooldownMs
        }
      } else if (gesture === 'fist') {
        // Closed fist is reserved for gathering the particle orb and clears any dwell progress.
        this.dwellAccum = 0
      } else if (this.lockedDwellTargetId !== hoveredTargetId) {
        this.dwellAccum += dt
        if (this.dwellAccum >= this.dwellMs) {
          confirmedTargetId = hoveredTargetId
          confirmedBy = 'dwell'
          this.lockedDwellTargetId = hoveredTargetId
          this.dwellAccum = 0
          this.pinchAccum = 0
          this.cooldownUntil = now + this.cooldownMs
        }
      }
    } else if (!hoveredTargetId) {
      this.dwellAccum = 0
      this.pinchAccum = 0
    }

    return {
      visible: true,
      pointer,
      hoveredTargetId,
      dwellProgress: hoveredTargetId && !cooldownActive ? clamp01(this.dwellAccum / this.dwellMs) : 0,
      pinchProgress: hoveredTargetId && !cooldownActive ? clamp01(this.pinchAccum / this.pinchHoldMs) : 0,
      cooldownActive: now < this.cooldownUntil,
      confirmedTargetId,
      confirmedBy,
    }
  }
}

export interface AirScrollControllerOptions {
  topZone?: number
  bottomZone?: number
  holdMs?: number
  minSpeedPx?: number
  maxSpeedPx?: number
}

/**
 * Pure open-palm edge scroll state machine with a generous center deadzone.
 * - Only reacts when the user holds an OPEN palm in the top or bottom edge strip.
 * - Normal pointing, pinching, fist, or hovering an interactive target never scrolls.
 * - Requires holding for `holdMs` (~320 ms) before scrolling begins to avoid accidental waves.
 */
export class AirScrollController {
  private readonly topZone: number
  private readonly bottomZone: number
  private readonly holdMs: number
  private readonly minSpeedPx: number
  private readonly maxSpeedPx: number

  private lastNow: number | null = null
  private currentZone: AirScrollZone = 'none'
  private holdAccum = 0

  constructor(options: AirScrollControllerOptions = {}) {
    this.topZone = options.topZone ?? AIR_SCROLL_TOP_ZONE
    this.bottomZone = options.bottomZone ?? AIR_SCROLL_BOTTOM_ZONE
    this.holdMs = options.holdMs ?? AIR_SCROLL_HOLD_MS
    this.minSpeedPx = options.minSpeedPx ?? AIR_SCROLL_MIN_SPEED_PX
    this.maxSpeedPx = options.maxSpeedPx ?? AIR_SCROLL_MAX_SPEED_PX
  }

  reset(): void {
    this.lastNow = null
    this.currentZone = 'none'
    this.holdAccum = 0
  }

  step(input: AirScrollStepInput): AirScrollSnapshot {
    const { now, present, gesture, pointer, hoveringTarget } = input
    const dt = this.lastNow === null ? 0 : Math.max(0, Math.min(120, now - this.lastNow))
    this.lastNow = now

    if (!present || !pointer || gesture !== 'open' || hoveringTarget) {
      this.currentZone = 'none'
      this.holdAccum = 0
      return { zone: 'none', active: false, holdProgress: 0, deltaY: 0 }
    }

    let zone: AirScrollZone = 'none'
    let depth = 0
    if (pointer.y < this.topZone) {
      zone = 'up'
      depth = clamp01((this.topZone - pointer.y) / Math.max(0.01, this.topZone))
    } else if (pointer.y > this.bottomZone) {
      zone = 'down'
      depth = clamp01((pointer.y - this.bottomZone) / Math.max(0.01, 1 - this.bottomZone))
    }

    if (zone === 'none') {
      this.currentZone = 'none'
      this.holdAccum = 0
      return { zone: 'none', active: false, holdProgress: 0, deltaY: 0 }
    }

    if (zone !== this.currentZone) {
      this.currentZone = zone
      this.holdAccum = 0
    } else {
      this.holdAccum += dt
    }

    const holdProgress = clamp01(this.holdAccum / this.holdMs)
    if (this.holdAccum < this.holdMs) {
      return { zone, active: false, holdProgress, deltaY: 0 }
    }

    const speed = this.minSpeedPx + (this.maxSpeedPx - this.minSpeedPx) * depth
    const magnitude = speed * (dt / 1000)
    const deltaY = zone === 'down' ? magnitude : -magnitude
    return { zone, active: true, holdProgress: 1, deltaY }
  }
}
