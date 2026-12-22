/**
 * The particle coach's body: a figure sculpted from simple shapes (a signed distance field, metres, y up, facing +z) and
 * covered with even rows of points. Made by this code, so there is no model file and nobody else's likeness.
 *
 * It stands in front of the person like a mirror: "left" is the left side of the screen (x < 0).
 */
type Vec = readonly [number, number, number]

// ---- bones ---------------------------------------------------------------------------------------------------------
export const BONES = [
  'pelvis', 'spine', 'chest', 'neck', 'head', 'clavicleL', 'upperArmL', 'foreArmL', 'handL', 'clavicleR', 'upperArmR', 'foreArmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
] as const
export type BoneName = typeof BONES[number]
export const BONE_INDEX = Object.fromEntries(BONES.map((name, index) => [name, index])) as Readonly<Record<BoneName, number>>

interface Bone { parent: BoneName | null; from: Vec; to: Vec }
const mirrored = (point: Vec): Vec => [-point[0], point[1], point[2]]
const RIGHT = {
  clavicle: { from: [0.03, 1.4, -0.02], to: [0.19, 1.39, -0.01] },
  upperArm: { from: [0.19, 1.38, -0.01], to: [0.222, 1.105, -0.015] },
  foreArm: { from: [0.222, 1.105, -0.015], to: [0.244, 0.86, 0.008] },
  hand: { from: [0.244, 0.86, 0.008], to: [0.25, 0.72, 0.025] },
  thigh: { from: [0.088, 0.92, -0.005], to: [0.092, 0.5, 0] },
  shin: { from: [0.092, 0.5, 0], to: [0.09, 0.085, -0.02] },
  foot: { from: [0.09, 0.085, -0.02], to: [0.096, 0.03, 0.13] },
} satisfies Record<string, { from: Vec; to: Vec }>
/** The arms are sculpted a little away from the body, so an armpit stays an armpit when they are lifted. Degrees. */
export const ARM_SPREAD = 24
const SHOULDER = RIGHT.upperArm.from
const SPREAD_COS = Math.cos((ARM_SPREAD * Math.PI) / 180), SPREAD_SIN = Math.sin((ARM_SPREAD * Math.PI) / 180)
const spread = (p: Vec): Vec => {
  const x = p[0] - SHOULDER[0], y = p[1] - SHOULDER[1]
  return [SHOULDER[0] + x * SPREAD_COS - y * SPREAD_SIN, SHOULDER[1] + x * SPREAD_SIN + y * SPREAD_COS, p[2]]
}
const limb = (parent: BoneName, part: keyof typeof RIGHT, side: 'L' | 'R'): Bone => {
  const turned = part === 'upperArm' || part === 'foreArm' || part === 'hand' ? spread : (p: Vec) => p
  const from = turned(RIGHT[part].from), to = turned(RIGHT[part].to)
  return { parent, from: side === 'R' ? from : mirrored(from), to: side === 'R' ? to : mirrored(to) }
}
export const SKELETON: Readonly<Record<BoneName, Bone>> = {
  pelvis: { parent: null, from: [0, 0.93, -0.005], to: [0, 1.0, -0.005] },
  spine: { parent: 'pelvis', from: [0, 1.0, -0.005], to: [0, 1.15, -0.005] },
  chest: { parent: 'spine', from: [0, 1.15, -0.01], to: [0, 1.38, -0.02] },
  neck: { parent: 'chest', from: [0, 1.41, -0.028], to: [0, 1.485, -0.018] },
  head: { parent: 'neck', from: [0, 1.5, -0.012], to: [0, 1.69, 0] },
  clavicleL: limb('chest', 'clavicle', 'L'), upperArmL: limb('clavicleL', 'upperArm', 'L'), foreArmL: limb('upperArmL', 'foreArm', 'L'), handL: limb('foreArmL', 'hand', 'L'),
  clavicleR: limb('chest', 'clavicle', 'R'), upperArmR: limb('clavicleR', 'upperArm', 'R'), foreArmR: limb('upperArmR', 'foreArm', 'R'), handR: limb('foreArmR', 'hand', 'R'),
  thighL: limb('pelvis', 'thigh', 'L'), shinL: limb('thighL', 'shin', 'L'), footL: limb('shinL', 'foot', 'L'),
  thighR: limb('pelvis', 'thigh', 'R'), shinR: limb('thighR', 'shin', 'R'), footR: limb('shinR', 'foot', 'R'),
}

