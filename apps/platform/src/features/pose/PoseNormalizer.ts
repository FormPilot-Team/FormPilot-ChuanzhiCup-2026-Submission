import { deriveBodyPoints, resolveAspect, toEquivalent16x9Landmarks } from '../motion/geometry'
import { LANDMARK_INDEX, type DerivedBodyPoints, type PoseFrame, type PoseLandmark } from './types'

export interface NormalizedPoseFrame extends PoseFrame {
  /** 源画面宽高比 W / H（缺省按 16 / 9 处理） */
  aspect: number
  /** 等效 16:9 坐标下的关键点：x' = x · (W/H) / (16/9)，y 不变；用于角度与体态比例计算 */
  metricLandmarks: ReadonlyArray<PoseLandmark>
  body: DerivedBodyPoints
}

export function normalizePoseFrame(frame: PoseFrame, aspect = frame.aspect): NormalizedPoseFrame | null {
  const resolvedAspect = resolveAspect(aspect)
  const metricLandmarks = toEquivalent16x9Landmarks(frame.landmarks, resolvedAspect)
  const point = (index: number) => metricLandmarks[index]
  const leftShoulder = point(LANDMARK_INDEX.leftShoulder)
  const rightShoulder = point(LANDMARK_INDEX.rightShoulder)
  const leftHip = point(LANDMARK_INDEX.leftHip)
  const rightHip = point(LANDMARK_INDEX.rightHip)
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) return null
  const body = deriveBodyPoints(leftShoulder, rightShoulder, leftHip, rightHip)
  if (body.shoulderWidth <= 0 || body.torsoLength <= 0) return null
  return { ...frame, aspect: resolvedAspect, metricLandmarks, body }
}
