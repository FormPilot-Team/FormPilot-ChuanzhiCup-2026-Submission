import type { PoseCandidate, MultiPoseFrame, TrackingSnapshot, TrackedPose, IdentityState } from './types'

interface Feature { x: number; y: number; scale: number; ratio: number | null }
interface Track { id: string; feature: Feature; vx: number; vy: number; lastSeen: number; seenCount: number; state: TrackedPose['state']; candidate: PoseCandidate | null; reliable: boolean }
interface Pair { track: number; candidate: number; cost: number }

const MAX_GAP_MS = 700
const RECONFIRM_MS = 1800
const MAX_DISTANCE = 0.22
const AMBIGUITY_MARGIN = 0.035

function visible(point: PoseCandidate['landmarks'][number] | undefined): point is PoseCandidate['landmarks'][number] {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.visibility >= 0.45
}

function featureOf(candidate: PoseCandidate): Feature | null {
  const points = [11, 12, 23, 24].map((index) => candidate.landmarks[index]).filter(visible)
  if (points.length < 2 || !candidate.bounds) return null
  const x = points.reduce((total, point) => total + point.x, 0) / points.length
  const y = points.reduce((total, point) => total + point.y, 0) / points.length
  const width = candidate.bounds.xMax - candidate.bounds.xMin
  const height = candidate.bounds.yMax - candidate.bounds.yMin
  const scale = Math.hypot(width, height)
  if (!Number.isFinite(scale) || scale < 0.03) return null
  const [leftShoulder, rightShoulder, leftHip, rightHip] = [11, 12, 23, 24].map((index) => candidate.landmarks[index])
  const shoulders = visible(leftShoulder) && visible(rightShoulder) ? Math.hypot(leftShoulder.x - rightShoulder.x, leftShoulder.y - rightShoulder.y) : null
  const hips = visible(leftHip) && visible(rightHip) ? Math.hypot(leftHip.x - rightHip.x, leftHip.y - rightHip.y) : null
  return { x, y, scale, ratio: shoulders !== null && hips !== null && hips > 0.01 ? shoulders / hips : null }
}

function pairCost(track: Track, next: Feature, timestampMs: number): number {
  const dt = Math.min(0.7, Math.max(0, (timestampMs - track.lastSeen) / 1000))
  const distance = Math.hypot(next.x - (track.feature.x + track.vx * dt), next.y - (track.feature.y + track.vy * dt))
  const scaleChange = Math.abs(Math.log(next.scale / track.feature.scale))
  const ratioChange = track.feature.ratio !== null && next.ratio !== null ? Math.min(1, Math.abs(Math.log(next.ratio / track.feature.ratio))) : 0
  return distance + 0.05 * scaleChange + 0.025 * ratioChange
}

/** Online session tracker. Track IDs are local to a source; this is not biometric identification. */
export class IdentityTracker {
  private tracks: Track[] = []
  private nextId = 1
  private sourceId = ''
  private lastFrameId = -1
  private lastTimestamp = -1
  private targetId: string | null = null
  private sessionId: string | null = null
  private identityState: IdentityState = 'waiting-selection'
  private requiresConfirmation = false

  reset(): void {
    this.tracks = []
    this.nextId = 1
    this.sourceId = ''
    this.lastFrameId = -1
    this.lastTimestamp = -1
    this.targetId = null
    this.sessionId = null
    this.identityState = 'waiting-selection'
    this.requiresConfirmation = false
  }

  select(trackId: string): boolean {
    const track = this.tracks.find((entry) => entry.id === trackId && entry.candidate && entry.reliable)
    if (!track) return false
    this.targetId = trackId
    this.sessionId = `fp-id-${Date.now()}`
    this.identityState = 'locked'
    this.requiresConfirmation = false
    return true
  }

  unlock(): void {
    this.targetId = null
    this.sessionId = null
    this.identityState = 'waiting-selection'
    this.requiresConfirmation = false
  }