// ---- the sculpture ---------------------------------------------------------------------------------------------------
type Shape = (x: number, y: number, z: number) => number

function ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Shape {
  return (x, y, z) => {
    const ax = (x - cx) / rx, ay = (y - cy) / ry, az = (z - cz) / rz
    const k0 = Math.sqrt(ax * ax + ay * ay + az * az)
    const bx = ax / rx, by = ay / ry, bz = az / rz
    const k1 = Math.sqrt(bx * bx + by * by + bz * bz)
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1
  }
}
function capsule(a: Vec, b: Vec, ra: number, rb: number): Shape {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]
  const length2 = bx * bx + by * by + bz * bz
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2]
    const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / length2))
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t)
  }
}
/** Smooth union and subtraction (polynomial): shapes flow into each other over `k` metres. */
const blend = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25 }
const carve = (a: number, b: number, k: number) => -blend(-a, b, k)
const both = (build: (sign: 1 | -1) => Shape): Shape => { const left = build(-1), right = build(1); return (x, y, z) => (x < 0 ? left(x, y, z) : right(x, y, z)) }

function headShape(): Shape {
  const cranium = ellipsoid(0, 1.617, -0.012, 0.077, 0.088, 0.096)
  const face = ellipsoid(0, 1.553, 0.026, 0.059, 0.08, 0.066)
  const jaw = ellipsoid(0, 1.512, 0.026, 0.047, 0.034, 0.05)
  const chin = ellipsoid(0, 1.493, 0.06, 0.021, 0.015, 0.018)
  const cheek = both((s) => ellipsoid(s * 0.037, 1.551, 0.058, 0.02, 0.018, 0.018))
  const brow = both((s) => ellipsoid(s * 0.029, 1.596, 0.074, 0.022, 0.0055, 0.0105))
  const socket = both((s) => ellipsoid(s * 0.03, 1.576, 0.105, 0.0185, 0.0125, 0.0185))
  const lid = both((s) => ellipsoid(s * 0.03, 1.574, 0.0755, 0.0155, 0.0115, 0.0125))
  const bridge = capsule([0, 1.587, 0.086], [0, 1.551, 0.108], 0.0075, 0.0095)
  const tip = ellipsoid(0, 1.546, 0.11, 0.0105, 0.009, 0.0105)
  const wing = both((s) => ellipsoid(s * 0.011, 1.542, 0.099, 0.0065, 0.0065, 0.009))
  const upperLip = both((s) => ellipsoid(s * 0.008, 1.5225, 0.0845, 0.0165, 0.0042, 0.0085))
  const lowerLip = ellipsoid(0, 1.5135, 0.0835, 0.0175, 0.0055, 0.0085)
  const ear = both((s) => ellipsoid(s * 0.0745, 1.563, -0.006, 0.0085, 0.0225, 0.0145))
  // Hair: a close cap drawn back into a bun; the face is left free by a cut that follows the hairline.
  const cap = ellipsoid(0, 1.624, -0.021, 0.0855, 0.0935, 0.1)
  const free = ellipsoid(0, 1.553, 0.092, 0.078, 0.092, 0.092)
  const nape = ellipsoid(0, 1.47, -0.03, 0.12, 0.075, 0.12)
  const bun = ellipsoid(0, 1.741, -0.04, 0.0385, 0.035, 0.0385)
  const hair: Shape = (x, y, z) => blend(carve(carve(cap(x, y, z), free(x, y, z), 0.012), nape(x, y, z), 0.02), bun(x, y, z), 0.012)
  return (x, y, z) => {
    let d = blend(cranium(x, y, z), face(x, y, z), 0.045)
    d = blend(d, jaw(x, y, z), 0.03)
    d = blend(d, chin(x, y, z), 0.022)
    d = blend(d, cheek(x, y, z), 0.024)
    d = blend(d, brow(x, y, z), 0.014)
    d = carve(d, socket(x, y, z), 0.014)
    d = blend(d, lid(x, y, z), 0.005)
    d = blend(d, bridge(x, y, z), 0.011)
    d = blend(d, tip(x, y, z), 0.007)
    d = blend(d, wing(x, y, z), 0.005)
    d = blend(d, upperLip(x, y, z), 0.008)
    d = blend(d, lowerLip(x, y, z), 0.008)
    d = blend(d, ear(x, y, z), 0.01)
    return blend(d, hair(x, y, z), 0.004)
  }
}

