// Control semantics are adapted from Tencent Palm Racer's GestureRecognizer.
// Original project: https://github.com/TencentYoutuResearch/Palm-Applications/tree/main/palm-racer
// Licensed under Apache-2.0; see assets/models/licenses/Tencent-Palm-Racer-Apache-2.0.txt.

import { PalmTrajectoryPredictor } from './palm-trajectory-predictor.js';

const PALM_INDICES = Object.freeze([0, 5, 9, 13, 17]);
const FINGER_TIPS = Object.freeze([8, 12, 16, 20]);
const FINGER_PIPS = Object.freeze([6, 10, 14, 18]);
const FINGER_MCPS = Object.freeze([5, 9, 13, 17]);

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const median = (values) => {
  if (!values.length) return 0.5;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const finitePoint = (point) => point
  && Number.isFinite(point.x)
  && Number.isFinite(point.y)
  && Number.isFinite(point.z ?? 0);
const distance = (a, b) => Math.hypot(
  a.x - b.x,
  a.y - b.y,
  (a.z ?? 0) - (b.z ?? 0),
);

export const EMPTY_PALM_RACER_GESTURE = Object.freeze({
  tracking: false,
  steer: 0,
  throttle: 0,
  brake: 0,
  gesture: 'none',
  openPalm: false,
  fist: false,
  confidence: 0,
  palmQuality: 0,
  palmFacing: 0,
  palmSpread: 0,
  palmFullyVisible: false,
  rawPalmX: 0.5,
  smoothedPalmX: 0.5,
  palmX: 0.5,
  filteredPalmX: 0.5,
  predictedPalmX: 0.5,
  filteredDisplacement: 0,
  predictedDisplacement: 0,
  laneIntent: 0,
  palmVelocityX: 0,
  palmAccelerationX: 0,
  predictionConfidence: 0,
  predictionHorizonMs: 90,
  steeringCenterX: 0.5,
  steeringDirection: 'neutral',
  steeringPhase: 'calibrating',
  steeringCalibrated: false,
  steeringEnterThreshold: 0,
  steeringExitThreshold: 0,
  returnProgress: 0,
  handedness: null,
  handednessConfidence: 0,
  modelConfidence: 0,
  modelName: 'MediaPipe Hand Landmarker Full',
  warning: '请将一只手掌完整放入画面',
  warningCode: 'hand-not-visible',
});

/**
 * Converts MediaPipe Hand Landmarker's 21 points into continuous racing input.
 * Steering follows the palm's continuous horizontal displacement from a
 * calibrated neutral position. Lane changes are emitted as discrete movement
 * pulses so the player can move left-left or right-right without returning to
 * the centre between commands.
 */
export class PalmRacerGestureRecognizer {
  constructor({
    mirrorX = true,
    steeringSensitivity = 1.6,
    steeringCalibrationFrames = 7,
    steeringCalibrationMs = null,
    steeringEnterRatio = 0.10,
    steeringExitRatio = 0.045,
    returnConfirmMs = 66,
    oppositeConfirmMs = 66,
    predictionHorizonMs = 90,
    predictionMinimumConfidence = 0.55,
    reacquireGraceMs = 260,
    fistConfirmFrames = 5,
    openConfirmFrames = 3,
  } = {}) {
    this.options = {
      mirrorX,
      steeringSensitivity: Math.max(0.1, steeringSensitivity),
      steeringCalibrationMs: Number.isFinite(steeringCalibrationMs)
        ? clamp(steeringCalibrationMs, 99, 900)
        : (Math.max(4, Math.trunc(steeringCalibrationFrames)) - 1) * 33,
      steeringEnterRatio: clamp(steeringEnterRatio, 0.04, 0.3),
      steeringExitRatio: clamp(steeringExitRatio, 0.015, 0.18),
      returnConfirmMs: clamp(returnConfirmMs, 33, 300),
      oppositeConfirmMs: clamp(oppositeConfirmMs, 33, 180),
      predictionMinimumConfidence: clamp(predictionMinimumConfidence, 0.35, 0.9),
      reacquireGraceMs: clamp(reacquireGraceMs, 100, 800),
      fistConfirmFrames: Math.max(1, Math.trunc(fistConfirmFrames)),
      openConfirmFrames: Math.max(1, Math.trunc(openConfirmFrames)),
    };
    this.trajectoryPredictor = new PalmTrajectoryPredictor({ horizonMs: predictionHorizonMs });
    this.reset();
  }

  reset() {
    this.smoothedPalmY = null;
    this.smoothedPalmSize = null;
    this.steeringCenterX = null;
    this.steeringCalibrationSamples = [];
    this.calibrationStableSince = null;
    this.previousCalibrationPalmX = null;
    this.calibrationOriginX = null;
    this.steeringCalibrated = false;
    this.steeringDirection = 0;
    this.steeringPhase = 'calibrating';
    this.laneAnchorPalmX = null;
    this.returnStableSince = null;
    this.oppositeCandidate = 0;
    this.oppositeStableSince = null;
    this.fistFrames = 0;
    this.openFrames = 0;
    this.lastValidTimestampMs = null;
    this.syntheticTimestampMs = -33;
    this.trackedHandedness = null;
    this.trajectoryPredictor.reset();
    this.state = { ...EMPTY_PALM_RACER_GESTURE };
    return this.snapshot();
  }

  update(landmarks, metadata = {}) {
    const timestampMs = this._timestamp(metadata.timestampMs);
    if (!this._validLandmarks(landmarks)) return this._handleMissing(timestampMs);

    if (Number.isFinite(this.lastValidTimestampMs)
      && timestampMs - this.lastValidTimestampMs > this.options.reacquireGraceMs) {
      this.trajectoryPredictor.reset();
    }

    const handedness = typeof metadata.handedness === 'string' ? metadata.handedness : null;
    const handednessConfidence = clamp(Number(metadata.handednessConfidence) || 0);
    if (this.trackedHandedness && handedness && this.trackedHandedness !== handedness
      && handednessConfidence >= 0.75) {
      this._resetSteeringCalibration();
      this.trajectoryPredictor.reset();
    }
    if (handedness && handednessConfidence >= 0.55) this.trackedHandedness = handedness;

    const quality = this._evaluatePalmQuality(landmarks);
    const averageX = PALM_INDICES.reduce((sum, index) => sum + landmarks[index].x, 0)
      / PALM_INDICES.length;
    const rawPalmX = this.options.mirrorX ? 1 - averageX : averageX;
    const rawPalmY = landmarks[9].y;
    const rawPalmSize = distance(landmarks[0], landmarks[12]);
    const handScale = clamp(rawPalmSize, 0.08, 0.7);

    if (this.smoothedPalmY == null) {
      this.smoothedPalmY = rawPalmY;
      this.smoothedPalmSize = rawPalmSize;
    } else {
      this.smoothedPalmY += (rawPalmY - this.smoothedPalmY) * 0.38;
      this.smoothedPalmSize += (rawPalmSize - this.smoothedPalmSize) * 0.22;
    }
    const trajectory = this.trajectoryPredictor.update(rawPalmX, timestampMs, handScale);

    const rawFist = this._detectFist(landmarks);
    const rawOpenPalm = this._detectOpenPalm(landmarks, quality.palmSpread);
    this.fistFrames = rawFist
      ? Math.min(this.options.fistConfirmFrames + 5, this.fistFrames + 1)
      : Math.max(0, this.fistFrames - 2);
    this.openFrames = rawOpenPalm && !rawFist
      ? Math.min(this.options.openConfirmFrames + 5, this.openFrames + 1)
      : Math.max(0, this.openFrames - 2);
    const fist = this.fistFrames >= this.options.fistConfirmFrames;
    const openPalm = !rawFist && !fist && this.openFrames >= this.options.openConfirmFrames;

    this._updateCalibration({
      rawPalmX,
      handScale,
      timestampMs,
      handUsable: quality.palmFullyVisible,
    });

    const steeringCenterX = this.steeringCenterX ?? rawPalmX;
    const filteredDisplacement = this.steeringCalibrated
      ? trajectory.filteredPalmX - steeringCenterX : 0;
    const predictedDisplacement = this.steeringCalibrated
      ? trajectory.predictedPalmX - steeringCenterX : 0;
    const rawDisplacement = this.steeringCalibrated ? rawPalmX - steeringCenterX : 0;
    const steeringEnterThreshold = Math.max(
      0.022,
      Math.min(0.065, handScale * this.options.steeringEnterRatio),
    );
    const steeringExitThreshold = Math.max(
      0.009,
      Math.min(steeringEnterThreshold * 0.55, handScale * this.options.steeringExitRatio),
    );

    this._updateSteeringState({
      openPalm,
      rawDisplacement,
      filteredDisplacement,
      predictedDisplacement,
      velocity: trajectory.palmVelocityX,
      predictionConfidence: trajectory.predictionConfidence,
      enterThreshold: steeringEnterThreshold,
      exitThreshold: steeringExitThreshold,
      handScale,
      timestampMs,
    });

    const laneIntent = this._updateLaneIntent({
      openPalm,
      rawPalmX,
      filteredPalmX: trajectory.filteredPalmX,
      handScale,
      enterThreshold: steeringEnterThreshold,
    });

    if (this.steeringCalibrated && this.steeringDirection === 0
      && Math.abs(rawDisplacement) <= steeringExitThreshold
      && Math.abs(trajectory.palmVelocityX) <= handScale * 0.08) {
      // Compensate very slow posture drift without ever chasing an active turn.
      this.steeringCenterX += (trajectory.filteredPalmX - this.steeringCenterX) * 0.015;
    }

    const direction = this.steeringDirection;
    const predictionUsable = trajectory.predictionConfidence >= this.options.predictionMinimumConfidence
      && Math.sign(trajectory.palmVelocityX) === direction;
    const filteredOpposesRaw = direction !== 0
      && Math.sign(rawDisplacement) === direction
      && Math.sign(filteredDisplacement) !== direction;
    const measuredDisplacement = filteredOpposesRaw
      ? rawDisplacement * 0.72 + filteredDisplacement * 0.28
      : rawDisplacement * 0.32 + filteredDisplacement * 0.68;
    const maximumPredictionLead = steeringEnterThreshold * 1.2;
    const predictionLead = predictionUsable ? clamp(
      predictedDisplacement - filteredDisplacement,
      -maximumPredictionLead,
      maximumPredictionLead,
    ) * 0.6 * trajectory.predictionConfidence : 0;
    const assistedDisplacement = measuredDisplacement + predictionLead;
    const directionalDistance = direction === 0 ? 0 : Math.max(0, direction * assistedDisplacement);
    const fullScaleDistance = Math.max(steeringEnterThreshold * 3.2, handScale * 0.22);
    const linearStrength = clamp(
      (directionalDistance - steeringExitThreshold)
        / Math.max(0.001, fullScaleDistance - steeringExitThreshold)
        * this.options.steeringSensitivity,
    );
    const directionalStrength = linearStrength * linearStrength * (3 - 2 * linearStrength);
    const returningPastCenter = this.steeringPhase === 'returning'
      && direction * rawDisplacement <= 0;
    const steer = direction === 0 || returningPastCenter ? 0 : direction * directionalStrength;
    const returnProgress = direction === 0 ? 1 : clamp(
      1 - Math.max(0, direction * rawDisplacement) / Math.max(steeringEnterThreshold, 0.001),
    );
    const modelConfidence = clamp(Number(metadata.modelConfidence) || 0);
    const geometricConfidence = quality.palmFullyVisible
      ? Math.max(0.65, quality.palmQuality)
      : Math.max(0.3, quality.palmQuality);
    const confidence = modelConfidence > 0
      ? clamp(geometricConfidence * 0.7 + modelConfidence * 0.3)
      : geometricConfidence;
    const gesture = fist ? 'fist' : openPalm ? 'open' : 'transition';

    this.lastValidTimestampMs = timestampMs;
    this.state = {
      tracking: true,
      steer: clamp(steer, -1, 1),
      throttle: openPalm ? 1 : 0,
      brake: fist ? 1 : 0,
      gesture,
      openPalm,
      fist,
      confidence,
      palmQuality: quality.palmQuality,
      palmFacing: quality.palmFacing,
      palmSpread: quality.palmSpread,
      palmFullyVisible: quality.palmFullyVisible,
      rawPalmX,
      smoothedPalmX: trajectory.filteredPalmX,
      // rawPalmX was already mirrored to match the on-screen preview, so its
      // low/centre/high values directly mean visual left/centre/right.
      palmX: trajectory.filteredPalmX,
      filteredPalmX: trajectory.filteredPalmX,
      predictedPalmX: trajectory.predictedPalmX,
      filteredDisplacement,
      predictedDisplacement,
      laneIntent,
      palmVelocityX: trajectory.palmVelocityX,
      palmAccelerationX: trajectory.palmAccelerationX,
      predictionConfidence: trajectory.predictionConfidence,
      predictionHorizonMs: trajectory.predictionHorizonMs,
      steeringCenterX,
      steeringDirection: direction < 0 ? 'left' : direction > 0 ? 'right' : 'neutral',
      steeringPhase: this.steeringPhase,
      steeringCalibrated: this.steeringCalibrated,
      steeringEnterThreshold,
      steeringExitThreshold,
      returnProgress,
      palmY: this.smoothedPalmY,
      palmSize: this.smoothedPalmSize,
      handedness: this.trackedHandedness,
      handednessConfidence,
      modelConfidence,
      modelName: metadata.modelName || 'MediaPipe Hand Landmarker Full',
      warning: fist || openPalm
        ? (this.steeringCalibrated ? null : '正在自动对准方向中心，请保持手掌可见')
        : '请张开手掌加速，或握拳刹车',
      warningCode: fist || openPalm
        ? (this.steeringCalibrated ? null : 'steering-calibrating')
        : 'gesture-transition',
    };
    return this.snapshot();
  }

  snapshot() {
    return { ...this.state };
  }

  _timestamp(value) {
    if (Number.isFinite(value)) {
      this.syntheticTimestampMs = value;
      return value;
    }
    this.syntheticTimestampMs += 33;
    return this.syntheticTimestampMs;
  }

  _handleMissing(timestampMs) {
    this.fistFrames = Math.max(0, this.fistFrames - 2);
    this.openFrames = 0;
    this.steeringDirection = 0;
    this.steeringPhase = this.steeringCalibrated ? 'neutral' : 'calibrating';
    this.returnStableSince = null;
    this.oppositeCandidate = 0;
    this.oppositeStableSince = null;
    this.trajectoryPredictor.markMissing();
    if (Number.isFinite(this.lastValidTimestampMs)
      && timestampMs - this.lastValidTimestampMs > this.options.reacquireGraceMs) {
      this.trajectoryPredictor.reset();
    }
    const trajectory = this.trajectoryPredictor.snapshot(this.smoothedPalmSize || 0.3);
    this.state = {
      ...EMPTY_PALM_RACER_GESTURE,
      smoothedPalmX: trajectory.filteredPalmX,
      palmX: trajectory.filteredPalmX,
      filteredPalmX: trajectory.filteredPalmX,
      predictedPalmX: trajectory.predictedPalmX,
      laneIntent: 0,
      steeringCenterX: this.steeringCenterX ?? 0.5,
      steeringCalibrated: this.steeringCalibrated,
      steeringPhase: this.steeringPhase,
      handedness: this.trackedHandedness,
    };
    return this.snapshot();
  }

  _resetSteeringCalibration() {
    this.steeringCenterX = null;
    this.steeringCalibrationSamples = [];
    this.calibrationStableSince = null;
    this.previousCalibrationPalmX = null;
    this.calibrationOriginX = null;
    this.steeringCalibrated = false;
    this.steeringDirection = 0;
    this.steeringPhase = 'calibrating';
    this.laneAnchorPalmX = null;
    this.returnStableSince = null;
    this.oppositeCandidate = 0;
    this.oppositeStableSince = null;
  }

  _updateCalibration({ rawPalmX, handScale, timestampMs, handUsable }) {
    if (this.steeringCalibrated) return;
    // Camera landmark noise commonly moves the whole palm by 1-2% per frame.
    // Accept that alternating micro-jitter, but reject a deliberate continuous
    // sweep so the initial neutral centre is not learned from an active turn.
    const maximumStep = Math.max(0.016, handScale * 0.045);
    const stable = handUsable && (this.previousCalibrationPalmX == null
      || Math.abs(rawPalmX - this.previousCalibrationPalmX) <= maximumStep);
    this.previousCalibrationPalmX = rawPalmX;
    if (!stable) {
      this.steeringCalibrationSamples = handUsable ? [rawPalmX] : [];
      this.calibrationStableSince = handUsable ? timestampMs : null;
      this.calibrationOriginX = handUsable ? rawPalmX : null;
      this.steeringCenterX = handUsable ? rawPalmX : this.steeringCenterX;
      return;
    }
    if (!Number.isFinite(this.calibrationOriginX)) this.calibrationOriginX = rawPalmX;
    if (Math.abs(rawPalmX - this.calibrationOriginX) > Math.max(0.055, handScale * 0.13)) {
      this.steeringCalibrationSamples = handUsable ? [rawPalmX] : [];
      this.calibrationStableSince = handUsable ? timestampMs : null;
      this.calibrationOriginX = handUsable ? rawPalmX : null;
      this.steeringCenterX = handUsable ? rawPalmX : this.steeringCenterX;
      return;
    }
    if (!Number.isFinite(this.calibrationStableSince)) this.calibrationStableSince = timestampMs;
    this.steeringCalibrationSamples.push(rawPalmX);
    if (this.steeringCalibrationSamples.length > 30) this.steeringCalibrationSamples.shift();
    this.steeringCenterX = median(this.steeringCalibrationSamples);
    if (this.steeringCalibrationSamples.length >= 4
      && timestampMs - this.calibrationStableSince >= this.options.steeringCalibrationMs - 0.5) {
      this.steeringCalibrated = true;
      this.steeringPhase = 'neutral';
      this.laneAnchorPalmX = this.steeringCenterX;
    }
  }

  _updateLaneIntent({ openPalm, rawPalmX, filteredPalmX, handScale, enterThreshold }) {
    if (!this.steeringCalibrated || !openPalm) return 0;
    if (!Number.isFinite(this.laneAnchorPalmX)) {
      this.laneAnchorPalmX = Number.isFinite(this.steeringCenterX)
        ? this.steeringCenterX : filteredPalmX;
    }

    // Use both raw and filtered positions: raw keeps a deliberate quick move
    // responsive, while the filtered component rejects a single noisy frame.
    const movementX = rawPalmX * 0.58 + filteredPalmX * 0.42;
    const displacement = movementX - this.laneAnchorPalmX;
    const laneThreshold = Math.max(0.045, enterThreshold * 1.12, handScale * 0.12);
    if (Math.abs(displacement) < laneThreshold) return 0;

    const direction = Math.sign(displacement);
    // Re-anchor at the observed position. Holding the hand still therefore
    // emits no more events, while another same-direction move emits the next
    // lane change without requiring a neutral return.
    this.laneAnchorPalmX = movementX;
    return direction;
  }

  _updateSteeringState({
    openPalm,
    rawDisplacement,
    filteredDisplacement,
    predictedDisplacement,
    velocity,
    predictionConfidence,
    enterThreshold,
    exitThreshold,
    handScale,
    timestampMs,
  }) {
    if (!this.steeringCalibrated || !openPalm) {
      this.steeringDirection = 0;
      this.steeringPhase = this.steeringCalibrated ? 'neutral' : 'calibrating';
      this.returnStableSince = null;
      this.oppositeCandidate = 0;
      this.oppositeStableSince = null;
      return;
    }
    const minimumMotion = Math.max(0.025, handScale * 0.09);
    const predictionUsable = predictionConfidence >= this.options.predictionMinimumConfidence;
    if (this.steeringDirection === 0) {
      const filteredDirection = Math.abs(filteredDisplacement) >= enterThreshold
        ? Math.sign(filteredDisplacement) : 0;
      const predictedDirection = predictionUsable
        && Math.abs(predictedDisplacement) >= enterThreshold
        && Math.abs(velocity) >= minimumMotion
        && Math.sign(predictedDisplacement) === Math.sign(velocity)
        ? Math.sign(predictedDisplacement) : 0;
      this.steeringDirection = filteredDirection || predictedDirection;
      this.steeringPhase = this.steeringDirection > 0
        ? 'turning-right' : this.steeringDirection < 0 ? 'turning-left' : 'neutral';
      this.returnStableSince = null;
      this.oppositeCandidate = 0;
      this.oppositeStableSince = null;
      return;
    }

    const direction = this.steeringDirection;
    const signedRaw = direction * rawDisplacement;
    const signedFiltered = direction * filteredDisplacement;
    const movingTowardCenter = direction * velocity < -minimumMotion;
    const crossedCenter = signedRaw <= 0;
    const nearCenter = Math.abs(rawDisplacement) <= exitThreshold * 1.25;

    // A real move across the neutral point must be able to start the opposite
    // turn. Confirm the raw palm side briefly so a single noisy frame cannot
    // flip direction while the temporal filter is still catching up.
    const rawDirection = Math.abs(rawDisplacement) >= enterThreshold
      ? Math.sign(rawDisplacement) : 0;
    if (rawDirection !== 0 && rawDirection !== direction) {
      if (this.oppositeCandidate !== rawDirection) {
        this.oppositeCandidate = rawDirection;
        this.oppositeStableSince = timestampMs;
      }
      this.steeringPhase = 'returning';
      this.returnStableSince = null;
      if (timestampMs - this.oppositeStableSince >= this.options.oppositeConfirmMs) {
        this.steeringDirection = rawDirection;
        this.steeringPhase = rawDirection > 0 ? 'turning-right' : 'turning-left';
        this.oppositeCandidate = 0;
        this.oppositeStableSince = null;
      }
      return;
    }
    this.oppositeCandidate = 0;
    this.oppositeStableSince = null;

    if (this.steeringPhase !== 'returning'
      && (movingTowardCenter || nearCenter || crossedCenter)) {
      this.steeringPhase = 'returning';
      this.returnStableSince = null;
    }

    if (this.steeringPhase === 'returning') {
      const centred = Math.abs(rawDisplacement) <= exitThreshold * 1.15
        && Math.abs(filteredDisplacement) <= enterThreshold * 0.72;
      if (centred) {
        if (!Number.isFinite(this.returnStableSince)) this.returnStableSince = timestampMs;
        if (timestampMs - this.returnStableSince >= this.options.returnConfirmMs) {
          this.steeringDirection = 0;
          this.steeringPhase = 'neutral';
          this.returnStableSince = null;
          this.oppositeCandidate = 0;
          this.oppositeStableSince = null;
        }
      } else {
        this.returnStableSince = null;
        if (signedRaw >= enterThreshold && signedFiltered > exitThreshold
          && direction * velocity >= -minimumMotion) {
          this.steeringPhase = direction > 0 ? 'turning-right' : 'turning-left';
        }
      }
    }
  }

  _validLandmarks(landmarks) {
    return Array.isArray(landmarks)
      && landmarks.length >= 21
      && landmarks.slice(0, 21).every(finitePoint);
  }

  _detectFist(landmarks) {
    const wrist = landmarks[0];
    let bentCount = 0;
    for (let index = 0; index < FINGER_TIPS.length; index += 1) {
      const tip = landmarks[FINGER_TIPS[index]];
      const pip = landmarks[FINGER_PIPS[index]];
      if (tip.y > pip.y || distance(tip, wrist) < distance(pip, wrist) * 1.08) bentCount += 1;
    }
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const thumbBent = Math.abs(thumbTip.x - wrist.x) < Math.abs(thumbIp.x - wrist.x)
      || distance(thumbTip, wrist) < distance(thumbIp, wrist) * 1.08;
    if (thumbBent) bentCount += 1;
    return bentCount >= 4;
  }

  _detectOpenPalm(landmarks, palmSpread) {
    const wrist = landmarks[0];
    let extendedCount = 0;
    for (let index = 0; index < FINGER_TIPS.length; index += 1) {
      const tip = landmarks[FINGER_TIPS[index]];
      const pip = landmarks[FINGER_PIPS[index]];
      if (distance(tip, wrist) > distance(pip, wrist) * 1.18) extendedCount += 1;
    }
    const thumbExtended = distance(landmarks[4], wrist) > distance(landmarks[3], wrist) * 1.14;
    if (thumbExtended) extendedCount += 1;
    return extendedCount >= 4 && palmSpread >= 0.28;
  }

  _evaluatePalmQuality(landmarks) {
    // MediaPipe can still track the palm when a fingertip is outside the
    // camera frame. Control should use the whole normalized frame, so only
    // the wrist and palm MCP landmarks are required to remain visible.
    const palmCoreVisible = PALM_INDICES.every((index) => {
      const point = landmarks[index];
      return point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
    });
    const palmFullyVisible = palmCoreVisible;
    const wrist = landmarks[0];
    const indexMcp = landmarks[5];
    const pinkyMcp = landmarks[17];
    const v1 = {
      x: indexMcp.x - wrist.x,
      y: indexMcp.y - wrist.y,
      z: (indexMcp.z ?? 0) - (wrist.z ?? 0),
    };
    const v2 = {
      x: pinkyMcp.x - wrist.x,
      y: pinkyMcp.y - wrist.y,
      z: (pinkyMcp.z ?? 0) - (wrist.z ?? 0),
    };
    const normal = {
      x: v1.y * v2.z - v1.z * v2.y,
      y: v1.z * v2.x - v1.x * v2.z,
      z: v1.x * v2.y - v1.y * v2.x,
    };
    const normalLength = Math.hypot(normal.x, normal.y, normal.z);
    const palmFacing = normalLength > 0.0001 ? Math.abs(normal.z / normalLength) : 0;

    const palmCenter = landmarks[9];
    let spreadScore = 0;
    for (let index = 0; index < FINGER_TIPS.length; index += 1) {
      const tipDistance = distance(landmarks[FINGER_TIPS[index]], palmCenter);
      const baseDistance = distance(landmarks[FINGER_MCPS[index]], palmCenter);
      if (baseDistance > 0.001) spreadScore += clamp((tipDistance / baseDistance - 1) / 1.5);
    }
    const thumbBaseDistance = distance(landmarks[2], wrist);
    if (thumbBaseDistance > 0.001) {
      spreadScore += clamp((distance(landmarks[4], wrist) / thumbBaseDistance - 1));
    }
    const palmSpread = spreadScore / 5;
    const visibleWeight = palmCoreVisible ? 1 : 0;
    const baseQuality = palmFacing * 0.4 + palmSpread * 0.3 + visibleWeight * 0.3;
    const palmQuality = palmCoreVisible ? baseQuality : baseQuality * 0.4;
    return { palmFacing, palmSpread, palmQuality, palmFullyVisible };
  }
}
