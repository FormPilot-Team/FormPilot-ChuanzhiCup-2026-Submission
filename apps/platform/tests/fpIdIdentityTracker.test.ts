import { describe, expect, it } from 'vitest'
import { IdentityTracker } from '../src/features/fpId/IdentityTracker'
import type { MultiPoseFrame, PoseCandidate } from '../src/features/fpId/types'

function candidate(x: number, id: string): PoseCandidate {
  const landmarks = Array.from({ length: 33 }, () => ({ x, y: 0.5, z: 0, visibility: 0, presence: 0 }))
  for (const [index, dx, y] of [[11, -0.05, 0.3], [12, 0.05, 0.3], [23, -0.04, 0.55], [24, 0.04, 0.55]] as const) landmarks[index] = { x: x + dx, y, z: 0, visibility: 1, presence: 1 }
  return { candidateId: id, landmarks, confidence: 0.8, bounds: { xMin: x - 0.1, yMin: 0.2, xMax: x + 0.1, yMax: 0.9 } }
}

function frame(index: number, xs: number[], sourceId = 'test'): MultiPoseFrame {
  return { schemaVersion: 1, sourceId, frameId: index, timestampMs: index * 100, source: 'synthetic', imageSize: { width: 960, height: 540 }, topology: 'mediapipe-33', coordinateSpace: 'source-normalized', mirrored: false, detectorStatus: 'ready', inferenceMs: 0, delegate: null, candidates: xs.map((x, n) => candidate(x, `${index}-${n}`)) }
}

describe('IdentityTracker', () => {
  it('keeps the selected person when detection order flips or a bystander enters', () => {
    const tracker = new IdentityTracker()
    const first = tracker.update(frame(1, [0.2]))
    expect(first.scoringPose).toBeNull()
    expect(tracker.select(first.tracks[0].trackId)).toBe(true)
    const second = tracker.update(frame(2, [0.8, 0.22]))
    expect(second.identityState).toBe('locked')
    expect(second.tracks.find((track) => track.isLockedTarget)?.candidate?.candidateId).toBe('2-1')
    expect(second.scoringPose?.landmarks[11].x).toBeCloseTo(0.17)
  })

  it('pauses on a missing target and resumes only after a clear short-gap association', () => {
    const tracker = new IdentityTracker()
    const first = tracker.update(frame(1, [0.2]))
    tracker.select(first.tracks[0].trackId)
    expect(tracker.update(frame(2, [])).identityState).toBe('temporarily-lost')
    expect(tracker.update(frame(2, [])).scoringPose).toBeNull() // stale frame is ignored
    const recovered = tracker.update(frame(3, [0.22]))
    expect(recovered.identityState).toBe('locked')
    expect(recovered.scoringPose).not.toBeNull()
  })

  it('refuses ambiguous crossing and requires manual reconfirmation', () => {
    const tracker = new IdentityTracker()
    const first = tracker.update(frame(1, [0.45]))
    tracker.select(first.tracks[0].trackId)
    const crossing = tracker.update(frame(2, [0.43, 0.47]))
    expect(crossing.identityState).toBe('ambiguous')
    expect(crossing.scoringPose).toBeNull()
    const later = tracker.update(frame(3, [0.4, 0.5]))
    expect(later.scoringPose).toBeNull()
    const visible = later.tracks.find((track) => track.candidate && track.associationReliable)
    expect(visible).toBeDefined()
    expect(tracker.select(visible!.trackId)).toBe(true)
    expect(tracker.update(frame(4, [0.38, 0.52])).targetTrackId).toBe(visible!.trackId)
  })

  it('does not silently relink after a long absence or a new video source', () => {
    const tracker = new IdentityTracker()
    const first = tracker.update(frame(1, [0.2]))
    tracker.select(first.tracks[0].trackId)
    expect(tracker.update(frame(25, [0.2])).scoringPose).toBeNull()
    const nextSource = tracker.update(frame(1, [0.2], 'another-video'))
    expect(nextSource.identityState).toBe('waiting-selection')
    expect(nextSource.scoringPose).toBeNull()
  })
})