function torsoShape(): Shape {
  const neck = capsule([0, 1.52, -0.018], [0, 1.4, -0.03], 0.049, 0.056)
  const trapezius = both((s) => capsule([s * 0.012, 1.465, -0.036], [s * 0.15, 1.402, -0.03], 0.034, 0.034))
  const deltoid = both((s) => ellipsoid(s * 0.183, 1.375, -0.01, 0.05, 0.058, 0.053))
  const collar = both((s) => capsule([s * 0.014, 1.388, 0.05], [s * 0.155, 1.405, 0.022], 0.008, 0.008))
  const ribs = ellipsoid(0, 1.265, -0.012, 0.152, 0.17, 0.1)
  const chest = both((s) => ellipsoid(s * 0.066, 1.305, 0.05, 0.08, 0.055, 0.04))
  const belly = ellipsoid(0, 1.08, -0.002, 0.122, 0.16, 0.084)
  const pelvis = ellipsoid(0, 0.94, -0.006, 0.146, 0.095, 0.096)
  return (x, y, z) => {
    let d = blend(ribs(x, y, z), chest(x, y, z), 0.05)
    d = blend(d, belly(x, y, z), 0.09)
    d = blend(d, pelvis(x, y, z), 0.08)
    d = blend(d, trapezius(x, y, z), 0.06)
    d = blend(d, deltoid(x, y, z), 0.055)
    d = blend(d, collar(x, y, z), 0.022)
    return blend(d, neck(x, y, z), 0.035)
  }
}

function limbShape(): Shape {
  const parts = both((s) => {
    const at = (p: Vec): Vec => [s * p[0], p[1], p[2]]
    const upper = capsule(at(RIGHT.upperArm.from), at(RIGHT.upperArm.to), 0.045, 0.036)
    const biceps = ellipsoid(s * 0.205, 1.255, 0.004, 0.037, 0.085, 0.038)
    const fore = capsule(at(RIGHT.foreArm.from), at(RIGHT.foreArm.to), 0.036, 0.023)
    const palm = ellipsoid(s * 0.249, 0.812, 0.014, 0.016, 0.05, 0.034)
    const fingers = ellipsoid(s * 0.25, 0.748, 0.024, 0.012, 0.045, 0.028)
    const thumb = capsule([s * 0.243, 0.825, 0.04], [s * 0.238, 0.775, 0.058], 0.01, 0.008)
    const thigh = capsule(at(RIGHT.thigh.from), at(RIGHT.thigh.to), 0.08, 0.052)
    const calf = ellipsoid(s * 0.093, 0.37, -0.03, 0.046, 0.11, 0.046)
    const shin = capsule(at(RIGHT.shin.from), at(RIGHT.shin.to), 0.051, 0.033)
    const heel = ellipsoid(s * 0.09, 0.045, -0.025, 0.032, 0.04, 0.04)
    const foot = ellipsoid(s * 0.096, 0.034, 0.055, 0.039, 0.03, 0.095)
    return (x, y, z) => {
      // Back to the hanging arm it was modelled as.
      const ax = x - s * SHOULDER[0], ay = y - SHOULDER[1]
      const hx = s * SHOULDER[0] + ax * SPREAD_COS + s * ay * SPREAD_SIN, hy = SHOULDER[1] - s * ax * SPREAD_SIN + ay * SPREAD_COS
      let arm = blend(upper(hx, hy, z), biceps(hx, hy, z), 0.03)
      arm = blend(arm, fore(hx, hy, z), 0.025)
      arm = blend(arm, palm(hx, hy, z), 0.022)
      arm = blend(arm, fingers(hx, hy, z), 0.02)
      arm = blend(arm, thumb(hx, hy, z), 0.012)
      let leg = blend(thigh(x, y, z), shin(x, y, z), 0.03)
      leg = blend(leg, calf(x, y, z), 0.03)
      leg = blend(leg, heel(x, y, z), 0.03)
      leg = blend(leg, foot(x, y, z), 0.035)
      return Math.min(arm, leg)
    }
  })
  return parts
}

