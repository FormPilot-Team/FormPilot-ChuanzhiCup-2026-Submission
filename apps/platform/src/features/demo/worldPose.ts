import { LANDMARK_INDEX } from '../pose/types'
import type { LegacyBone, LegacyDirection, LegacyPoseTargets } from './legacyPose'

export const WORLD_POSE_COORDINATES = 'MediaPipe world metres: x right, y down, z away; hips origin'
export const WORLD_POSE_CONFIG = Object.freeze({
  maxInterpolationGapSeconds: 0.25,
  minVisibility: 0.5,
  maxSpineYawRadians: 60 * Math.PI / 180,
  // Display protection for single-view front/back flips, not a medical movement limit.
  maxAdjacentYawDeltaRadians: Math.PI / 2,
})

export interface WorldPoint {
  x: number
  y: number
  z: number
  visibility: number
}

export interface WorldPoseFrame {
  t: number
  /** Single-view model inference in metres, not measured motion capture. */
  world: ReadonlyArray<WorldPoint>
  /** Original normalized image landmarks; retained for provenance, never mixed into metre geometry. */
  image: ReadonlyArray<WorldPoint>
}

export interface WorldPoseTrack {
  schemaVersion: 1
  sourceVideo: string
  duration: number
  fps: number
  landmarkCount: 33
  provenance: string
  coordinates: typeof WORLD_POSE_COORDINATES
  frames: ReadonlyArray<WorldPoseFrame>
}

const CORE_INDICES = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28] as const
const EPSILON = 1e-7
const MIN_LENGTH = 1e-6

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function finitePoint(point: WorldPoint | undefined): point is WorldPoint {
  return Boolean(point && finite(point.x) && finite(point.y) && finite(point.z)
    && finite(point.visibility) && point.visibility >= 0 && point.visibility <= 1)
}

function parsePoints(value: unknown): WorldPoint[] | null {
  if (!Array.isArray(value) || value.length !== 0 && value.length !== 33) return null
  const points: WorldPoint[] = []
  for (const tuple of value) {
    if (!Array.isArray(tuple) || tuple.length !== 4 || !tuple.every(finite)) return null
    const [x, y, z, visibility] = tuple as number[]
    if (visibility < 0 || visibility > 1) return null
    points.push({ x, y, z, visibility })
  }
  return points
}

/** Decode the local display-only schema atomically. Do not sort or silently drop bad/missing frames. */
export function parseWorldTrack(raw: unknown): WorldPoseTrack | null {
  if (!object(raw) || raw.schemaVersion !== 1 || raw.landmarkCount !== 33
    || typeof raw.sourceVideo !== 'string' || !/^\/assets\/routines\/[a-z0-9][a-z0-9-]*\.mp4$/.test(raw.sourceVideo)
    || !finite(raw.duration) || raw.duration <= 0 || !finite(raw.fps) || raw.fps <= 0
    || typeof raw.provenance !== 'string' || !raw.provenance.trim() || raw.provenance !== raw.provenance.trim()
    || raw.coordinates !== WORLD_POSE_COORDINATES || !Array.isArray(raw.frames) || !raw.frames.length) return null
  const frames: WorldPoseFrame[] = []
  let previousTime = -1
  for (const row of raw.frames) {
    if (!object(row) || !finite(row.t) || row.t < 0 || row.t > raw.duration || row.t <= previousTime) return null
    const world = parsePoints(row.world)
    const image = parsePoints(row.image)
    if (!world || !image) return null
    // The generator may preserve image points when a world pose is absent; never infer world from them.
    if (world.length && image.length !== 33) return null
    frames.push({ t: row.t, world, image })
    previousTime = row.t
  }
  return {
    schemaVersion: 1, sourceVideo: raw.sourceVideo, duration: raw.duration, fps: raw.fps,
    landmarkCount: 33, provenance: raw.provenance, coordinates: WORLD_POSE_COORDINATES, frames,
  }
}

function usableFrame(frame: WorldPoseFrame | undefined): frame is WorldPoseFrame {
  return Boolean(frame && finite(frame.t) && frame.world.length === 33 && frame.image.length === 33
    && frame.world.every(finitePoint) && frame.image.every(finitePoint)
    // Facing away makes image landmarks naturally occlude. Their coordinates remain
    // required for provenance, but inferred world visibility governs 3D retargeting.
    && CORE_INDICES.every((index) => frame.world[index].visibility >= WORLD_POSE_CONFIG.minVisibility))
}

/** A reliable-looking single-view detection can still flip front/back for one frame. */
function discontinuousHeading(frame: WorldPoseFrame, neighbour: WorldPoseFrame | undefined): boolean {
  if (!usableFrame(neighbour)) return false
  const gap = Math.abs(neighbour.t - frame.t)
  if (!(gap > 0) || gap > WORLD_POSE_CONFIG.maxInterpolationGapSeconds + EPSILON) return false
  for (const [left, right] of [[23, 24], [11, 12]]) {
    const heading = (source: WorldPoseFrame): number | undefined => {
      const x = source.world[left].x - source.world[right].x
      const z = source.world[left].z - source.world[right].z
      return Math.hypot(x, z) > MIN_LENGTH ? Math.atan2(z, x) : undefined
    }
    const currentYaw = heading(frame), neighbourYaw = heading(neighbour)
    if (currentYaw !== undefined && neighbourYaw !== undefined
      && Math.abs(wrapRadians(currentYaw - neighbourYaw)) > WORLD_POSE_CONFIG.maxAdjacentYawDeltaRadians + EPSILON) return true
  }
  return false
}