  update(frame: MultiPoseFrame): TrackingSnapshot {
    if (frame.schemaVersion !== 1 || frame.topology !== 'mediapipe-33' || frame.coordinateSpace !== 'source-normalized' || frame.mirrored !== false) throw new Error('Unsupported FP-ID candidate contract')
    if (this.sourceId && this.sourceId !== frame.sourceId) this.reset()
    if (frame.frameId <= this.lastFrameId || frame.timestampMs <= this.lastTimestamp) return this.snapshot(this.lastTimestamp)
    this.sourceId = frame.sourceId
    this.lastFrameId = frame.frameId
    this.lastTimestamp = frame.timestampMs
    if (frame.detectorStatus !== 'ready') {
      this.markMissing(frame.timestampMs)
      return this.snapshot(frame.timestampMs)
    }

    const usable = frame.candidates.map((candidate) => ({ candidate, feature: featureOf(candidate) })).filter((entry): entry is { candidate: PoseCandidate; feature: Feature } => entry.feature !== null)
    const pairs: Pair[] = []
    this.tracks.forEach((track, trackIndex) => usable.forEach((entry, candidateIndex) => {
      const cost = pairCost(track, entry.feature, frame.timestampMs)
      if (cost <= MAX_DISTANCE && frame.timestampMs - track.lastSeen <= RECONFIRM_MS) pairs.push({ track: trackIndex, candidate: candidateIndex, cost })
    }))
    pairs.sort((a, b) => a.cost - b.cost)
    const ambiguousTracks = new Set<number>()
    for (let index = 0; index < this.tracks.length; index++) {
      const costs = pairs.filter((pair) => pair.track === index)
      if (costs.length > 1 && costs[1].cost - costs[0].cost < AMBIGUITY_MARGIN) ambiguousTracks.add(index)
    }
    const takenTracks = new Set<number>()
    const takenCandidates = new Set<number>()
    for (const pair of pairs) {
      if (takenTracks.has(pair.track) || takenCandidates.has(pair.candidate) || ambiguousTracks.has(pair.track)) continue
      const competitor = pairs.find((other) => other.candidate === pair.candidate && other.track !== pair.track && !takenTracks.has(other.track))
      if (competitor && Math.abs(competitor.cost - pair.cost) < AMBIGUITY_MARGIN) {
        ambiguousTracks.add(pair.track)
        ambiguousTracks.add(competitor.track)
        continue
      }
      const track = this.tracks[pair.track]
      const { feature, candidate } = usable[pair.candidate]
      const gapMs = frame.timestampMs - track.lastSeen
      if (track.id === this.targetId && gapMs > MAX_GAP_MS) this.requiresConfirmation = true
      const dt = Math.max(0.001, gapMs / 1000)
      const gain = 0.35 // alpha-beta style velocity update; simple and inspectable V0 baseline.
      track.vx = (1 - gain) * track.vx + gain * (feature.x - track.feature.x) / dt
      track.vy = (1 - gain) * track.vy + gain * (feature.y - track.feature.y) / dt
      track.feature = feature
      track.lastSeen = frame.timestampMs
      track.seenCount += 1
      track.candidate = candidate
      track.state = 'confirmed'
      track.reliable = true
      takenTracks.add(pair.track)
      takenCandidates.add(pair.candidate)
    }
    this.tracks.forEach((track, index) => {
      if (takenTracks.has(index)) return
      track.candidate = null
      track.reliable = false
      track.state = ambiguousTracks.has(index) ? 'ambiguous' : 'lost'
      if (track.id === this.targetId && ambiguousTracks.has(index)) this.requiresConfirmation = true
    })
    usable.forEach(({ candidate, feature }, index) => {
      if (takenCandidates.has(index)) return
      // Give every visible candidate a clickable tentative ID for manual reconfirmation.
      this.tracks.push({ id: `track-${this.nextId++}`, feature, vx: 0, vy: 0, lastSeen: frame.timestampMs, seenCount: 1, state: 'tentative', candidate, reliable: true })
    })
    this.tracks = this.tracks.filter((track) => track.id === this.targetId || (frame.timestampMs - track.lastSeen <= RECONFIRM_MS && (track.seenCount > 1 || track.candidate !== null)))
    this.updateIdentity(frame.timestampMs)
    return this.snapshot(frame.timestampMs)
  }

  private markMissing(timestampMs: number): void {
    this.tracks.forEach((track) => { track.candidate = null; track.reliable = false; track.state = 'lost' })
    this.updateIdentity(timestampMs)
  }

  private updateIdentity(timestampMs: number): void {
    if (!this.targetId) { this.identityState = 'waiting-selection'; return }
    const target = this.tracks.find((track) => track.id === this.targetId)
    if (target?.state === 'ambiguous') this.identityState = 'ambiguous'
    else if (this.requiresConfirmation || !target || timestampMs - target.lastSeen > RECONFIRM_MS) this.identityState = 'reconfirmation-required'
    else if (!target.candidate || !target.reliable) this.identityState = 'temporarily-lost'
    else this.identityState = 'locked'
  }

  private snapshot(timestampMs: number): TrackingSnapshot {
    const tracks: TrackedPose[] = this.tracks.map((track) => ({
      trackId: track.id, sessionId: track.id === this.targetId ? this.sessionId : null,
      candidate: track.candidate, timestampMs, confidence: track.candidate?.confidence ?? 0,
      state: track.state, isLockedTarget: track.id === this.targetId,
      associationReliable: track.reliable, center: { x: track.feature.x, y: track.feature.y },
    }))
    const target = tracks.find((track) => track.trackId === this.targetId)
    const scoringPose = this.identityState === 'locked' && target?.candidate
      ? { timestamp: timestampMs, landmarks: target.candidate.landmarks, confidence: target.candidate.confidence }
      : null
    return { timestampMs, sourceId: this.sourceId, identityState: this.identityState, targetTrackId: this.targetId, tracks, scoringPose }
  }
}
