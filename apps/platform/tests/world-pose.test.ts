import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  mapWorldTargets, parseWorldTrack, sampleWorldPose, WORLD_POSE_COORDINATES,
  type WorldPoint, type WorldPoseFrame, type WorldPoseTrack,
} from '../src/features/demo/worldPose'

/** Synthetic geometry for unit assertions; it is not a captured human performance. */
function cameraPoints(yaw = 0, shoulderYaw = yaw): WorldPoint[] {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0.1, z: 0, visibility: 0.95 }))
  const rotate = (x: number, y: number, z: number, angle: number): WorldPoint => ({
    x: x * Math.cos(angle) + z * Math.sin(angle), y,
    z: -x * Math.sin(angle) + z * Math.cos(angle), visibility: 0.95,
  })
  points[0] = rotate(0, 0.75, 0.06, shoulderYaw)
  points[11] = rotate(0.2, 0.5, 0, shoulderYaw)
  points[12] = rotate(-0.2, 0.5, 0, shoulderYaw)
  points[13] = rotate(0.4, 0.25, 0.1, shoulderYaw)
  points[14] = rotate(-0.4, 0.25, 0.1, shoulderYaw)
  points[15] = rotate(0.5, 0.05, 0.3, shoulderYaw)
  points[16] = rotate(-0.5, 0.05, 0.3, shoulderYaw)
  points[23] = rotate(0.15, 0, 0, yaw)
  points[24] = rotate(-0.15, 0, 0, yaw)
  points[25] = rotate(0.2, -0.4, 0.1, yaw)
  points[26] = rotate(-0.2, -0.4, 0.1, yaw)
  points[27] = rotate(0.2, -0.8, 0, yaw)
  points[28] = rotate(-0.2, -0.8, 0, yaw)
  return points
}

function frame(t: number, yaw = 0, shoulderYaw = yaw): WorldPoseFrame & { world: WorldPoint[]; image: WorldPoint[] } {
  const points = cameraPoints(yaw, shoulderYaw)
  return {
    t,
    world: points.map((point) => ({ ...point, y: -point.y, z: -point.z })),
    image: points.map((point) => ({ x: point.x + 0.5, y: 0.5 - point.y / 2, z: -point.z, visibility: point.visibility })),
  }
}

function track(frames: WorldPoseFrame[] = [frame(0), frame(0.1)]): WorldPoseTrack {
  return {
    schemaVersion: 1, sourceVideo: '/assets/routines/taijiquan-standard.mp4',
    duration: 1, fps: 10, landmarkCount: 33,
    provenance: 'Synthetic unit fixture, not human motion capture', coordinates: WORLD_POSE_COORDINATES, frames,
  }
}

function stored(source = track()) {
  const pack = (points: ReadonlyArray<WorldPoint>) => points.map((point) => [point.x, point.y, point.z, point.visibility])
  return { ...source, frames: source.frames.map((entry) => ({ t: entry.t, world: pack(entry.world), image: pack(entry.image) })) }
}

describe('display-only world track schema', () => {
  it('decodes the generator schema and retains source and single-view provenance', () => {
    const raw = stored()
    const before = JSON.stringify(raw)
    const decoded = parseWorldTrack(raw)!
    expect(decoded).toEqual(track())
    expect(decoded.frames[0].world[15].z).toBeCloseTo(-0.3)
    expect(JSON.stringify(raw)).toBe(before)
  })

  it.each([null, [], '', 1, undefined])('rejects a non-object input %j', (raw) => {
    expect(parseWorldTrack(raw)).toBeNull()
  })

  it.each([
    { schemaVersion: 2 }, { landmarkCount: 32 }, { duration: 0 }, { duration: Number.NaN },
    { duration: Number.POSITIVE_INFINITY }, { fps: 0 }, { fps: '10' }, { fps: Number.NaN },
    { sourceVideo: '' }, { sourceVideo: 'https://example.com/video.mp4' }, { sourceVideo: '/assets/routines/../bad.mp4' },
    { provenance: '' }, { provenance: '  ' }, { provenance: ' padded ' },
    { coordinates: 'unknown depth convention' }, { frames: [] }, { frames: {} },
  ])('rejects invalid metadata %j', (override) => {
    expect(parseWorldTrack({ ...stored(), ...override })).toBeNull()
  })

  it('rejects unsorted and duplicate times without quietly sorting them', () => {
    expect(parseWorldTrack(stored(track([frame(0.1), frame(0)])))).toBeNull()
    expect(parseWorldTrack(stored(track([frame(0), frame(0)])))).toBeNull()
  })

  it.each([-0.1, 1.1, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid frame times %s', (time) => {
    const raw = stored()
    raw.frames[1].t = time
    expect(parseWorldTrack(raw)).toBeNull()
  })

  it.each([
    { component: 0, value: Number.NaN }, { component: 1, value: Number.POSITIVE_INFINITY },
    { component: 2, value: Number.NEGATIVE_INFINITY }, { component: 3, value: -0.01 },
    { component: 3, value: 1.01 },
  ])('rejects invalid tuple components %j atomically', ({ component, value }) => {
    const raw = stored()
    raw.frames[1].world[15][component] = value
    expect(parseWorldTrack(raw)).toBeNull()
    const rawImage = stored()
    rawImage.frames[1].image[15][component] = value
    expect(parseWorldTrack(rawImage)).toBeNull()
  })

  it('rejects malformed tuples and incomplete detected frames', () => {
    const short = stored()
    short.frames[0].world.pop()
    expect(parseWorldTrack(short)).toBeNull()
    const tuple = stored()
    tuple.frames[0].world[0].pop()
    expect(parseWorldTrack(tuple)).toBeNull()
    const missingImage = stored()
    missingImage.frames[0].image = []
    expect(parseWorldTrack(missingImage)).toBeNull()
  })

  it('preserves explicit missing world detections, including remaining image landmarks', () => {
    const raw = stored()
    raw.frames[0].world = []
    const decoded = parseWorldTrack(raw)!
    expect(decoded.frames[0].world).toEqual([])
    expect(decoded.frames[0].image).toHaveLength(33)
    expect(sampleWorldPose(decoded, 0)).toBeNull()
    raw.frames[0].image = []
    expect(parseWorldTrack(raw)?.frames[0].image).toEqual([])
  })
})

