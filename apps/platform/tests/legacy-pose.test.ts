import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { mapLegacyTargets, sampleLegacyPose } from '../src/features/demo/legacyPose'
import { LANDMARK_INDEX } from '../src/features/pose/types'
import { ROUTINE_PROGRAMS } from '../src/features/routines/programs'
import { parseReferenceTrack, type ReferenceFrame, type ReferencePoint, type ReferenceTrack } from '../src/features/routines/followAlong/referenceTrack'

function landmarks(): ReferencePoint[] {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.3, visibility: 0.9 }))
  const set = (name: keyof typeof LANDMARK_INDEX, x: number, y: number) => { points[LANDMARK_INDEX[name]] = { x, y, visibility: 0.9 } }
  set('nose', 0.5, 0.1)
  // Anatomical left in the original front view appears on screen right.
  set('leftShoulder', 0.6, 0.3)
  set('rightShoulder', 0.4, 0.3)
  set('leftElbow', 0.8, 0.3)
  set('rightElbow', 0.4, 0.5)
  set('leftWrist', 0.8, 0.1)
  set('rightWrist', 0.2, 0.5)
  set('leftHip', 0.56, 0.6)
  set('rightHip', 0.44, 0.6)
  set('leftKnee', 0.56, 0.8)
  set('rightKnee', 0.44, 0.8)
  set('leftAnkle', 0.56, 1)
  set('rightAnkle', 0.44, 1)
  return points
}

function frame(t: number, overrides: Partial<ReferenceFrame> = {}): ReferenceFrame {
  return { t, confidence: 0.9, landmarks: landmarks(), ...overrides }
}

function track(frames: ReferenceFrame[] = [frame(0), frame(0.1), frame(0.2)]): ReferenceTrack {
  return { asset: '/assets/routines/baduanjin-standard.mp4', duration: 1, fps: 10, width: 1600, height: 900, frames }
}

