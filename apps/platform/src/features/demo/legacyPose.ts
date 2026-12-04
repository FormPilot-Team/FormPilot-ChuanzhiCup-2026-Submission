import { LANDMARK_INDEX } from '../pose/types'
import {
  REFERENCE_LANDMARK_COUNT,
  type ReferenceFrame,
  type ReferencePoint,
  type ReferenceTrack,
} from '../routines/followAlong/referenceTrack'

/** Display guards only; these do not change recognition, scoring or acceptance thresholds. */
export const LEGACY_POSE_CONFIG = Object.freeze({
  maxInterpolationGapSeconds: 0.25,
  minConfidence: 0.5,
  minVisibility: 0.5,
})

export interface LegacyPoseSample extends ReferenceFrame {
  /** Original video pixel aspect, for correcting normalized image coordinates. */
  aspect: number
}

export interface LegacyDirection {
  x: number
  y: number
  /** Legacy 2D sampling sets 0; the separate display-only world track supplies inferred depth. */
  z: number
}

export type LegacyBone =
  | 'spine' | 'head'
  | 'upperArmL' | 'forearmL' | 'upperArmR' | 'forearmR'
  | 'thighL' | 'shinL' | 'thighR' | 'shinR'

export interface LegacyPoseTargets {
  bodyYaw?: number
  spineYaw?: number
  /** Omitted segments must not be inferred from other times or mirrored to the other side. */
  directions: Partial<Record<LegacyBone, LegacyDirection>>
}

const TIME_EPSILON = 1e-7
const MIN_SEGMENT_LENGTH = 1e-6

function finitePoint(point: ReferencePoint | undefined): point is ReferencePoint {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && Number.isFinite(point.visibility) && point.visibility >= 0 && point.visibility <= 1)
}

function usableFrame(frame: ReferenceFrame | undefined): frame is ReferenceFrame {
  return Boolean(frame && Number.isFinite(frame.t)
    && Number.isFinite(frame.confidence) && frame.confidence >= LEGACY_POSE_CONFIG.minConfidence && frame.confidence <= 1
    && frame.landmarks.length === REFERENCE_LANDMARK_COUNT && frame.landmarks.every(finitePoint))
}

/**
 * Sample the already decoded, time-sorted standard-video track, without changing its data.
 * Exact valid frames stand alone. Between frames, both neighbours must be valid and <= 0.25 s
 * apart; explicit missing detections are never filtered out or bridged. At the final frame we
 * may hold for one nominal frame interval (at most 0.25 s), but never extrapolate motion.
 */
export function sampleLegacyPose(track: ReferenceTrack, seconds: number): LegacyPoseSample | null {
  if (!Number.isFinite(seconds) || !Number.isFinite(track.duration) || track.duration <= 0
    || seconds < 0 || seconds > track.duration || !Number.isFinite(track.fps) || track.fps <= 0
    || !Number.isFinite(track.width) || track.width <= 0 || !Number.isFinite(track.height) || track.height <= 0
    || !track.frames.length) return null
  const aspect = track.width / track.height
  if (!Number.isFinite(aspect) || aspect <= 0) return null
  const frames = track.frames
  let low = 0
  let high = frames.length
  // Upper bound: left is the last frame at or before the master video's current time.
  while (low < high) {
    const middle = (low + high) >> 1
    if (frames[middle].t <= seconds) low = middle + 1
    else high = middle
  }
  const leftIndex = low - 1
  const left = frames[leftIndex]
  if (!usableFrame(left) || left.t < 0 || left.t > track.duration) return null
  // Parsed tracks are sorted; duplicate neighbours are ambiguous and are not animated.
  const previous = frames[leftIndex - 1]
  if (previous && (!Number.isFinite(previous.t) || previous.t >= left.t)) return null
  const copy = (): LegacyPoseSample => ({
    t: seconds, confidence: left.confidence, aspect,
    landmarks: left.landmarks.map((point) => ({ ...point })),
  })
  if (Math.abs(seconds - left.t) <= TIME_EPSILON) return copy()
  const right = frames[leftIndex + 1]
  if (!right) {
    const holdSeconds = Math.min(1 / track.fps, LEGACY_POSE_CONFIG.maxInterpolationGapSeconds)
    return seconds - left.t <= holdSeconds + TIME_EPSILON ? copy() : null
  }
  if (!usableFrame(right) || right.t > track.duration) return null
  const gap = right.t - left.t
  if (!(gap > 0) || gap > LEGACY_POSE_CONFIG.maxInterpolationGapSeconds + TIME_EPSILON) return null
  const fraction = (seconds - left.t) / gap
  if (!(fraction > 0 && fraction < 1)) return null
  const landmarks = left.landmarks.map((point, index) => {
    const next = right.landmarks[index]
    return {
      x: point.x + (next.x - point.x) * fraction,
      y: point.y + (next.y - point.y) * fraction,
      // Do not make an occluded segment appear visible through interpolation.
      visibility: Math.min(point.visibility, next.visibility),
    }
  })
  if (!landmarks.every(finitePoint)) return null
  return { t: seconds, confidence: Math.min(left.confidence, right.confidence), landmarks, aspect }
}