describe('world pose sampling with synthetic unit fixtures', () => {
  it('interpolates metre x/y/z and conservatively keeps visibility without mutation', () => {
    const left = frame(0)
    const right = frame(0.1)
    right.world = right.world.map((point) => ({ x: point.x + 0.1, y: point.y + 0.2, z: point.z + 0.3, visibility: 0.7 }))
    const source = track([left, right])
    const before = JSON.stringify(source)
    const sampled = sampleWorldPose(source, 0.025)!
    expect(sampled.t).toBe(0.025)
    expect(sampled.world[15].x).toBeCloseTo(left.world[15].x + 0.025)
    expect(sampled.world[15].y).toBeCloseTo(left.world[15].y + 0.05)
    expect(sampled.world[15].z).toBeCloseTo(left.world[15].z + 0.075)
    expect(sampled.world[15].visibility).toBe(0.7)
    expect(JSON.stringify(source)).toBe(before)
  })

  it('copies exact valid first and last frames without requiring a valid neighbour', () => {
    const source = track([frame(0), { t: 0.1, world: [], image: [] }, frame(0.2)])
    expect(sampleWorldPose(source, 0)?.world).toEqual(source.frames[0].world)
    const last = sampleWorldPose(source, 0.2)!
    expect(last.world).toEqual(source.frames[2].world)
    expect(last.world).not.toBe(source.frames[2].world)
  })

  it('never bridges an explicit missing detection or pulls future data backwards', () => {
    const source = track([frame(0), { t: 0.1, world: [], image: [] }, frame(0.2)])
    for (const time of [0.05, 0.1, 0.15]) expect(sampleWorldPose(source, time)).toBeNull()
    expect(sampleWorldPose(track([frame(0.2), frame(0.3)]), 0.1)).toBeNull()
  })

  it('interpolates only up to the 0.25 second gap boundary', () => {
    expect(sampleWorldPose(track([frame(0), frame(0.25)]), 0.125)).not.toBeNull()
    expect(sampleWorldPose(track([frame(0), frame(0.251)]), 0.125)).toBeNull()
  })

  it('holds the final known pose for one frame at most, without extending its motion', () => {
    const source = track()
    expect(sampleWorldPose(source, 0.2)?.world).toEqual(source.frames[1].world)
    expect(sampleWorldPose(source, 0.2001)).toBeNull()
    expect(sampleWorldPose(source, 0.9)).toBeNull()
  })

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 1.01])('rejects invalid master times %s', (time) => {
    expect(sampleWorldPose(track(), time)).toBeNull()
  })

  it('does not interpolate across low visibility world limbs', () => {
    const low = frame(0.1)
    low.world[15].visibility = 0.49
    const source = track([frame(0), low, frame(0.2)])
    for (const time of [0.05, 0.1, 0.15]) expect(sampleWorldPose(source, time)).toBeNull()
    expect(sampleWorldPose(source, 0.2)).not.toBeNull()
  })

  it('keeps world pose usable when turning away naturally hides the 2D image wrist', () => {
    const source = frame(0)
    source.image[15].visibility = 0.1
    expect(sampleWorldPose(track([source]), 0)).not.toBeNull()
    expect(mapWorldTargets(source)).not.toBeNull()
    source.world[15].visibility = 0.1
    expect(sampleWorldPose(track([source]), 0)).toBeNull()
  })

  it('rejects corrupt numeric components even if called with an unparsed track', () => {
    const corrupt = frame(0)
    corrupt.world[15].z = Number.NaN
    expect(sampleWorldPose(track([corrupt]), 0)).toBeNull()
    expect(sampleWorldPose({ ...track(), fps: 0 }, 0)).toBeNull()
  })

  it('falls back around an isolated high-visibility front/back flip, including exact detections', () => {
    const source = track([frame(0), frame(0.1, Math.PI), frame(0.2), frame(0.3)])
    const before = JSON.stringify(source)
    for (const time of [0, 0.05, 0.1, 0.15, 0.2, 0.25]) expect(sampleWorldPose(source, time)).toBeNull()
    expect(sampleWorldPose(source, 0.3)).not.toBeNull()
    expect(JSON.stringify(source)).toBe(before)
  })

  it('also detects a shoulder-only discontinuity rather than trusting hip heading alone', () => {
    const source = track([frame(0), frame(0.1, 0, 100 * Math.PI / 180)])
    expect(sampleWorldPose(source, 0)).toBeNull()
    expect(sampleWorldPose(source, 0.05)).toBeNull()
    expect(sampleWorldPose(source, 0.1)).toBeNull()
  })

  it('keeps gradual turns across the +/-pi boundary without mistaking them for a full turn', () => {
    const source = track([frame(0, 170 * Math.PI / 180), frame(0.1, -170 * Math.PI / 180)])
    for (const time of [0, 0.05, 0.1]) expect(sampleWorldPose(source, time)).not.toBeNull()
    expect(Math.abs(mapWorldTargets(sampleWorldPose(source, 0.05)!)!.bodyYaw!)).toBeCloseTo(Math.PI)
  })

  it('uses a conservative 90-degree display boundary only within an adjacent 0.25-second gap', () => {
    const boundary = track([frame(0), frame(0.25, Math.PI / 2)])
    for (const time of [0, 0.125, 0.25]) expect(sampleWorldPose(boundary, time)).not.toBeNull()
    const flipped = track([frame(0), frame(0.25, 90.01 * Math.PI / 180)])
    for (const time of [0, 0.125, 0.25]) expect(sampleWorldPose(flipped, time)).toBeNull()
    const gap = track([frame(0), frame(0.251, Math.PI)])
    expect(sampleWorldPose(gap, 0)).not.toBeNull()
    expect(sampleWorldPose(gap, 0.251)).not.toBeNull()
    expect(sampleWorldPose(gap, 0.125)).toBeNull()
  })

  it('does not use missing or weak neighbours to infer a heading discontinuity', () => {
    const weak = frame(0.1, Math.PI)
    weak.world[15].visibility = 0.1
    const source = track([frame(0), weak, frame(0.2)])
    expect(sampleWorldPose(source, 0)).not.toBeNull()
    expect(sampleWorldPose(source, 0.1)).toBeNull()
    expect(sampleWorldPose(source, 0.2)).not.toBeNull()
  })
})