describe('legacy display sampling with synthetic unit fixtures', () => {
  it('interpolates between adjacent frames without altering either source', () => {
    const left = frame(0)
    const right = frame(0.1, { confidence: 0.7, landmarks: landmarks().map((point) => ({ ...point, x: point.x + 0.1, visibility: 0.6 })) })
    const source = track([left, right])
    const before = JSON.stringify(source)
    const sampled = sampleLegacyPose(source, 0.025)!
    expect(sampled.t).toBe(0.025)
    expect(sampled.landmarks[11].x).toBeCloseTo(0.625)
    expect(sampled.landmarks[11].y).toBeCloseTo(0.3)
    expect(sampled.landmarks[11].visibility).toBe(0.6)
    expect(sampled.confidence).toBe(0.7)
    expect(sampled.aspect).toBeCloseTo(16 / 9)
    expect(JSON.stringify(source)).toBe(before)
  })

  it('returns independent copies at exact first and last frames', () => {
    const source = track()
    for (const t of [0, 0.2]) {
      const sampled = sampleLegacyPose(source, t)!
      expect(sampled).not.toBeNull()
      expect(sampled.landmarks).toEqual(source.frames[t === 0 ? 0 : 2].landmarks)
      expect(sampled.landmarks).not.toBe(source.frames[t === 0 ? 0 : 2].landmarks)
      expect(sampled.landmarks[0]).not.toBe(source.frames[0].landmarks[0])
    }
  })

  it('keeps an exact valid frame even when the next frame is a missing detection', () => {
    const source = track([frame(0), frame(0.1, { confidence: 0, landmarks: [] }), frame(0.2)])
    expect(sampleLegacyPose(source, 0)).not.toBeNull()
    expect(sampleLegacyPose(source, 0.05)).toBeNull()
    expect(sampleLegacyPose(source, 0.1)).toBeNull()
    expect(sampleLegacyPose(source, 0.15)).toBeNull()
    expect(sampleLegacyPose(source, 0.2)).not.toBeNull()
  })

  it('does not bridge a gap longer than 0.25 seconds', () => {
    expect(sampleLegacyPose(track([frame(0), frame(0.3)]), 0.15)).toBeNull()
    expect(sampleLegacyPose(track([frame(0), frame(0.25)]), 0.125)).not.toBeNull()
  })

  it('holds the last pose for at most one source frame and never extrapolates motion', () => {
    const source = track()
    expect(sampleLegacyPose(source, 0.3)?.landmarks).toEqual(source.frames[2].landmarks)
    expect(sampleLegacyPose(source, 0.3001)).toBeNull()
    expect(sampleLegacyPose(source, 0.9)).toBeNull()
    expect(sampleLegacyPose({ ...source, fps: 1 }, 0.45)).not.toBeNull()
    expect(sampleLegacyPose({ ...source, fps: 1 }, 0.4501)).toBeNull()
  })

  it('does not pull a future frame backwards before the track begins', () => {
    const source = track([frame(0.2), frame(0.3)])
    expect(sampleLegacyPose(source, 0.1)).toBeNull()
    expect(sampleLegacyPose(source, 0.2)).not.toBeNull()
  })

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.001])('rejects invalid master times %s', (time) => {
    expect(sampleLegacyPose(track(), time)).toBeNull()
  })

  it.each([
    { duration: 0 }, { duration: Number.NaN }, { fps: 0 }, { fps: Number.POSITIVE_INFINITY },
    { width: 0 }, { width: Number.NaN }, { height: -1 }, { height: Number.POSITIVE_INFINITY },
    { frames: [] },
  ])('rejects invalid track metadata %j', (override) => {
    expect(sampleLegacyPose({ ...track(), ...override }, 0)).toBeNull()
  })

  it.each([0, 0.49, Number.NaN, Number.POSITIVE_INFINITY, 1.01])('rejects unusable confidence %s', (confidence) => {
    expect(sampleLegacyPose(track([frame(0, { confidence }), frame(0.1)]), 0)).toBeNull()
    expect(sampleLegacyPose(track([frame(0), frame(0.1, { confidence })]), 0.05)).toBeNull()
  })

  it.each([
    { x: Number.NaN }, { y: Number.POSITIVE_INFINITY }, { visibility: Number.NaN },
    { visibility: -0.1 }, { visibility: 1.1 },
  ])('rejects corrupt landmark components %j', (override) => {
    const points = landmarks()
    points[15] = { ...points[15], ...override }
    expect(sampleLegacyPose(track([frame(0, { landmarks: points })]), 0)).toBeNull()
    expect(sampleLegacyPose(track([frame(0), frame(0.1, { landmarks: points })]), 0.05)).toBeNull()
  })

  it('rejects incomplete landmark arrays and ambiguous duplicate timestamps', () => {
    expect(sampleLegacyPose(track([frame(0, { landmarks: landmarks().slice(0, 32) })]), 0)).toBeNull()
    expect(sampleLegacyPose(track([frame(0), frame(0.1), frame(0.1)]), 0.1)).toBeNull()
  })

  it('does not interpolate a low visibility limb into a falsely visible one', () => {
    const points = landmarks()
    points[15].visibility = 0.1
    const sampled = sampleLegacyPose(track([frame(0, { landmarks: points }), frame(0.1)]), 0.09)!
    expect(sampled.landmarks[15].visibility).toBe(0.1)
    expect(mapLegacyTargets(sampled.landmarks, sampled.aspect)?.directions.forearmL).toBeUndefined()
    // The exact later frame is allowed to recover; no history is held by these pure functions.
    const recovered = sampleLegacyPose(track([frame(0, { landmarks: points }), frame(0.1)]), 0.1)!
    expect(mapLegacyTargets(recovered.landmarks, recovered.aspect)?.directions.forearmL).toBeDefined()
  })
})

