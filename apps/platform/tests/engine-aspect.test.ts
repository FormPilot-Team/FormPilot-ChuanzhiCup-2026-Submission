import { describe, expect, it } from 'vitest'
import {
  createDemoPoseFrame,
  createExerciseDemoPoseFrame,
  createGestureDemoPoseFrame,
  createSquatDemoPoseFrame,
  createStepJackDemoPoseFrame,
} from '../src/data/demoPose'
import { LateralRaiseFeatureExtractor } from '../src/features/exercises/lateralRaise/FeatureExtractor'
import { OverheadRaiseFeatureExtractor } from '../src/features/exercises/overheadRaise/FeatureExtractor'
import { SquatFeatureExtractor } from '../src/features/exercises/squat/FeatureExtractor'
import { StepJackFeatureExtractor } from '../src/features/exercises/stepJack/FeatureExtractor'
import { detectPauseGesture, detectStartGesture } from '../src/features/gesture/gestureDetection'
import {
  REFERENCE_ASPECT,
  angleDegrees,
  aspectScaleTo16x9,
  deriveBodyPoints,
  toEquivalent16x9Landmark,
  toEquivalent16x9Landmarks,
  torsoLeanDegrees,
} from '../src/features/motion/geometry'
import { extractArmFeatures, extractPoseQuality } from '../src/features/motion/sharedFeatures'
import { OneEuroPoseFilter } from '../src/features/pose/OneEuroFilter'
import { PoseFilter } from '../src/features/pose/PoseFilter'
import { normalizePoseFrame } from '../src/features/pose/PoseNormalizer'
import { LATERAL_RAISE_REQUIRED, UPPER_BODY_WITH_HIPS_BOUNDS, type PoseFrame, type PoseLandmark } from '../src/features/pose/types'
import { templateSignal } from '../src/features/workshop/recognition/templateSignal'

/** 模拟将 16:9 画面按中心裁切成目标宽高比（高度不变，仅左右裁切）后的归一化坐标 */
function cropFrom16x9(frame: PoseFrame, targetAspect: number, centerX = 0.5): PoseFrame {
  const widthRatio = targetAspect / REFERENCE_ASPECT
  const left = centerX - widthRatio / 2
  const landmarks: PoseLandmark[] = frame.landmarks.map((point) => ({
    ...point,
    x: (point.x - left) / widthRatio,
  }))
  return { ...frame, landmarks, aspect: targetAspect }
}