// Controlled-video derivatives stay local and ignored. Their absence is a SKIP, never fixture fabrication.
const localWorldPath = new URL('../public/assets/digital-human/taijiquan-world.json', import.meta.url)
const localWorldTrack = existsSync(localWorldPath) ? parseWorldTrack(JSON.parse(readFileSync(localWorldPath, 'utf8'))) : null

describe.skipIf(!localWorldTrack)('local single-view source regression, not human or medical validation', () => {
  it.each([186.8, 190.4, 269.6])('rejects the observed front/back inference flip at %s seconds', (seconds) => {
    expect(sampleWorldPose(localWorldTrack!, seconds)).toBeNull()
    expect(sampleWorldPose(localWorldTrack!, seconds - 0.05)).toBeNull()
  })

  it.each([237.5, 290.5, 298.5, 339.5])('retains the reported stable demonstration pose at %s seconds', (seconds) => {
    const sampled = sampleWorldPose(localWorldTrack!, seconds)
    expect(sampled).not.toBeNull()
    expect(mapWorldTargets(sampled!)).not.toBeNull()
  })
})

describe('single-view inferred 3D target mapping: geometry tests, not clinical validation', () => {
  it('preserves front-hand depth, metre geometry and anatomical left/right', () => {
    const targets = mapWorldTargets(frame(0))!
    expect(targets.bodyYaw).toBeCloseTo(0)
    expect(targets.spineYaw).toBeCloseTo(0)
    expect(targets.directions.upperArmL?.x).toBeGreaterThan(0)
    expect(targets.directions.upperArmR?.x).toBeLessThan(0)
    expect(targets.directions.upperArmL?.y).toBeLessThan(0)
    expect(targets.directions.forearmL?.z).toBeGreaterThan(0)
    for (const direction of Object.values(targets.directions)) {
      expect(Math.hypot(direction.x, direction.y, direction.z)).toBeCloseTo(1)
    }
  })

  it.each([
    { yaw: 0, expected: 0 },
    { yaw: Math.PI / 2, expected: Math.PI / 2 },
    { yaw: -Math.PI / 2, expected: -Math.PI / 2 },
    { yaw: Math.PI, expected: -Math.PI },
  ])('derives facing from hips: positive yaw is camera right ($yaw)', ({ yaw, expected }) => {
    expect(mapWorldTargets(frame(0, yaw))?.bodyYaw).toBeCloseTo(expected)
  })

  it('keeps different thigh and shin vectors instead of copying the other leg', () => {
    const source = frame(0)
    source.world[25] = { x: 0.3, y: 0.2, z: -0.2, visibility: 1 }
    source.world[27] = { x: 0.5, y: 0.3, z: -0.35, visibility: 1 }
    const targets = mapWorldTargets(source)!
    expect(targets.directions.thighL).not.toEqual(targets.directions.thighR)
    expect(targets.directions.shinL).not.toEqual(targets.directions.shinR)
    expect(targets.directions.shinL?.z).toBeGreaterThan(0)
  })

  it('uses shoulder yaw relative to body yaw, including the +/-pi wrap boundary', () => {
    const degrees = (value: number) => value * Math.PI / 180
    const result = mapWorldTargets(frame(0, degrees(170), degrees(-170)))!
    expect(result.bodyYaw).toBeCloseTo(degrees(170))
    expect(result.spineYaw).toBeCloseTo(degrees(20))
  })

  it('rejects inferred shoulders/hips that conflict by more than 60 degrees', () => {
    expect(mapWorldTargets(frame(0, 0, 61 * Math.PI / 180))).toBeNull()
    expect(mapWorldTargets(frame(0, 0, 59 * Math.PI / 180))).not.toBeNull()
    expect(mapWorldTargets(frame(0, 0, Math.PI))).toBeNull()
  })

  it.each([11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28])('requires visible core landmark %s', (index) => {
    const source = frame(0)
    source.world[index].visibility = 0.49
    expect(mapWorldTargets(source)).toBeNull()
  })

  it('omits unavailable head while requiring all nine core bone segments', () => {
    const source = frame(0)
    source.world[0].visibility = 0
    const targets = mapWorldTargets(source)!
    expect(targets.directions.head).toBeUndefined()
    expect(Object.keys(targets.directions)).toHaveLength(9)
  })

  it('rejects collapsed hips, horizontal facing ambiguity, torso or limbs', () => {
    const hip = frame(0)
    hip.world[23] = { ...hip.world[24] }
    expect(mapWorldTargets(hip)).toBeNull()
    const vertical = frame(0)
    vertical.world[23] = { ...vertical.world[24], y: vertical.world[24].y - 0.2 }
    expect(mapWorldTargets(vertical)).toBeNull()
    const torso = frame(0)
    torso.world[11] = { ...torso.world[23] }
    torso.world[12] = { ...torso.world[24] }
    expect(mapWorldTargets(torso)).toBeNull()
    const limb = frame(0)
    limb.world[15] = { ...limb.world[13] }
    expect(mapWorldTargets(limb)).toBeNull()
  })

  it('does not replace missing world data with image-only positions', () => {
    const source = frame(0)
    source.world = []
    expect(mapWorldTargets(source)).toBeNull()
    source.world = frame(0).world
    source.world[15].z = Number.POSITIVE_INFINITY
    expect(mapWorldTargets(source)).toBeNull()
  })

  it('does not mutate source, infer fixed chapter directions, or add made-up hand offsets', () => {
    const source = frame(0)
    const before = JSON.stringify(source)
    const targets = mapWorldTargets(source)!
    expect(Object.keys(targets).sort()).toEqual(['bodyYaw', 'directions', 'spineYaw'])
    expect(JSON.stringify(source)).toBe(before)
    // Uniform translation or scaling in metres must not change normalized bone targets.
    const moved = { ...source, world: source.world.map((point) => ({ ...point, x: point.x * 2 + 10, y: point.y * 2 + 3, z: point.z * 2 - 7 })) }
    const movedTargets = mapWorldTargets(moved)!
    for (const key of Object.keys(targets.directions) as (keyof typeof targets.directions)[]) {
      expect(movedTargets.directions[key]?.x).toBeCloseTo(targets.directions[key]!.x)
      expect(movedTargets.directions[key]?.y).toBeCloseTo(targets.directions[key]!.y)
      expect(movedTargets.directions[key]?.z).toBeCloseTo(targets.directions[key]!.z)
    }
  })
})
