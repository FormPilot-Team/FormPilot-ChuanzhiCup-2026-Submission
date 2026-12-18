import { angleDegrees, distance } from '../motion/geometry'
import type { NormalizedPoseFrame } from '../pose/PoseNormalizer'
import { LANDMARK_INDEX, type PoseLandmark } from '../pose/types'

export const GESTURE_VISIBILITY_THRESHOLD = 0.65

const REQUIRED_INDICES = [
  LANDMARK_INDEX.leftShoulder,
  LANDMARK_INDEX.rightShoulder,
  LANDMARK_INDEX.leftElbow,
  LANDMARK_INDEX.rightElbow,
  LANDMARK_INDEX.leftWrist,
  LANDMARK_INDEX.rightWrist,
  LANDMARK_INDEX.leftHip,
  LANDMARK_INDEX.rightHip,
] as const

function requiredLandmarksAreVisible(pose: NormalizedPoseFrame): boolean {
  return pose.confidence >= GESTURE_VISIBILITY_THRESHOLD
    && REQUIRED_INDICES.every((index) => {
      const landmark = pose.landmarks[index]
      return landmark && landmark.visibility >= GESTURE_VISIBILITY_THRESHOLD && (landmark.presence ?? 1) >= GESTURE_VISIBILITY_THRESHOLD
    })
}

function isWithinChestHeight(point: Pick<PoseLandmark, 'y'>, pose: NormalizedPoseFrame): boolean {
  const top = pose.body.shoulderMid.y + pose.body.torsoLength * 0.08
  const bottom = pose.body.hipMid.y - pose.body.torsoLength * 0.12
  return point.y >= Math.min(top, bottom) && point.y <= Math.max(top, bottom)
}

