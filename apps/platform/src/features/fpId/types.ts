import type { PoseFrame, PoseLandmark } from '../pose/types'

/** #73/#74 shared v0.1 contract. Coordinates always refer to the unmirrored source image. */
export interface PoseCandidate {
  candidateId: string
  landmarks: ReadonlyArray<PoseLandmark>
  confidence: number
  bounds: { xMin: number; yMin: number; xMax: number; yMax: number } | null
  worldLandmarks?: ReadonlyArray<PoseLandmark>
}

export interface MultiPoseFrame {
  schemaVersion: 1
  sourceId: string
  frameId: number
  timestampMs: number
  source: 'camera' | 'video' | 'synthetic'
  imageSize: { width: number; height: number }
  topology: 'mediapipe-33'
  coordinateSpace: 'source-normalized'
  mirrored: false
  detectorStatus: 'ready' | 'not-ready' | 'error'
  inferenceMs: number | null
  delegate: 'GPU' | 'CPU' | null
  candidates: ReadonlyArray<PoseCandidate>
  error?: { code: string; message: string }
}

export type IdentityState = 'waiting-selection' | 'locked' | 'temporarily-lost' | 'ambiguous' | 'reconfirmation-required'
export type TrackState = 'tentative' | 'confirmed' | 'lost' | 'ambiguous'

export interface TrackedPose {
  trackId: string
  sessionId: string | null
  candidate: PoseCandidate | null
  timestampMs: number
  confidence: number
  state: TrackState
  isLockedTarget: boolean
  associationReliable: boolean
  center: { x: number; y: number }
}

export interface TrackingSnapshot {
  timestampMs: number
  sourceId: string
  identityState: IdentityState
  targetTrackId: string | null
  tracks: ReadonlyArray<TrackedPose>
  /** Only a confirmed selected person may enter the existing single-person scoring pipeline. */
  scoringPose: PoseFrame | null
}