describe('equivalent 16:9 aspect normalization', () => {
  it('leaves 16:9 and omitted-aspect coordinates bit-for-bit unchanged', () => {
    const frame = createDemoPoseFrame(900)
    expect(aspectScaleTo16x9(16 / 9)).toBe(1)
    expect(aspectScaleTo16x9(undefined)).toBe(1)
    expect(aspectScaleTo16x9(0)).toBe(1)
    expect(aspectScaleTo16x9(Number.NaN)).toBe(1)
    expect(toEquivalent16x9Landmark(frame.landmarks[11], 16 / 9)).toBe(frame.landmarks[11])
    expect(toEquivalent16x9Landmarks(frame.landmarks, 16 / 9)).toBe(frame.landmarks)

    // 逐帧对比 16:9 新旧算法：结果必须完全一致（0 误差）
    const oldFilter = new OneEuroPoseFilter()
    const newFilter = new OneEuroPoseFilter()
    for (let t = 0; t <= 3600; t += 40) {
      const raw = createDemoPoseFrame(t)
      const oldSmoothed = oldFilter.push(raw)
      const newSmoothed = newFilter.push({ ...raw, aspect: 16 / 9 })
      expect(newSmoothed.aspect).toBeCloseTo(16 / 9, 12)
      const norm = normalizePoseFrame(newSmoothed, 16 / 9)!
      const arms = extractArmFeatures(norm)
      const quality = extractPoseQuality(norm, LATERAL_RAISE_REQUIRED, 0.025, UPPER_BODY_WITH_HIPS_BOUNDS)
      const lm = oldSmoothed.landmarks
      const oldBody = deriveBodyPoints(lm[11], lm[12], lm[23], lm[24])
      expect(arms.leftShoulderAngle).toBe(angleDegrees(lm[23], lm[11], lm[13]))
      expect(arms.rightShoulderAngle).toBe(angleDegrees(lm[24], lm[12], lm[14]))
      expect(arms.leftElbowAngle).toBe(angleDegrees(lm[11], lm[13], lm[15]))
      expect(arms.rightElbowAngle).toBe(angleDegrees(lm[12], lm[14], lm[16]))
      expect(quality.torsoLean).toBe(torsoLeanDegrees(oldBody.shoulderMid, oldBody.hipMid))
    }
  })

  it('keeps arm, elbow and torso angles invariant across 16:9, 4:3 and 9:16 crops', () => {
    const aspects = [4 / 3, 9 / 16] as const
    for (const aspect of aspects) {
      const refFilter = new OneEuroPoseFilter()
      const cropFilter = new OneEuroPoseFilter()
      const refExtractor = new LateralRaiseFeatureExtractor()
      const cropExtractor = new LateralRaiseFeatureExtractor()
      const refOverhead = new OverheadRaiseFeatureExtractor()
      const cropOverhead = new OverheadRaiseFeatureExtractor()

      let maxDiff = 0
      for (let t = 0; t <= 3600; t += 40) {
        const base = createDemoPoseFrame(t)
        // 带一点躯干倾斜，确保 torsoLean 也非零可测
        const tilted: PoseFrame = {
          ...base,
          aspect: REFERENCE_ASPECT,
          landmarks: base.landmarks.map((p, idx) => (idx === 11 || idx === 12 ? { ...p, x: p.x + 0.02 } : p)),
        }
        const cropped = cropFrom16x9(tilted, aspect)
        const refNorm = normalizePoseFrame(refFilter.push(tilted), REFERENCE_ASPECT)!
        const cropNorm = normalizePoseFrame(cropFilter.push(cropped), aspect)!

        const a = refExtractor.extract(refNorm)
        const b = cropExtractor.extract(cropNorm)
        const oa = refOverhead.extract(refNorm)
        const ob = cropOverhead.extract(cropNorm)

        for (const diff of [
          Math.abs(a.shoulderAngleL - b.shoulderAngleL),
          Math.abs(a.shoulderAngleR - b.shoulderAngleR),
          Math.abs(a.elbowAngleL - b.elbowAngleL),
          Math.abs(a.elbowAngleR - b.elbowAngleR),
          Math.abs(a.torsoLean - b.torsoLean),
          Math.abs(oa.meanShoulderAngle - ob.meanShoulderAngle),
        ]) {
          if (diff > maxDiff) maxDiff = diff
        }
      }
      expect(maxDiff).toBeLessThan(0.01)
    }
  })

  it('keeps step-jack ratios, squat ratios, gestures and workshop template signals consistent across aspects', () => {
    for (const aspect of [4 / 3, 9 / 16]) {
      // Step jack
      const sjRef = new StepJackFeatureExtractor().extract(normalizePoseFrame({ ...createStepJackDemoPoseFrame(950), aspect: REFERENCE_ASPECT })!)
      const sjCrop = new StepJackFeatureExtractor().extract(normalizePoseFrame(cropFrom16x9(createStepJackDemoPoseFrame(950), aspect))!)
      expect(Math.abs(sjRef.meanShoulderAngle - sjCrop.meanShoulderAngle)).toBeLessThan(0.01)
      expect(sjCrop.openRatio).toBeCloseTo(sjRef.openRatio, 5)
      expect(sjCrop.leftStepOffset).toBeCloseTo(sjRef.leftStepOffset, 5)
      expect(sjCrop.rightStepOffset).toBeCloseTo(sjRef.rightStepOffset, 5)

      // Squat
      const sqRef = new SquatFeatureExtractor().extract(normalizePoseFrame({ ...createSquatDemoPoseFrame(2500), aspect: REFERENCE_ASPECT })!)
      const sqCrop = new SquatFeatureExtractor().extract(normalizePoseFrame(cropFrom16x9(createSquatDemoPoseFrame(2500), aspect))!)
      expect(sqCrop.kneeSpreadRatio).toBeCloseTo(sqRef.kneeSpreadRatio, 5)
      expect(Math.abs(sqCrop.torsoLean - sqRef.torsoLean)).toBeLessThan(0.01)

      // Gestures
      const startCrop = normalizePoseFrame(cropFrom16x9(createGestureDemoPoseFrame(0, 'start'), aspect))!
      const pauseCrop = normalizePoseFrame(cropFrom16x9(createGestureDemoPoseFrame(0, 'pause'), aspect))!
      expect(detectStartGesture(startCrop)).toBe(true)
      expect(detectPauseGesture(pauseCrop)).toBe(true)

      // Workshop template signal
      const armBase = createExerciseDemoPoseFrame('lateral_raise', 1200)
      const sigRef = templateSignal(normalizePoseFrame({ ...armBase, aspect: REFERENCE_ASPECT })!, 'upper-body', 'arm-raise')
      const sigCrop = templateSignal(normalizePoseFrame(cropFrom16x9(armBase, aspect))!, 'upper-body', 'arm-raise')
      expect(sigCrop.raw).toBeCloseTo(sigRef.raw, 5)
      expect(sigCrop.metrics.armHeight).toBeCloseTo(sigRef.metrics.armHeight, 5)
    }
  })

  it('keeps bodyInFrame checks in raw viewport 0..1 coordinates on portrait screens', () => {
    const raw = createDemoPoseFrame(900)
    const portrait = cropFrom16x9(raw, 9 / 16)
    // 将右手腕故意移出竖屏右边缘（x = 1.03），其等效 16:9 坐标约为 0.326，必须仍判定为出框
    const landmarks = portrait.landmarks.map((point, index) => (index === 16 ? { ...point, x: 1.03 } : point))
    const norm = normalizePoseFrame({ ...portrait, landmarks }, 9 / 16)!
    const quality = extractPoseQuality(norm, LATERAL_RAISE_REQUIRED, 0.025, UPPER_BODY_WITH_HIPS_BOUNDS)
    expect(quality.bodyInFrame).toBe(false)
    // 原始 landmarks 保持屏幕坐标不变，metricLandmarks 按等效 16:9 缩放
    expect(norm.landmarks[16].x).toBeCloseTo(1.03, 6)
    expect(norm.metricLandmarks[16].x).toBeCloseTo(1.03 * (9 / 16) / (16 / 9), 6)
  })

  it('preserves aspect through both PoseFilter (v1) and OneEuroPoseFilter (v2)', () => {
    const input = { ...createDemoPoseFrame(0), aspect: 4 / 3 }
    expect(new PoseFilter().push(input).aspect).toBeCloseTo(4 / 3, 12)
    expect(new OneEuroPoseFilter().push(input).aspect).toBeCloseTo(4 / 3, 12)
  })
})