/**
 * Approximate bone directions from the standard video's 2D landmarks. Preserve source x and
 * anatomical left/right; only invert screen y (down) to model y (up). Never mirror the user's
 * camera, infer depth, turn the model, or manufacture hand/finger motion from these data.
 */
export function mapLegacyTargets(landmarks: ReadonlyArray<ReferencePoint>, aspect = 1): LegacyPoseTargets | null {
  if (!Number.isFinite(aspect) || aspect <= 0) return null
  const visible = (index: number): ReferencePoint | undefined => {
    const point = landmarks[index]
    return finitePoint(point) && point.visibility >= LEGACY_POSE_CONFIG.minVisibility ? point : undefined
  }
  const midpoint = (left: ReferencePoint | undefined, right: ReferencePoint | undefined): ReferencePoint | undefined =>
    left && right ? { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, visibility: Math.min(left.visibility, right.visibility) } : undefined
  const direction = (from: ReferencePoint | undefined, to: ReferencePoint | undefined): LegacyDirection | undefined => {
    if (!from || !to) return undefined
    const x = (to.x - from.x) * aspect
    const y = from.y - to.y
    const length = Math.hypot(x, y)
    if (!Number.isFinite(length) || length <= MIN_SEGMENT_LENGTH) return undefined
    return { x: x / length, y: y / length, z: 0 }
  }
  const point = Object.fromEntries(Object.entries(LANDMARK_INDEX).map(([name, index]) => [name, visible(index)])) as Record<keyof typeof LANDMARK_INDEX, ReferencePoint | undefined>
  const shoulders = midpoint(point.leftShoulder, point.rightShoulder)
  const hips = midpoint(point.leftHip, point.rightHip)
  const spine = direction(hips, shoulders)
  // A body centre is required to drive any part of the model safely.
  if (!spine) return null
  const candidates: Record<LegacyBone, LegacyDirection | undefined> = {
    spine,
    head: direction(shoulders, point.nose),
    upperArmL: direction(point.leftShoulder, point.leftElbow),
    forearmL: direction(point.leftElbow, point.leftWrist),
    upperArmR: direction(point.rightShoulder, point.rightElbow),
    forearmR: direction(point.rightElbow, point.rightWrist),
    thighL: direction(point.leftHip, point.leftKnee),
    shinL: direction(point.leftKnee, point.leftAnkle),
    thighR: direction(point.rightHip, point.rightKnee),
    shinR: direction(point.rightKnee, point.rightAnkle),
  }
  const directions: LegacyPoseTargets['directions'] = {}
  for (const key of Object.keys(candidates) as LegacyBone[]) {
    const target = candidates[key]
    if (target) directions[key] = target
  }
  return { directions }
}
