import type { DerivedBodyPoints, PoseLandmark } from '../pose/types'

const EPSILON = 1e-8
export const REFERENCE_ASPECT = 16 / 9

export function resolveAspect(aspect?: number): number {
  return typeof aspect === 'number' && Number.isFinite(aspect) && aspect > 0 ? aspect : REFERENCE_ASPECT
}

export function aspectScaleTo16x9(aspect?: number): number {
  return resolveAspect(aspect) / REFERENCE_ASPECT
}

/**
 * 将归一化画面坐标换算成“等效 16:9 坐标”：x' = x · (W/H) / (16/9)，y 不变。
 * 16:9 画面上系数为 1，直接原样返回，保证既有阈值和逐帧输出完全不变。
 */
export function toEquivalent16x9Landmark(point: PoseLandmark, aspect?: number): PoseLandmark {
  const scale = aspectScaleTo16x9(aspect)
  if (scale === 1) return point
  return { ...point, x: point.x * scale }
}

export function toEquivalent16x9Landmarks(
  landmarks: ReadonlyArray<PoseLandmark>,
  aspect?: number,
): ReadonlyArray<PoseLandmark> {
  const scale = aspectScaleTo16x9(aspect)
  if (scale === 1) return landmarks
  return landmarks.map((point) => ({ ...point, x: point.x * scale }))
}

export function distance(a: Pick<PoseLandmark, 'x' | 'y'>, b: Pick<PoseLandmark, 'x' | 'y'>): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function midpoint(a: PoseLandmark, b: PoseLandmark): PoseLandmark {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: (a.z + b.z) / 2,
    visibility: Math.min(a.visibility, b.visibility),
    presence: Math.min(a.presence ?? 1, b.presence ?? 1),
  }
}

export function angleDegrees(a: PoseLandmark, joint: PoseLandmark, c: PoseLandmark): number {
  const bax = a.x - joint.x
  const bay = a.y - joint.y
  const bcx = c.x - joint.x
  const bcy = c.y - joint.y
  const denominator = Math.hypot(bax, bay) * Math.hypot(bcx, bcy)
  if (denominator < EPSILON) return 0
  const cosine = Math.min(1, Math.max(-1, (bax * bcx + bay * bcy) / denominator))
  return (Math.acos(cosine) * 180) / Math.PI
}

export function torsoLeanDegrees(shoulderMid: PoseLandmark, hipMid: PoseLandmark): number {
  const dx = Math.abs(shoulderMid.x - hipMid.x)
  const dy = Math.abs(shoulderMid.y - hipMid.y)
  return (Math.atan2(dx, Math.max(dy, EPSILON)) * 180) / Math.PI
}

export function deriveBodyPoints(
  leftShoulder: PoseLandmark,
  rightShoulder: PoseLandmark,
  leftHip: PoseLandmark,
  rightHip: PoseLandmark,
): DerivedBodyPoints {
  const shoulderMid = midpoint(leftShoulder, rightShoulder)
  const hipMid = midpoint(leftHip, rightHip)
  return {
    shoulderMid,
    hipMid,
    shoulderWidth: distance(leftShoulder, rightShoulder),
    hipWidth: distance(leftHip, rightHip),
    torsoLength: distance(shoulderMid, hipMid),
  }
}

export function normalizeDistance(value: number, reference: number): number {
  return reference > EPSILON ? value / reference : 0
}

export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

/** 三维夹角（度），用于模型自带的 worldLandmarks（米） */
export function angleDegrees3d(a: PoseLandmark, joint: PoseLandmark, c: PoseLandmark): number {
  const bax = a.x - joint.x
  const bay = a.y - joint.y
  const baz = a.z - joint.z
  const bcx = c.x - joint.x
  const bcy = c.y - joint.y
  const bcz = c.z - joint.z
  const denominator = Math.hypot(bax, bay, baz) * Math.hypot(bcx, bcy, bcz)
  if (denominator < EPSILON) return 0
  const cosine = Math.min(1, Math.max(-1, (bax * bcx + bay * bcy + baz * bcz) / denominator))
  return (Math.acos(cosine) * 180) / Math.PI
}

/**
 * 身体朝向（度）：0 = 正对镜头；左肩比右肩离镜头远为正。
 * 用 worldLandmarks 的两肩连线在水平面上的方向计算，二维画面算不出这个量。
 */
export function bodyYawDegrees(leftShoulder: PoseLandmark, rightShoulder: PoseLandmark): number {
  return (Math.atan2(leftShoulder.z - rightShoulder.z, leftShoulder.x - rightShoulder.x) * 180) / Math.PI
}