function midpoint2d(a: PoseLandmark, b: PoseLandmark): Pick<PoseLandmark, 'x' | 'y'> {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

export function detectStartGesture(pose: NormalizedPoseFrame): boolean {
  if (!requiredLandmarksAreVisible(pose)) return false
  const leftShoulder = pose.metricLandmarks[LANDMARK_INDEX.leftShoulder]
  const rightShoulder = pose.metricLandmarks[LANDMARK_INDEX.rightShoulder]
  const leftElbow = pose.metricLandmarks[LANDMARK_INDEX.leftElbow]
  const rightElbow = pose.metricLandmarks[LANDMARK_INDEX.rightElbow]
  const leftWrist = pose.metricLandmarks[LANDMARK_INDEX.leftWrist]
  const rightWrist = pose.metricLandmarks[LANDMARK_INDEX.rightWrist]
  const wristMid = midpoint2d(leftWrist, rightWrist)
  const leftElbowAngle = angleDegrees(leftShoulder, leftElbow, leftWrist)
  const rightElbowAngle = angleDegrees(rightShoulder, rightElbow, rightWrist)
  const wristDistanceRatio = distance(leftWrist, rightWrist) / pose.body.shoulderWidth
  const wristCenterOffset = Math.abs(wristMid.x - pose.body.shoulderMid.x) / pose.body.shoulderWidth

  return wristDistanceRatio <= 0.45
    && wristCenterOffset <= 0.45
    && isWithinChestHeight(wristMid, pose)
    && leftElbowAngle >= 35 && leftElbowAngle <= 135
    && rightElbowAngle >= 35 && rightElbowAngle <= 135
}

export function detectPauseGesture(pose: NormalizedPoseFrame): boolean {
  if (!requiredLandmarksAreVisible(pose)) return false
  const leftShoulder = pose.metricLandmarks[LANDMARK_INDEX.leftShoulder]
  const rightShoulder = pose.metricLandmarks[LANDMARK_INDEX.rightShoulder]
  const leftElbow = pose.metricLandmarks[LANDMARK_INDEX.leftElbow]
  const rightElbow = pose.metricLandmarks[LANDMARK_INDEX.rightElbow]
  const leftWrist = pose.metricLandmarks[LANDMARK_INDEX.leftWrist]
  const rightWrist = pose.metricLandmarks[LANDMARK_INDEX.rightWrist]
  const centerX = pose.body.shoulderMid.x
  const leftSide = Math.sign(leftShoulder.x - centerX)
  const rightSide = Math.sign(rightShoulder.x - centerX)
  if (!leftSide || !rightSide || leftSide === rightSide) return false

  const crossingMargin = pose.body.shoulderWidth * 0.08
  const leftCrossed = (leftWrist.x - centerX) * leftSide < -crossingMargin
  const rightCrossed = (rightWrist.x - centerX) * rightSide < -crossingMargin
  const leftElbowOwnSide = (leftElbow.x - centerX) * leftSide > 0
  const rightElbowOwnSide = (rightElbow.x - centerX) * rightSide > 0
  const wristsNearChest = isWithinChestHeight(leftWrist, pose) && isWithinChestHeight(rightWrist, pose)
  const elbowsNearChest = isWithinChestHeight(leftElbow, pose) && isWithinChestHeight(rightElbow, pose)
  const wristSeparationRatio = distance(leftWrist, rightWrist) / pose.body.shoulderWidth

  return leftCrossed && rightCrossed
    && leftElbowOwnSide && rightElbowOwnSide
    && wristsNearChest && elbowsNearChest
    && wristSeparationRatio <= 0.95
}

/**
 * 没看懂：举起一只手。一侧手腕高过头顶附近（肩线以上半个躯干），肘也在肩以上；另一侧手臂放下（手腕低于胸口中部）。
 * 训练里的六个动作都是双臂对称，这个姿势只在一只手单独举着时成立。
 */
export function detectRaisedHandGesture(pose: NormalizedPoseFrame): boolean {
  if (!requiredLandmarksAreVisible(pose)) return false
  const torso = pose.body.torsoLength
  const width = pose.body.shoulderWidth
  const shoulderY = pose.body.shoulderMid.y
  const arm = (shoulder: PoseLandmark, elbow: PoseLandmark, wrist: PoseLandmark) => ({
    up: wrist.y <= shoulderY - torso * 0.5 && elbow.y <= shoulder.y - torso * 0.05 && Math.abs(wrist.x - shoulder.x) <= width * 1.2,
    down: wrist.y >= shoulder.y + torso * 0.45 && elbow.y >= shoulder.y + torso * 0.15,
  })
  const m = pose.metricLandmarks
  const left = arm(m[LANDMARK_INDEX.leftShoulder], m[LANDMARK_INDEX.leftElbow], m[LANDMARK_INDEX.leftWrist])
  const right = arm(m[LANDMARK_INDEX.rightShoulder], m[LANDMARK_INDEX.rightElbow], m[LANDMARK_INDEX.rightWrist])
  return (left.up && right.down) || (right.up && left.down)
}

/**
 * 累了：双手叉腰。两侧手腕都在自己一侧的腰胯附近，肘向外张开并弯曲（自然垂手时肘是直的、贴着身体）。
 * 是否站定由 GestureRuntimeController 判断。
 */
export function detectHandsOnHipsGesture(pose: NormalizedPoseFrame): boolean {
  if (!requiredLandmarksAreVisible(pose)) return false
  const torso = pose.body.torsoLength
  const width = pose.body.shoulderWidth
  const centerX = pose.body.shoulderMid.x
  const hipY = pose.body.hipMid.y
  const m = pose.metricLandmarks
  const arm = (shoulder: PoseLandmark, elbow: PoseLandmark, wrist: PoseLandmark, hip: PoseLandmark) => {
    const side = Math.sign(shoulder.x - centerX)
    if (!side) return false
    const angle = angleDegrees(shoulder, elbow, wrist)
    return wrist.y >= hipY - torso * 0.4 && wrist.y <= hipY + torso * 0.2
      && Math.abs(wrist.x - hip.x) <= width * 0.45
      && (wrist.x - centerX) * side >= width * 0.2
      && (elbow.x - shoulder.x) * side >= width * 0.15
      && elbow.y >= shoulder.y + torso * 0.2 && elbow.y <= hipY
      && angle >= 50 && angle <= 140
  }
  return arm(m[LANDMARK_INDEX.leftShoulder], m[LANDMARK_INDEX.leftElbow], m[LANDMARK_INDEX.leftWrist], m[LANDMARK_INDEX.leftHip])
    && arm(m[LANDMARK_INDEX.rightShoulder], m[LANDMARK_INDEX.rightElbow], m[LANDMARK_INDEX.rightWrist], m[LANDMARK_INDEX.rightHip])
}