const HEAD = headShape()
const TORSO = torsoShape()
const LIMBS = limbShape()
/** The whole figure. The parts are only evaluated near themselves. */
export function figureDistance(x: number, y: number, z: number): number {
  let d = y > 1.36 ? HEAD(x, y, z) : 1
  if (y > 0.72 && y < 1.6) d = blend(d, TORSO(x, y, z), 0.016)
  if (y < 1.5) d = blend(d, LIMBS(x, y, z), 0.03)
  return d
}

// ---- rows of points ----------------------------------------------------------------------------------------------------
export interface FigureCloud {
  count: number
  positions: Float32Array
  normals: Float32Array
  /** Three bones per point and their shares. */
  bones: Float32Array
  weights: Float32Array
  /** How much each point follows lifted shoulders, 0–1. */
  lifts: Float32Array
  /** 0–1 per point, for the shader's small variations. */
  seeds: Float32Array
}

function segmentDistance(bone: Bone, x: number, y: number, z: number): number {
  const [ax, ay, az] = bone.from
  const bx = bone.to[0] - ax, by = bone.to[1] - ay, bz = bone.to[2] - az
  const t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by + (z - az) * bz) / (bx * bx + by * by + bz * bz)))
  return Math.hypot(x - ax - bx * t, y - ay - by * t, z - az - bz * t)
}
/** Half the thickness of each part, so a wide chest and a thin arm compare fairly. */
const THICKNESS: Readonly<Record<BoneName, number>> = {
  pelvis: 0.12, spine: 0.11, chest: 0.11, neck: 0.05, head: 0.075, clavicleL: 0.04, clavicleR: 0.04, upperArmL: 0.043, upperArmR: 0.043, foreArmL: 0.03, foreArmR: 0.03, handL: 0.022, handR: 0.022,
  thighL: 0.068, thighR: 0.068, shinL: 0.044, shinR: 0.044, footL: 0.034, footR: 0.034,
}
const NEIGHBOURS = Object.fromEntries(BONES.map((name) => [name, BONES.filter((other) => SKELETON[other].parent === name || SKELETON[name].parent === other)])) as Record<BoneName, BoneName[]>
/** Over how many metres one part hands over to the next: long in the trunk, short where a shoulder turns far. */
const HANDOVER: Partial<Record<BoneName, number>> = { neck: 0.05, head: 0.045, chest: 0.11, spine: 0.12, pelvis: 0.1, clavicleL: 0.11, clavicleR: 0.11, thighL: 0.09, thighR: 0.09 }
const handover = (a: BoneName, b: BoneName) => (a.startsWith('upperArm') || b.startsWith('upperArm') ? (a.startsWith('foreArm') || b.startsWith('foreArm') ? 0.05 : 0.035) : Math.max(HANDOVER[a] ?? 0.05, HANDOVER[b] ?? 0.05))