/** Sample only adjacent reliable detections. No extrapolation, future-frame substitution or missing-frame bridging. */
export function sampleWorldPose(track: WorldPoseTrack, seconds: number): WorldPoseFrame | null {
  if (!finite(seconds) || !finite(track.duration) || track.duration <= 0 || seconds < 0 || seconds > track.duration
    || !finite(track.fps) || track.fps <= 0 || !track.frames.length) return null
  const frames = track.frames
  let low = 0
  let high = frames.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (frames[middle].t <= seconds) low = middle + 1
    else high = middle
  }
  const index = low - 1
  const left = frames[index]
  if (!usableFrame(left) || left.t < 0 || left.t > track.duration) return null
  if (index > 0 && (!finite(frames[index - 1].t) || frames[index - 1].t >= left.t)) return null
  const reliableAt = (at: number) => !discontinuousHeading(frames[at], frames[at - 1])
    && !discontinuousHeading(frames[at], frames[at + 1])
  if (!reliableAt(index)) return null
  const copy = (): WorldPoseFrame => ({
    t: seconds, world: left.world.map((point) => ({ ...point })), image: left.image.map((point) => ({ ...point })),
  })
  if (Math.abs(seconds - left.t) <= EPSILON) return copy()
  const right = frames[index + 1]
  if (!right) {
    // The video's final fractional frame may outlast the last 10 fps sample; hold, never extend motion.
    return seconds - left.t <= Math.min(1 / track.fps, WORLD_POSE_CONFIG.maxInterpolationGapSeconds) + EPSILON ? copy() : null
  }
  if (!usableFrame(right) || right.t > track.duration || !reliableAt(index + 1)) return null
  const gap = right.t - left.t
  if (!(gap > 0) || gap > WORLD_POSE_CONFIG.maxInterpolationGapSeconds + EPSILON) return null
  const fraction = (seconds - left.t) / gap
  if (!(fraction > 0 && fraction < 1)) return null
  const interpolate = (points: ReadonlyArray<WorldPoint>, next: ReadonlyArray<WorldPoint>): WorldPoint[] => points.map((point, pointIndex) => ({
    x: point.x + (next[pointIndex].x - point.x) * fraction,
    y: point.y + (next[pointIndex].y - point.y) * fraction,
    z: point.z + (next[pointIndex].z - point.z) * fraction,
    visibility: Math.min(point.visibility, next[pointIndex].visibility),
  }))
  const sampled = { t: seconds, world: interpolate(left.world, right.world), image: interpolate(left.image, right.image) }
  return usableFrame(sampled) ? sampled : null
}

function wrapRadians(angle: number): number {
  return ((angle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
}

/**
 * Convert model-inferred metre geometry to camera-space targets: x unchanged, y/z inverted.
 * No video-aspect multiplication, mirroring, per-chapter facing rules or invented front-hand offsets.
 * Positive body yaw follows atan2(-lateral.z, lateral.x): a quarter turn faces camera right.
 */
export function mapWorldTargets(sample: WorldPoseFrame): LegacyPoseTargets | null {
  if (!usableFrame(sample)) return null
  const points = sample.world.map((point) => ({ ...point, y: -point.y, z: -point.z }))
  const at = (index: number): WorldPoint | undefined => {
    const point = points[index]
    return point && point.visibility >= WORLD_POSE_CONFIG.minVisibility
      ? point : undefined
  }
  const midpoint = (a: WorldPoint, b: WorldPoint): WorldPoint => ({
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2,
    visibility: Math.min(a.visibility, b.visibility),
  })
  const direction = (a: WorldPoint | undefined, b: WorldPoint | undefined): LegacyDirection | undefined => {
    if (!a || !b) return undefined
    const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z
    const length = Math.hypot(x, y, z)
    if (!finite(length) || length <= MIN_LENGTH) return undefined
    return { x: x / length, y: y / length, z: z / length }
  }
  const p = LANDMARK_INDEX
  const leftHip = points[p.leftHip], rightHip = points[p.rightHip]
  const leftShoulder = points[p.leftShoulder], rightShoulder = points[p.rightShoulder]
  const hipSide = direction(rightHip, leftHip)
  const shoulderSide = direction(rightShoulder, leftShoulder)
  if (!hipSide || !shoulderSide
    || Math.hypot(hipSide.x, hipSide.z) <= MIN_LENGTH
    || Math.hypot(shoulderSide.x, shoulderSide.z) <= MIN_LENGTH) return null
  const bodyYaw = wrapRadians(Math.atan2(-hipSide.z, hipSide.x))
  const shoulderYaw = Math.atan2(-shoulderSide.z, shoulderSide.x)
  const spineYaw = wrapRadians(shoulderYaw - bodyYaw)
  if (Math.abs(spineYaw) > WORLD_POSE_CONFIG.maxSpineYawRadians) return null
  const shoulders = midpoint(leftShoulder, rightShoulder), hips = midpoint(leftHip, rightHip)
  const directions: Partial<Record<LegacyBone, LegacyDirection>> = {
    spine: direction(hips, shoulders),
    upperArmL: direction(at(p.leftShoulder), at(p.leftElbow)),
    forearmL: direction(at(p.leftElbow), at(p.leftWrist)),
    upperArmR: direction(at(p.rightShoulder), at(p.rightElbow)),
    forearmR: direction(at(p.rightElbow), at(p.rightWrist)),
    thighL: direction(at(p.leftHip), at(p.leftKnee)),
    shinL: direction(at(p.leftKnee), at(p.leftAnkle)),
    thighR: direction(at(p.rightHip), at(p.rightKnee)),
    shinR: direction(at(p.rightKnee), at(p.rightAnkle)),
  }
  if (Object.values(directions).some((target) => !target)) return null
  const head = direction(shoulders, at(p.nose))
  if (head) directions.head = head
  return { directions, bodyYaw, spineYaw }
}