describe('legacy 2D bone mapping with synthetic unit fixtures', () => {
  it('preserves anatomical sides, source x and y-up directions with zero invented depth', () => {
    const targets = mapLegacyTargets(landmarks())!
    expect(targets.directions.spine).toEqual({ x: 0, y: 1, z: 0 })
    expect(targets.directions.head).toEqual({ x: 0, y: 1, z: 0 })
    expect(targets.directions.upperArmL?.x).toBe(1)
    expect(targets.directions.upperArmL?.y).toBe(0)
    expect(targets.directions.forearmL?.y).toBe(1)
    expect(targets.directions.upperArmR?.y).toBe(-1)
    expect(targets.directions.forearmR?.x).toBe(-1)
    expect(targets.directions.thighL?.y).toBe(-1)
    expect(targets.directions.shinR?.y).toBe(-1)
    for (const direction of Object.values(targets.directions)) {
      expect(direction.z).toBe(0)
      expect(Math.hypot(direction.x, direction.y)).toBeCloseTo(1)
    }
  })

  it('corrects normalized x by the source video aspect', () => {
    const points = landmarks()
    points[13] = { ...points[13], x: 0.7, y: 0.4 }
    const direction = mapLegacyTargets(points, 2)?.directions.upperArmL
    expect(direction?.x).toBeCloseTo(2 / Math.sqrt(5))
    expect(direction?.y).toBeCloseTo(-1 / Math.sqrt(5))
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid aspect %s', (aspect) => {
    expect(mapLegacyTargets(landmarks(), aspect)).toBeNull()
  })

  it.each([11, 12, 23, 24])('rejects a missing or invisible body-centre landmark %s', (index) => {
    const points = landmarks()
    points[index].visibility = 0.49
    expect(mapLegacyTargets(points)).toBeNull()
    points[index] = { x: Number.NaN, y: 0.5, visibility: 1 }
    expect(mapLegacyTargets(points)).toBeNull()
  })

  it('rejects a collapsed torso rather than creating NaN bone rotations', () => {
    const points = landmarks()
    points[23] = { ...points[11] }
    points[24] = { ...points[12] }
    expect(mapLegacyTargets(points)).toBeNull()
    expect(mapLegacyTargets([])).toBeNull()
  })

  it('omits an occluded or degenerate segment without borrowing the other side', () => {
    const points = landmarks()
    points[15].visibility = 0
    points[26] = { ...points[24] }
    const targets = mapLegacyTargets(points)!
    expect(targets.directions.forearmL).toBeUndefined()
    expect(targets.directions.forearmR).toBeDefined()
    expect(targets.directions.thighR).toBeUndefined()
    expect(targets.directions.thighL).toBeDefined()
  })

  it('omits unavailable head and limb data without inventing depth, fingers or turn angles', () => {
    const points = landmarks()
    points[0].visibility = 0
    points[13].x = Number.NaN
    const mapped = mapLegacyTargets(points)!
    expect(mapped.directions.head).toBeUndefined()
    expect(mapped.directions.upperArmL).toBeUndefined()
    expect(mapped.directions.forearmL).toBeUndefined()
    expect(Object.keys(mapped)).toEqual(['directions'])
    expect(Object.values(mapped.directions).every((direction) => direction.z === 0)).toBe(true)
  })

  it('does not mutate or mirror the standard-video input', () => {
    const points = landmarks()
    const before = JSON.stringify(points)
    mapLegacyTargets(points, 16 / 9)
    expect(JSON.stringify(points)).toBe(before)
  })
})

describe('existing standard-video tracks: asset regression, not human or clinical validation', () => {
  it.each(ROUTINE_PROGRAMS)('samples the existing $id trajectory without bridging its missing detections', (program) => {
    const raw = JSON.parse(readFileSync(path.resolve(__dirname, '..', 'public', program.video.poseTrackSrc.slice(1)), 'utf8'))
    const reference = parseReferenceTrack(raw)!
    expect(reference.asset).toBe(program.video.src)
    let mappedFrames = 0
    for (const source of reference.frames) {
      const sampled = sampleLegacyPose(reference, source.t)
      if (source.confidence <= 0) {
        expect(sampled).toBeNull()
        continue
      }
      if (!sampled) continue
      const targets = mapLegacyTargets(sampled.landmarks, sampled.aspect)
      if (!targets) continue
      mappedFrames += 1
      for (const direction of Object.values(targets.directions)) {
        expect(Number.isFinite(direction.x) && Number.isFinite(direction.y)).toBe(true)
        expect(direction.z).toBe(0)
      }
    }
    expect(mappedFrames).toBeGreaterThan(0)
  })
})