/** The three parts a point follows and how much, so no joint opens a seam. */
function skin(x: number, y: number, z: number): { bones: [number, number, number]; weights: [number, number, number]; first: BoneName } {
  const sameSide = (name: BoneName) => !(name.endsWith('L') && x > 0.004) && !(name.endsWith('R') && x < -0.004)
  let first: BoneName = 'chest'
  let nearest = Infinity
  for (const name of BONES) {
    if (!sameSide(name)) continue
    const d = segmentDistance(SKELETON[name], x, y, z) - THICKNESS[name]
    if (d < nearest) { nearest = d; first = name }
  }
  const shares: [number, number][] = [[BONE_INDEX[first], 1]]
  for (const name of NEIGHBOURS[first]) {
    if (!sameSide(name)) continue
    const t = Math.max(0, Math.min(1, 1 - (segmentDistance(SKELETON[name], x, y, z) - THICKNESS[name] - nearest) / handover(first, name)))
    if (t > 0) shares.push([BONE_INDEX[name], t * t * (3 - 2 * t)])
  }
  shares.sort((a, b) => b[1] - a[1])
  while (shares.length < 3) shares.push([shares[0][0], 0])
  const sum = shares[0][1] + shares[1][1] + shares[2][1]
  return { bones: [shares[0][0], shares[1][0], shares[2][0]], weights: [shares[0][1] / sum, shares[1][1] / sum, shares[2][1] / sum], first }
}

const smooth = (from: number, to: number, value: number) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t) }
/** How far a point rises with the shoulders: the arms all the way, the slope of the shoulders less and less towards the neck. */
function liftOf(first: BoneName, x: number, y: number): number {
  if (first === 'head' || first === 'neck') return 0.12 * smooth(1.5, 1.42, y)
  if (/^(upperArm|foreArm|hand)/u.test(first)) return 1
  return smooth(0.02, 0.15, Math.abs(x)) * smooth(1.14, 1.34, y)
}

function pseudoRandom(seed: number): () => number {
  let state = seed
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296 }
}

export type FigureKind = 'body' | 'bust'
/** Below this height the bust dissolves. */
export const BUST_FLOOR = 1.2
/** The top of the hair bun. */
const TOP = 1.79

interface SlicePlan {
  /** Grid size for finding outlines, and the distance between dots along an outline, metres. */
  cell: number
  dot: number
  /** The two directions of the slice plane and where to look in it. */
  axes: 'xz' | 'xy'
  low: readonly [number, number]
  high: readonly [number, number]
  levels: readonly number[]
  /** Keeps the dots this slice direction draws well; the other direction takes the rest. */
  keep: (slope: number) => boolean
}

/**
 * Outlines of the figure in one plane (marching squares), as even rows of dots. Level slices draw everything upright;
 * front-to-back slices draw what is nearly flat: the crown, the shoulders, the feet.
 */
function traceSlice(plan: SlicePlan, level: number, emit: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => void): void {
  const { cell, dot, axes, low, high, keep } = plan
  const flat = axes === 'xz'
  const at = (u: number, v: number) => (flat ? figureDistance(u, level, v) : figureDistance(u, v, level))
  const columns = Math.ceil((high[0] - low[0]) / cell), rows = Math.ceil((high[1] - low[1]) / cell)
  const values = new Float32Array((columns + 1) * (rows + 1))
  const id = (i: number, j: number) => j * (columns + 1) + i
  let inside = false
  for (let j = 0; j <= rows; j += 1) {
    for (let i = 0; i <= columns; i += 1) {
      const d = at(low[0] + i * cell, low[1] + j * cell)
      values[id(i, j)] = d
      if (d < 0) inside = true
      // Far from the surface there is nothing to find: the neighbours within that distance have the same sign.
      for (let skip = Math.floor((Math.abs(d) * 0.8) / cell) - 1; skip > 0 && i < columns; skip -= 1) { i += 1; values[id(i, j)] = d }
    }
  }
  if (!inside) return
  // Crossings live on grid edges; every cell joins two (or, at a saddle, four) of them.
  const size = values.length
  const links = new Map<number, number[]>()
  const join = (a: number, b: number) => { (links.get(a) ?? links.set(a, []).get(a)!).push(b); (links.get(b) ?? links.set(b, []).get(b)!).push(a) }
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const sw = values[id(i, j)] < 0, se = values[id(i + 1, j)] < 0, ne = values[id(i + 1, j + 1)] < 0, nw = values[id(i, j + 1)] < 0
      if (sw === se && se === ne && ne === nw) continue
      const south = id(i, j), north = id(i, j + 1), west = size + id(i, j), east = size + id(i + 1, j)
      const edges: number[] = []
      if (sw !== se) edges.push(south)
      if (se !== ne) edges.push(east)
      if (ne !== nw) edges.push(north)
      if (nw !== sw) edges.push(west)
      if (edges.length === 2) join(edges[0], edges[1])
      else if (sw) { join(south, west); join(north, east) } else { join(south, east); join(north, west) }
    }
  }
  const crossing = (edge: number): [number, number] => {
    const upright = edge >= size
    const cellId = upright ? edge - size : edge
    const i = cellId % (columns + 1), j = Math.floor(cellId / (columns + 1))
    const from = values[cellId], to = values[upright ? cellId + columns + 1 : cellId + 1]
    const t = from / (from - to)
    return [low[0] + (i + (upright ? 0 : t)) * cell, low[1] + (j + (upright ? t : 0)) * cell]
  }
  const place = (u0: number, v0: number) => {
    let u = u0, v = v0
    const e = 0.0012
    for (let step = 0; step < 2; step += 1) {
      const d = at(u, v)
      const gu = (at(u + e, v) - at(u - e, v)) / (2 * e), gv = (at(u, v + e) - at(u, v - e)) / (2 * e)
      const g = gu * gu + gv * gv
      if (g < 0.02) break
      u -= Math.max(-0.006, Math.min(0.006, (d * gu) / g)); v -= Math.max(-0.006, Math.min(0.006, (d * gv) / g))
    }
    const x = u, y = flat ? level : v, z = flat ? v : level
    const nx = figureDistance(x + e, y, z) - figureDistance(x - e, y, z), ny = figureDistance(x, y + e, z) - figureDistance(x, y - e, z), nz = figureDistance(x, y, z + e) - figureDistance(x, y, z - e)
    const nl = Math.hypot(nx, ny, nz) || 1
    if (keep(Math.abs(ny / nl))) emit(x, y, z, nx / nl, ny / nl, nz / nl)
  }
  for (const start of [...links.keys()]) {
    if (!links.get(start)?.length) continue
    let current = start
    let [u, v] = crossing(start)
    let walked = dot
    for (;;) {
      const next = links.get(current)?.pop()
      if (next === undefined) break
      const back = links.get(next)
      back?.splice(back.indexOf(current), 1)
      const [nu, nv] = crossing(next)
      const length = Math.hypot(nu - u, nv - v)
      while (walked <= length) { place(u + ((nu - u) * walked) / length, v + ((nv - v) * walked) / length); walked += dot }
      walked -= length
      current = next; u = nu; v = nv
    }
  }
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.max(1, Math.round((to - from) / step)) }, (_, index) => from + step * (index + 0.5))

/** Sculpts the figure slice by slice; pauses after each one, so a page can stay responsive meanwhile. */
function* figureSlices(kind: FigureKind): Generator<void, FigureCloud> {
  const bust = kind === 'bust'
  const random = pseudoRandom(bust ? 11 : 7)
  const positions: number[] = []
  const normals: number[] = []
  const bones: number[] = []
  const weights: number[] = []
  const lifts: number[] = []
  const seeds: number[] = []
  const emit = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    const owner = skin(x, y, z)
    positions.push(x, y, z)
    normals.push(nx, ny, nz)
    bones.push(...owner.bones)
    weights.push(...owner.weights)
    lifts.push(liftOf(owner.first, x, y))
    seeds.push(random())
  }
  const upright = (slope: number) => slope <= 0.74
  const level = (slope: number) => slope > 0.74
  const plans: SlicePlan[] = bust ? [
    { axes: 'xz', cell: 0.007, dot: 0.0036, low: [-0.115, -0.2], high: [0.115, 0.14], levels: range(1.478, TOP, 0.0036), keep: upright },
    { axes: 'xz', cell: 0.011, dot: 0.0044, low: [-0.33, -0.15], high: [0.33, 0.13], levels: range(BUST_FLOOR, 1.478, 0.0046), keep: upright },
    { axes: 'xy', cell: 0.008, dot: 0.0036, low: [-0.115, 1.47], high: [0.115, TOP + 0.01], levels: range(-0.19, 0.13, 0.0036), keep: level },
    { axes: 'xy', cell: 0.011, dot: 0.0044, low: [-0.29, 1.3], high: [0.29, 1.47], levels: range(-0.1, 0.12, 0.0044), keep: level },
  ] : [
    { axes: 'xz', cell: 0.008, dot: 0.0062, low: [-0.115, -0.2], high: [0.115, 0.14], levels: range(1.478, TOP, 0.0062), keep: upright },
    { axes: 'xz', cell: 0.012, dot: 0.0082, low: [-0.5, -0.15], high: [0.5, 0.18], levels: range(0.002, 1.478, 0.0088), keep: upright },
    { axes: 'xy', cell: 0.01, dot: 0.0062, low: [-0.115, 1.47], high: [0.115, TOP + 0.01], levels: range(-0.19, 0.13, 0.0062), keep: level },
    { axes: 'xy', cell: 0.012, dot: 0.0082, low: [-0.29, 1.3], high: [0.29, 1.47], levels: range(-0.1, 0.12, 0.0082), keep: level },
    { axes: 'xy', cell: 0.01, dot: 0.0078, low: [-0.15, -0.01], high: [0.15, 0.1], levels: range(-0.07, 0.155, 0.0078), keep: level },
  ]
  for (const plan of plans) for (const value of plan.levels) { traceSlice(plan, value, emit); yield }
  return { count: seeds.length, positions: new Float32Array(positions), normals: new Float32Array(normals), bones: new Float32Array(bones), weights: new Float32Array(weights), lifts: new Float32Array(lifts), seeds: new Float32Array(seeds) }
}

export function buildFigure(kind: FigureKind): FigureCloud {
  const slices = figureSlices(kind)
  for (;;) { const step = slices.next(); if (step.done) return step.value }
}

const sculpted = new Map<FigureKind, Promise<FigureCloud>>()
const WORK_MS = 9

/** The same figure, made in short stretches between pictures and kept for the next page part that shows it. */
export function sculptFigure(kind: FigureKind): Promise<FigureCloud> {
  const known = sculpted.get(kind)
  if (known) return known
  const work = new Promise<FigureCloud>((resolve, reject) => {
    const slices = figureSlices(kind)
    const stretch = () => {
      try {
        const until = performance.now() + WORK_MS
        for (;;) {
          const step = slices.next()
          if (step.done) return resolve(step.value)
          if (performance.now() > until) break
        }
        setTimeout(stretch, 0)
      } catch (error) { reject(error instanceof Error ? error : new Error(String(error))) }
    }
    stretch()
  })
  sculpted.set(kind, work)
  return work
}
