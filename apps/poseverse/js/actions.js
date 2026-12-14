// 动作判定：基于画布坐标系（y 向下）的关键点
import {
  ACTION_ARBITRATION,
  CITY_STEERING,
  HANDS_RAISED_BOOST,
  LM,
  POSE_COVERAGE,
  POSE_FRAMING,
  RACING_CONTROL,
  RENDER,
  STEP_DETECTION,
} from './config.js';
import {
  createDefaultCalibrationProfile,
  getPersonalizedHandRaiseMargin,
  getPersonalizedStepThresholds,
  mapPersonalizedSteer,
  PersonalizedCalibrationSession,
} from './pose-calibration.js';

const H = RENDER.H;

function landmarkConfidence(landmarks, indices) {
  if (!landmarks || !indices.length) return 0;
  return indices.reduce(
    (sum, index) => sum + Math.max(0, Math.min(1, landmarks[index]?.visibility ?? 0)),
    0,
  ) / indices.length;
}

function landmarkStats(landmarks, indices, minVisibility) {
  if (!landmarks || !indices.length) return { validRatio: 0, averageVisibility: 0 };
  const visibility = indices.map((index) => Math.max(
    0, Math.min(1, landmarks[index]?.visibility ?? 0),
  ));
  return {
    validRatio: visibility.filter((value) => value >= minVisibility).length / indices.length,
    averageVisibility: visibility.reduce((sum, value) => sum + value, 0) / indices.length,
  };
}

const COVERAGE_LANDMARKS = Object.freeze({
  leftShoulder: LM.LEFT_SHOULDER,
  rightShoulder: LM.RIGHT_SHOULDER,
  leftElbow: LM.LEFT_ELBOW,
  rightElbow: LM.RIGHT_ELBOW,
  leftWrist: LM.LEFT_WRIST,
  rightWrist: LM.RIGHT_WRIST,
  leftHip: LM.LEFT_HIP,
  rightHip: LM.RIGHT_HIP,
  leftKnee: LM.LEFT_KNEE,
  rightKnee: LM.RIGHT_KNEE,
});

const UPPER_BODY_KEYS = Object.freeze([
  'leftShoulder', 'rightShoulder',
  'leftElbow', 'rightElbow',
  'leftWrist', 'rightWrist',
]);

const LOWER_BODY_KEYS = Object.freeze([
  'leftHip', 'rightHip',
  'leftKnee', 'rightKnee',
]);

const FRAMING_LANDMARK_KEYS = Object.freeze([
  'nose',
  ...UPPER_BODY_KEYS,
  ...LOWER_BODY_KEYS,
  'leftAnkle', 'rightAnkle',
]);

const FRAMING_LANDMARKS = Object.freeze({
  nose: LM.NOSE,
  ...COVERAGE_LANDMARKS,
  leftAnkle: LM.LEFT_ANKLE,
  rightAnkle: LM.RIGHT_ANKLE,
});

export function assessPoseCoverage(landmarks, minVisibility = POSE_COVERAGE.minVisibility) {
  const missingLandmarks = Object.entries(COVERAGE_LANDMARKS)
    .filter(([, index]) => (landmarks?.[index]?.visibility ?? 0) < minVisibility)
    .map(([name]) => name);
  const missing = new Set(missingLandmarks);
  const upperBodyReady = UPPER_BODY_KEYS.every((name) => !missing.has(name));
  const lowerBodyReady = LOWER_BODY_KEYS.every((name) => !missing.has(name));
  return {
    upperBodyReady,
    lowerBodyReady,
    fullBodyReady: upperBodyReady && lowerBodyReady,
    missingLandmarks,
  };
}

const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const isVisible = (point, threshold) => !!point
  && Number.isFinite(point.x) && Number.isFinite(point.y)
  && (point.visibility ?? 0) >= threshold;

function boundsFromLandmarks(landmarks, threshold) {
  const points = FRAMING_LANDMARK_KEYS
    .map((key) => landmarks?.[FRAMING_LANDMARKS[key]])
    .filter((point) => isVisible(point, threshold));
  if (!points.length) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
  };
}

export function framingMessageForStatus(status) {
  switch (status) {
    case 'no-body': return '未检测到人体，请站到摄像头前';
    case 'face-camera': return '请正对摄像头';
    case 'critical-missing': return '请向后移动，确保髋部和膝盖进入画面';
    case 'too-close': return '请向后移动，确保身体完整进入画面';
    case 'too-far': return '请稍微靠近摄像头';
    case 'off-center-left': return '请向右移动并站在画面中央';
    case 'off-center-right': return '请向左移动并站在画面中央';
    case 'lower-body-unavailable': return '未检测到双膝，踏步功能暂不可用';
    case 'lower-body-incomplete': return '请让髋部和双膝完整进入画面，踏步功能暂不可用';
    case 'upper-body-unavailable': return '未检测到双手腕，技能动作暂不可用';
    case 'upper-body-incomplete': return '请让肩部、肘部和双手腕完整进入画面，技能动作暂不可用';
    case 'ready': return '站位合适，可以开始';
    default: return '请调整站位';
  }
}

export function assessPoseFraming(landmarks, options = {}) {
  const config = options.config || POSE_FRAMING;
  const previous = options.previous || {};
  const threshold = config.minVisibility;
  const coverage = assessPoseCoverage(landmarks, threshold);
  const visible = (key) => isVisible(landmarks?.[FRAMING_LANDMARKS[key]], threshold);
  const visibleCount = FRAMING_LANDMARK_KEYS.reduce((count, key) => count + Number(visible(key)), 0);
  const bodyDetected = !!landmarks && visibleCount >= 3;
  const bounds = bodyDetected ? boundsFromLandmarks(landmarks, threshold) : null;

  const shouldersReady = visible('leftShoulder') && visible('rightShoulder');
  const hipsReady = visible('leftHip') && visible('rightHip');
  const shoulderMid = shouldersReady
    ? midpoint(landmarks[LM.LEFT_SHOULDER], landmarks[LM.RIGHT_SHOULDER]) : null;
  const hipMid = hipsReady ? midpoint(landmarks[LM.LEFT_HIP], landmarks[LM.RIGHT_HIP]) : null;
  const torsoHeight = shoulderMid && hipMid
    ? Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y) : null;
  const shoulderWidth = shouldersReady
    ? Math.hypot(
      landmarks[LM.LEFT_SHOULDER].x - landmarks[LM.RIGHT_SHOULDER].x,
      landmarks[LM.LEFT_SHOULDER].y - landmarks[LM.RIGHT_SHOULDER].y,
    ) : null;
  const center = shoulderMid && hipMid
    ? midpoint(shoulderMid, hipMid)
    : (bounds ? { x: bounds.centerX, y: bounds.centerY } : null);
  const centerLimit = previous.bodyCentered
    ? config.centerExitOffsetX : config.centerEnterOffsetX;
  const bodyCentered = !!center && Math.abs(center.x - 0.5) <= centerLimit;

  const closeTorso = previous.bodyTooClose
    ? config.tooCloseExitTorsoHeight : config.tooCloseEnterTorsoHeight;
  const closeShoulders = previous.bodyTooClose
    ? config.tooCloseExitShoulderWidth : config.tooCloseEnterShoulderWidth;
  const closeBounds = previous.bodyTooClose
    ? config.tooCloseExitBoundsHeight : config.tooCloseEnterBoundsHeight;
  const bodyTooClose = bodyDetected && (
    (torsoHeight != null && torsoHeight >= closeTorso)
    || (shoulderWidth != null && shoulderWidth >= closeShoulders)
    || (bounds?.height ?? 0) >= closeBounds
  );

  const farTorso = previous.bodyTooFar
    ? config.tooFarExitTorsoHeight : config.tooFarEnterTorsoHeight;
  const farShoulders = previous.bodyTooFar
    ? config.tooFarExitShoulderWidth : config.tooFarEnterShoulderWidth;
  const bodyTooFar = bodyDetected && torsoHeight != null && shoulderWidth != null
    && torsoHeight <= farTorso && shoulderWidth <= farShoulders;

  const shoulderTorsoRatio = torsoHeight > 0 && shoulderWidth != null
    ? shoulderWidth / torsoHeight : null;
  const asymmetricCore = [
    ['leftShoulder', 'rightShoulder'],
    ['leftHip', 'rightHip'],
  ].filter(([left, right]) => visible(left) !== visible(right)).length;
  const facingCamera = !bodyDetected || !shouldersReady || !hipsReady
    ? asymmetricCore === 0
    : shoulderTorsoRatio >= config.frontFacingMinShoulderTorsoRatio;

  const missing = new Set(coverage.missingLandmarks);
  const hipsMissing = missing.has('leftHip') || missing.has('rightHip');
  const bothKneesMissing = missing.has('leftKnee') && missing.has('rightKnee');
  const bothWristsMissing = missing.has('leftWrist') && missing.has('rightWrist');
  let framingStatus = 'ready';
  if (!bodyDetected) framingStatus = 'no-body';
  else if (!facingCamera) framingStatus = 'face-camera';
  else if (hipsMissing) framingStatus = 'critical-missing';
  else if (bodyTooClose) framingStatus = 'too-close';
  else if (bodyTooFar) framingStatus = 'too-far';
  else if (!bodyCentered) framingStatus = center.x < 0.5 ? 'off-center-left' : 'off-center-right';
  else if (!coverage.lowerBodyReady) {
    framingStatus = bothKneesMissing ? 'lower-body-unavailable' : 'lower-body-incomplete';
  } else if (!coverage.upperBodyReady) {
    framingStatus = bothWristsMissing ? 'upper-body-unavailable' : 'upper-body-incomplete';
  }

  return {
    bodyDetected,
    bodyCentered,
    bodyTooClose,
    bodyTooFar,
    facingCamera,
    upperBodyReady: coverage.upperBodyReady,
    lowerBodyReady: coverage.lowerBodyReady,
    fullBodyReady: coverage.fullBodyReady,
    missingLandmarks: coverage.missingLandmarks,
    bodyBounds: bounds,
    bodyCenter: center,
    torsoHeight,
    shoulderWidth,
    framingStatus,
    framingMessage: framingMessageForStatus(framingStatus),
    bothKneesMissing,
    bothWristsMissing,
  };
}

export class PoseFramingGuide {
  constructor(config = POSE_FRAMING) {
    this.config = config;
    this.reset();
  }

  reset(now = performance.now()) {
    this.stableStatus = 'no-body';
    this.statusSince = now;
    this.candidateStatus = null;
    this.candidateSince = null;
    this.hysteresis = { bodyCentered: false, bodyTooClose: false, bodyTooFar: false };
    this.smoothedBounds = null;
    this.lastBodyAt = null;
  }

  update(landmarks, now = performance.now()) {
    const assessment = assessPoseFraming(landmarks, {
      config: this.config,
      previous: this.hysteresis,
    });
    this.hysteresis = {
      bodyCentered: assessment.bodyCentered,
      bodyTooClose: assessment.bodyTooClose,
      bodyTooFar: assessment.bodyTooFar,
    };
    if (assessment.bodyDetected) {
      this.lastBodyAt = now;
      this.smoothedBounds = this._smoothBounds(this.smoothedBounds, assessment.bodyBounds);
    } else if (this.lastBodyAt == null || now - this.lastBodyAt >= this.config.noBodyConfirmMs) {
      this.smoothedBounds = null;
    }

    if (assessment.framingStatus === this.stableStatus) {
      this.candidateStatus = null;
      this.candidateSince = null;
    } else if (assessment.framingStatus !== this.candidateStatus) {
      this.candidateStatus = assessment.framingStatus;
      this.candidateSince = now;
    } else if (now - this.candidateSince >= this._confirmMs(assessment.framingStatus)) {
      this.stableStatus = assessment.framingStatus;
      this.statusSince = now;
      this.candidateStatus = null;
      this.candidateSince = null;
    }

    return {
      ...assessment,
      bodyBounds: this.smoothedBounds,
      framingStatus: this.stableStatus,
      framingMessage: framingMessageForStatus(this.stableStatus),
      framingStatusSince: this.statusSince,
    };
  }

  _confirmMs(status) {
    if (status === 'no-body') return this.config.noBodyConfirmMs;
    if (['face-camera', 'critical-missing'].includes(status)) return this.config.criticalConfirmMs;
    return this.config.statusConfirmMs;
  }

  _smoothBounds(previous, next) {
    if (!next) return previous;
    if (!previous) return { ...next };
    const alpha = this.config.boundsSmoothing;
    return Object.fromEntries(Object.keys(next).map((key) => [
      key,
      previous[key] * (1 - alpha) + next[key] * alpha,
    ]));
  }
}

export function calculateTorsoLeanAngle(lms, minVisibility = CITY_STEERING.minVisibility) {
  const indices = [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP];
  const visible = (point) => !!point && (point.visibility ?? 0) >= minVisibility;
  if (!lms || indices.some((idx) => !visible(lms[idx]))) return { valid: false, angleDeg: 0 };

  const ls = lms[LM.LEFT_SHOULDER];
  const rs = lms[LM.RIGHT_SHOULDER];
  const lh = lms[LM.LEFT_HIP];
  const rh = lms[LM.RIGHT_HIP];
  const shoulder = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const hip = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
  const upright = hip.y - shoulder.y;
  if (upright <= 0) return { valid: false, angleDeg: 0 };

  // 摄像头画面在游戏中水平镜像，因此这里反转原始 x 方向。
  const dx = hip.x - shoulder.x;
  return { valid: true, angleDeg: Math.atan2(dx, upright) * 180 / Math.PI };
}

export function leanAngleToSteer(angleDeg, config = CITY_STEERING) {
  const sign = Math.sign(angleDeg);
  const magnitude = Math.abs(angleDeg);
  if (magnitude <= config.deadZoneDeg) return 0;
  const range = Math.max(0.001, config.fullSteerDeg - config.deadZoneDeg);
  return Math.max(-1, Math.min(1, sign * (magnitude - config.deadZoneDeg) / range));
}

export class ActionDetector {
  constructor() {
    this.baselineShoulderY = null; // 站立时肩部高度基线，用于下蹲判定
  }

  // 每帧更新基线（缓慢自适应站立姿态）
  update(frame) {
    if (!frame.detected || !frame.shoulderMid) return;
    const y = frame.shoulderMid.y;
    if (this.baselineShoulderY == null) {
      this.baselineShoulderY = y;
    } else {
      // 仅在“站直”（当前高于或接近基线）时缓慢上提基线，避免被持续下蹲拉低
      if (y < this.baselineShoulderY) {
        this.baselineShoulderY = this.baselineShoulderY * 0.85 + y * 0.15;
      } else {
        this.baselineShoulderY = this.baselineShoulderY * 0.995 + y * 0.005;
      }
    }
  }

  // 双手上举：两手腕都明显高于各自肩膀
  isHandsUp(f) {
    if (!f.lw || !f.rw || !f.ls || !f.rs) return false;
    const m = H * 0.03;
    return f.lw.y < f.ls.y - m && f.rw.y < f.rs.y - m;
  }

  // 双臂打开：两手腕横向间距大于 1.5 倍肩宽，且都不低于髋部
  isArmsOpen(f) {
    if (!f.lw || !f.rw || !f.hipMid) return false;
    const spread = Math.abs(f.lw.x - f.rw.x);
    const aboveHip = f.lw.y < f.hipMid.y && f.rw.y < f.hipMid.y;
    return spread > f.shoulderWidth * 1.5 && aboveHip;
  }

  // 向左上侧伸：任一手腕进入“左上区域”
  isReachLeft(f) {
    if (!f.shoulderMid) return false;
    const yTop = f.shoulderMid.y - H * 0.02;
    const xLeft = f.shoulderMid.x - f.shoulderWidth * 0.6;
    return this._wristInRegion(f, (w) => w.y < yTop && w.x < xLeft);
  }

  // 向右上侧伸：任一手腕进入“右上区域”
  isReachRight(f) {
    if (!f.shoulderMid) return false;
    const yTop = f.shoulderMid.y - H * 0.02;
    const xRight = f.shoulderMid.x + f.shoulderWidth * 0.6;
    return this._wristInRegion(f, (w) => w.y < yTop && w.x > xRight);
  }

  // 轻微下蹲：肩部高度明显下降
  isSquat(f) {
    if (!f.shoulderMid || this.baselineShoulderY == null) return false;
    return f.shoulderMid.y > this.baselineShoulderY + H * 0.06;
  }

  _wristInRegion(f, test) {
    return (f.lw && test(f.lw)) || (f.rw && test(f.rw));
  }

  // 统一入口：按动作键判定是否处于激活状态
  isActive(actionKey, f) {
    switch (actionKey) {
      case 'handsUp': return this.isHandsUp(f);
      case 'armsOpen': return this.isArmsOpen(f);
      case 'reachLeft': return this.isReachLeft(f);
      case 'reachRight': return this.isReachRight(f);
      case 'squat': return this.isSquat(f);
      default: return false;
    }
  }
}

// 城市赛车转向：直接消费归一化关键点，对游戏只输出连续 steer。
export class RacingSteeringDetector {
  constructor(config = CITY_STEERING) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.steer = 0;
    this.angleDeg = 0;
    this.baselineAngleDeg = 0;
    this.calibrationProfile = createDefaultCalibrationProfile();
    this.lastValidAt = null;
    this.lastUpdateAt = null;
    this.confidence = 0;
    this.dynamicDeadZone = false;
    this.suppressedReason = null;
  }

  update(landmarks, now = performance.now(), options = {}) {
    const dt = this.lastUpdateAt == null ? 1000 / 60 : Math.max(1, Math.min(100, now - this.lastUpdateAt));
    this.lastUpdateAt = now;
    const torso = this._torsoAngle(landmarks);
    this.confidence = landmarkConfidence(landmarks, [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP,
    ]);
    this.dynamicDeadZone = !!options.dynamicDeadZone;
    this.suppressedReason = null;

    if (torso.valid) {
      this.lastValidAt = now;
      this.angleDeg = torso.angleDeg;
      const baseTarget = this._angleToSteer(torso.angleDeg);
      const target = this.dynamicDeadZone
        ? this._angleToSteer(torso.angleDeg, options.deadZoneExtraDeg || 0)
        : baseTarget;
      if (this.dynamicDeadZone && Math.abs(target) < Math.abs(baseTarget) - 0.001) {
        this.suppressedReason = '踏步周期性躯干摆动：抑制小幅转向';
      }
      this.steer = this._smooth(this.steer, target, dt, this.config.smoothingTimeMs);
      return {
        valid: true,
        angleDeg: this.angleDeg,
        steer: this._clamp(this.steer),
        confidence: this.confidence,
        dynamicDeadZone: this.dynamicDeadZone,
        suppressedReason: this.suppressedReason,
      };
    }

    const missingMs = this.lastValidAt == null ? Infinity : now - this.lastValidAt;
    if (missingMs > this.config.lostHoldMs) {
      this.steer = this._smooth(this.steer, 0, dt, this.config.returnToCenterTimeMs);
      if (Math.abs(this.steer) < 0.001) this.steer = 0;
    }
    return {
      valid: false,
      angleDeg: this.angleDeg,
      steer: this._clamp(this.steer),
      confidence: this.confidence,
      dynamicDeadZone: false,
      suppressedReason: null,
    };
  }

  setBaseline(angleDeg) {
    this.baselineAngleDeg = Number.isFinite(angleDeg) ? angleDeg : 0;
    this.calibrationProfile = {
      ...createDefaultCalibrationProfile(),
      neutralTilt: this.baselineAngleDeg,
      calibratedActions: ['neutralTilt'],
    };
    this.steer = 0;
    this.angleDeg = this.baselineAngleDeg;
    this.lastValidAt = null;
    this.lastUpdateAt = null;
  }

  setCalibrationProfile(profile) {
    this.calibrationProfile = profile || createDefaultCalibrationProfile();
    this.baselineAngleDeg = this.calibrationProfile.neutralTilt || 0;
    this.steer = 0;
    this.angleDeg = this.baselineAngleDeg;
    this.lastValidAt = null;
    this.lastUpdateAt = null;
  }

  clearTracking() {
    this.steer = 0;
    this.lastValidAt = null;
    this.lastUpdateAt = null;
    this.confidence = 0;
    this.dynamicDeadZone = false;
    this.suppressedReason = null;
  }

  measure(landmarks) {
    return this._torsoAngle(landmarks);
  }

  _torsoAngle(lms) {
    const result = calculateTorsoLeanAngle(lms, this.config.minVisibility);
    return result.valid ? result : { valid: false, angleDeg: this.angleDeg };
  }

  _visible(point) {
    return !!point && (point.visibility ?? 0) >= this.config.minVisibility;
  }

  _angleToSteer(angleDeg, deadZoneExtraDeg = 0) {
    return mapPersonalizedSteer(angleDeg, this.calibrationProfile, {
      ...this.config,
      deadZoneDeg: this.config.deadZoneDeg + deadZoneExtraDeg,
    });
  }

  _smooth(current, target, dtMs, timeMs) {
    const alpha = 1 - Math.exp(-dtMs / Math.max(1, timeMs));
    return current + (target - current) * alpha;
  }

  _clamp(value) {
    return Math.max(-1, Math.min(1, value));
  }
}

// 双手抬起状态机：只递增事件序号，不直接修改游戏状态。
export class HandsRaisedBoostDetector {
  constructor(config = HANDS_RAISED_BOOST) {
    this.config = config;
    this.raiseMargin = config.raiseMargin;
    this.resetSession();
  }

  resetSession() {
    this.handsRaised = false;
    this.boostEventId = 0;
    this.armed = true;
    this.candidateSince = null;
    this.lastEventAt = -Infinity;
    this.valid = false;
    this.confidence = 0;
  }

  update(landmarks, now = performance.now()) {
    this.confidence = landmarkConfidence(landmarks, [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
      LM.LEFT_ELBOW, LM.RIGHT_ELBOW,
      LM.LEFT_WRIST, LM.RIGHT_WRIST,
    ]);
    const measurement = this._measure(landmarks);
    this.valid = measurement.valid;
    this.handsRaised = measurement.valid && measurement.handsRaised;

    if (!measurement.valid) {
      this.candidateSince = null;
      return this.snapshot(now);
    }
    if (measurement.handsLowered) {
      this.armed = true;
      this.candidateSince = null;
      return this.snapshot(now);
    }

    const cooldownComplete = now - this.lastEventAt >= this.config.cooldownMs;
    if (!measurement.handsRaised || !this.armed || !cooldownComplete) {
      this.candidateSince = null;
      return this.snapshot(now);
    }
    if (this.candidateSince == null) {
      this.candidateSince = now;
    } else if (now - this.candidateSince >= this.config.holdMs) {
      this.boostEventId += 1;
      this.lastEventAt = now;
      this.armed = false;
      this.candidateSince = null;
    }
    return this.snapshot(now);
  }

  snapshot(now = performance.now()) {
    return {
      handsRaised: this.handsRaised,
      boostReady: this.valid && this.armed && now - this.lastEventAt >= this.config.cooldownMs,
      boostEventId: this.boostEventId,
      confidence: this.confidence,
    };
  }

  clearTracking() {
    this.valid = false;
    this.handsRaised = false;
    this.candidateSince = null;
    this.confidence = 0;
  }

  setCalibrationProfile(profile) {
    this.raiseMargin = getPersonalizedHandRaiseMargin(profile);
    this.clearTracking();
  }

  measure(landmarks) {
    const measurement = this._measure(landmarks);
    if (!measurement.valid) return { valid: false, raiseMargin: null };
    return { valid: true, raiseMargin: measurement.raiseMargin };
  }

  cancelCandidate() {
    this.candidateSince = null;
  }

  _measure(lms) {
    const indices = [LM.LEFT_WRIST, LM.RIGHT_WRIST, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER];
    if (!lms || indices.some((idx) => !this._visible(lms[idx]))) {
      return { valid: false, handsRaised: false, handsLowered: false };
    }
    const lw = lms[LM.LEFT_WRIST];
    const rw = lms[LM.RIGHT_WRIST];
    const ls = lms[LM.LEFT_SHOULDER];
    const rs = lms[LM.RIGHT_SHOULDER];
    const raiseMargin = Math.min(ls.y - lw.y, rs.y - rw.y);
    return {
      valid: true,
      raiseMargin,
      handsRaised: lw.y < ls.y - this.raiseMargin
        && rw.y < rs.y - this.raiseMargin,
      handsLowered: lw.y >= ls.y + this.config.releaseMargin
        && rw.y >= rs.y + this.config.releaseMargin,
    };
  }

  _visible(point) {
    return !!point && (point.visibility ?? 0) >= this.config.minVisibility;
  }
}

// 左右腿交替状态机：计数与频率衰减全部留在动作识别层。
export class AlternatingStepDetector {
  constructor(config = STEP_DETECTION) {
    this.config = config;
    this.raiseThresholds = { left: config.raiseThreshold, right: config.raiseThreshold };
    this.resetSession();
  }

  resetSession() {
    this.stepCount = 0;
    this._resetSequence();
    this.lastValidAt = null;
    this.stepTimes = [];
    this.confidence = 0;
    this.liftScore = 0;
    this.lastStepSide = null;
    this.lastStepAmplitude = null;
  }

  _resetSequence() {
    this.activeSide = null;
    this.lastAcceptedSide = null;
    this.lastStepAt = null;
  }

  update(landmarks, now = performance.now()) {
    this.confidence = landmarkConfidence(landmarks, [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
      LM.LEFT_HIP, LM.RIGHT_HIP,
      LM.LEFT_KNEE, LM.RIGHT_KNEE,
    ]);
    const measurement = this._measure(landmarks);
    if (!measurement.valid) {
      if (this.lastValidAt != null && now - this.lastValidAt >= this.config.lostResetMs) {
        this._resetSequence();
      }
      return this.snapshot(now);
    }

    this.lastValidAt = now;
    const { liftScore } = measurement;
    this.liftScore = liftScore;
    const leftLegRaised = liftScore >= this.raiseThresholds.left;
    const rightLegRaised = liftScore <= -this.raiseThresholds.right;
    let candidate = null;
    if (leftLegRaised) candidate = 'left';
    else if (rightLegRaised) candidate = 'right';

    if (Math.abs(liftScore) <= this.config.releaseThreshold) {
      this.activeSide = null;
    } else if (candidate && candidate !== this.activeSide) {
      this.activeSide = candidate;
      const interval = this.lastStepAt == null ? Infinity : now - this.lastStepAt;
      const sequenceExpired = this.lastStepAt != null && interval > this.config.maxAlternationGapMs;
      if (sequenceExpired) {
        this.lastAcceptedSide = candidate;
        this.lastStepAt = now;
      } else {
        const alternates = this.lastAcceptedSide == null || candidate !== this.lastAcceptedSide;
        const intervalOk = this.lastStepAt == null || interval >= this.config.minStepIntervalMs;
        if (!alternates || !intervalOk) return this.snapshot(now);
        this.stepCount += 1;
        this.lastAcceptedSide = candidate;
        this.lastStepSide = candidate;
        this.lastStepAmplitude = Math.abs(liftScore);
        this.lastStepAt = now;
        this.stepTimes.push(now);
      }
    }
    return this.snapshot(now);
  }

  snapshot(now = performance.now()) {
    const cutoff = now - this.config.rateWindowMs;
    this.stepTimes = this.stepTimes
      .filter((time) => time >= cutoff)
      .slice(-this.config.rateMaxSamples);

    let stepRate = 0;
    if (this.stepTimes.length >= 2) {
      const first = this.stepTimes[0];
      const last = this.stepTimes[this.stepTimes.length - 1];
      const measuredRate = (this.stepTimes.length - 1) * 1000 / Math.max(1, last - first);
      const idleMs = Math.max(0, now - last - this.config.rateDecayDelayMs);
      const decay = Math.max(0, 1 - idleMs / this.config.rateDecayMs);
      stepRate = measuredRate * decay;
    }
    return {
      stepRate,
      stepCount: this.stepCount,
      activeStepping: this.lastStepAt != null
        && now - this.lastStepAt <= ACTION_ARBITRATION.activeStepWindowMs,
      confidence: this.confidence,
      liftScore: this.liftScore,
      lastStepSide: this.lastStepSide,
      lastStepAmplitude: this.lastStepAmplitude,
    };
  }

  clearTracking() {
    this._resetSequence();
    this.stepTimes = [];
    this.lastValidAt = null;
    this.confidence = 0;
    this.liftScore = 0;
  }

  setCalibrationProfile(profile) {
    this.raiseThresholds = getPersonalizedStepThresholds(profile);
    this.clearTracking();
  }

  measure(landmarks) {
    return this._measure(landmarks);
  }

  _measure(lms) {
    const indices = [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
      LM.LEFT_HIP, LM.RIGHT_HIP,
      LM.LEFT_KNEE, LM.RIGHT_KNEE,
    ];
    if (!lms || indices.some((idx) => !this._visible(lms[idx]))) return { valid: false };

    const ls = lms[LM.LEFT_SHOULDER];
    const rs = lms[LM.RIGHT_SHOULDER];
    const lh = lms[LM.LEFT_HIP];
    const rh = lms[LM.RIGHT_HIP];
    const lk = lms[LM.LEFT_KNEE];
    const rk = lms[LM.RIGHT_KNEE];
    const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
    const hipMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
    const torsoLength = Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y);
    if (torsoLength <= Number.EPSILON) return { valid: false };

    // 沿躯干纵轴比较腿部抬起量，避免整体左右倾斜在画面 y 轴上制造虚假高低差。
    const downX = (hipMid.x - shoulderMid.x) / torsoLength;
    const downY = (hipMid.y - shoulderMid.y) / torsoLength;
    const projectedDrop = (point, hip) => (
      (point.x - hip.x) * downX + (point.y - hip.y) * downY
    ) / torsoLength;
    const leftThighDrop = projectedDrop(lk, lh);
    const rightThighDrop = projectedDrop(rk, rh);
    let liftScore = rightThighDrop - leftThighDrop;
    const la = lms[LM.LEFT_ANKLE];
    const ra = lms[LM.RIGHT_ANKLE];
    if (this._visible(la) && this._visible(ra)) {
      const ankleScore = projectedDrop(ra, rh) - projectedDrop(la, lh);
      liftScore = liftScore * (1 - this.config.ankleWeight) + ankleScore * this.config.ankleWeight;
    }
    return {
      valid: true,
      liftScore,
    };
  }

  _visible(point) {
    return !!point && (point.visibility ?? 0) >= this.config.minVisibility;
  }
}

// 赛车模式唯一输出口：聚合识别、状态机、平滑、置信度与告警。
export class RacingControlDetector {
  constructor() {
    this.steering = new RacingSteeringDetector();
    this.steps = new AlternatingStepDetector();
    this.boost = new HandsRaisedBoostDetector();
    this.framingGuide = new PoseFramingGuide();
    this.framing = this.framingGuide.update(null);
    this.calibrationSession = new PersonalizedCalibrationSession();
    this.calibration = this.calibrationSession.snapshot();
    this._applyCalibrationProfile(this.calibration.profile);
    this.tracking = false;
    this.confidence = 0;
    this.validLandmarkRatio = 0;
    this.averageVisibility = 0;
    this.steeringConfidence = 0;
    this.steppingConfidence = 0;
    this.boostConfidence = 0;
    this.arbitrationStatus = 'safe-no-tracking';
    this.dynamicSteeringDeadZone = false;
    this.lastSuppressedReason = null;
    this.torsoSwaySamples = [];
    this.upperBodyReady = false;
    this.lowerBodyReady = false;
    this.fullBodyReady = false;
    this.missingLandmarks = Object.keys(COVERAGE_LANDMARKS);
    this.warning = '未检测到人体';
    this.lastTrackedAt = null;
    this.lostSince = null;
  }

  update(landmarks, now = performance.now()) {
    this.confidence = this._confidence(landmarks);
    this.steeringConfidence = landmarkConfidence(landmarks, [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP,
    ]);
    this.steppingConfidence = landmarkConfidence(landmarks, [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
      LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_KNEE, LM.RIGHT_KNEE,
    ]);
    this.boostConfidence = landmarkConfidence(landmarks, [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
      LM.LEFT_ELBOW, LM.RIGHT_ELBOW, LM.LEFT_WRIST, LM.RIGHT_WRIST,
    ]);
    const coverageStats = landmarkStats(
      landmarks,
      Object.values(COVERAGE_LANDMARKS),
      POSE_COVERAGE.minVisibility,
    );
    this.validLandmarkRatio = coverageStats.validRatio;
    this.averageVisibility = coverageStats.averageVisibility;
    const coverage = assessPoseCoverage(landmarks);
    this.framing = this.framingGuide.update(landmarks, now);
    this.upperBodyReady = coverage.upperBodyReady;
    this.lowerBodyReady = coverage.lowerBodyReady;
    this.fullBodyReady = coverage.fullBodyReady;
    this.missingLandmarks = coverage.missingLandmarks;
    const torsoMeasurement = this.steering.measure(landmarks);
    this.tracking = !!landmarks
      && torsoMeasurement.valid
      && this.steeringConfidence >= RACING_CONTROL.minConfidence;
    // 各动作按自身关键点覆盖独立更新。整体 tracking 仍保留旧躯干语义，
    // 但髋部缺失不应阻止仅依赖上肢的 boost 检测器更新。
    const trackedLandmarks = landmarks || null;

    if (['calibrating', 'stage-timeout'].includes(this.calibration.status)) {
      if (this.calibration.status === 'calibrating') {
        this.calibration = this.calibrationSession.update(
          this._calibrationFrame(trackedLandmarks),
          now,
        );
        if (this.calibration.status === 'ready') this._applyCalibrationProfile(this.calibration.profile);
      }
      this.steering.clearTracking();
      this.steps.clearTracking();
      this.boost.clearTracking();
      this._resetArbitration('safe-calibrating');
      this.lastSuppressedReason = '校准进行中：所有正式动作输出进入安全状态';
      this.warning = this.calibration.prompt;
      return this.snapshot(now);
    }
    if (this.calibration.status === 'failed') {
      this.steering.clearTracking();
      this.steps.clearTracking();
      this.boost.clearTracking();
      this._resetArbitration('safe-calibration-failed');
      this.lastSuppressedReason = '校准未完成：所有正式动作输出保持安全状态';
      return this.snapshot(now);
    }

    if (trackedLandmarks) {
      this.lastTrackedAt = now;
      this.lostSince = null;
      if (this.lowerBodyReady
        && this.steppingConfidence >= RACING_CONTROL.minConfidence) {
        this.steps.update(trackedLandmarks, now);
      }
      else {
        this.steps.clearTracking();
        this.lastSuppressedReason = '下半身关键点不完整：抑制踏步候选';
      }
      const stepState = this.steps.snapshot(now);
      this.dynamicSteeringDeadZone = this._detectPeriodicStepSway(torsoMeasurement, stepState, now);
      const steering = this.steering.update(trackedLandmarks, now, {
        dynamicDeadZone: this.dynamicSteeringDeadZone,
        deadZoneExtraDeg: ACTION_ARBITRATION.steppingDeadZoneExtraDeg,
      });
      if (steering.suppressedReason) this.lastSuppressedReason = steering.suppressedReason;

      if (this.upperBodyReady
        && this.boostConfidence >= RACING_CONTROL.minConfidence) {
        this.boost.update(trackedLandmarks, now);
      }
      else {
        this.boost.clearTracking();
        this.lastSuppressedReason = '上半身关键点不完整：抑制技能候选';
      }
      const boostState = this.boost.snapshot(now);
      const activeActions = [
        Math.abs(steering.steer) > 0.01 && 'steering',
        stepState.activeStepping && 'stepping',
        boostState.handsRaised && 'boost',
      ].filter(Boolean);
      this.arbitrationStatus = this.dynamicSteeringDeadZone
        ? 'combined-step-sway-filter'
        : (activeActions.length > 1 ? 'combined-independent' : 'independent');

      const warnings = [];
      if (!this.lowerBodyReady) warnings.push('请后退并确保髋部和膝盖进入画面');
      if (!this.upperBodyReady) warnings.push('请确保肩部、肘部和手腕进入画面');
      if (!warnings.length && !steering.valid) warnings.push('请保持肩部和髋部清晰可见');
      this.warning = warnings.length ? warnings.join('；') : null;
    } else {
      // 覆盖不足或追踪中断时立即禁止新事件，并让 stepRate 安全归零。
      this.steps.clearTracking();
      this.boost.clearTracking();
      this.steering.clearTracking();
      this._resetArbitration('safe-tracking-lost');
      this.lastSuppressedReason = '人体追踪失效：同步抑制所有动作输出';
      if (this.lostSince == null) this.lostSince = this.lastTrackedAt ?? now;
      const missingMs = now - this.lostSince;
      if (missingMs >= RACING_CONTROL.trackingLostMs) {
        this.steps.clearTracking();
        this.boost.clearTracking();
        this.warning = '人体追踪已丢失，请回到摄像头画面';
      } else {
        // 丢帧期间不累计抬手保持时间，避免恢复瞬间误触 boost。
        this.boost.cancelCandidate();
        this.warning = landmarks ? '姿态置信度较低，正在尝试恢复' : '人体追踪短暂中断，正在尝试恢复';
      }
    }
    return this.snapshot(now);
  }

  startCalibration(now = performance.now()) {
    this.calibration = this.calibrationSession.start(now);
    this._applyCalibrationProfile(createDefaultCalibrationProfile());
    this.warning = this.calibration.prompt;
    this.lostSince = null;
    this.steps.resetSession();
    this.boost.resetSession();
    this.steering.clearTracking();
    this.steps.clearTracking();
    this.boost.clearTracking();
    this._resetArbitration('safe-calibrating');
    return this.snapshot(now);
  }

  retryCalibrationStage(now = performance.now()) {
    this.calibration = this.calibration.status === 'failed'
      ? this.calibrationSession.start(now)
      : this.calibrationSession.retryStage(now);
    if (this.calibration.stageIndex === 0) this._applyCalibrationProfile(createDefaultCalibrationProfile());
    this.warning = this.calibration.prompt;
    this.steering.clearTracking();
    this.steps.clearTracking();
    this.boost.clearTracking();
    this._resetArbitration('safe-calibrating');
    return this.snapshot(now);
  }

  skipCalibrationStage(now = performance.now()) {
    this.calibration = this.calibrationSession.skipStage(now);
    if (this.calibration.status === 'ready') this._applyCalibrationProfile(this.calibration.profile);
    this.warning = this.calibration.prompt;
    return this.snapshot(now);
  }

  restoreDefaultCalibration(now = performance.now()) {
    this.calibration = this.calibrationSession.restoreDefaults(now);
    this._applyCalibrationProfile(this.calibration.profile);
    this.steps.resetSession();
    this.boost.resetSession();
    this._resetArbitration('independent');
    this.warning = null;
    return this.snapshot(now);
  }

  resetCalibrationForNewUser(now = performance.now()) {
    this.calibration = this.calibrationSession.resetForNewUser(now);
    this._applyCalibrationProfile(this.calibration.profile);
    this.steps.resetSession();
    this.boost.resetSession();
    this.lastSuppressedReason = null;
    this._resetArbitration('safe-no-tracking');
    this.warning = null;
    return this.snapshot(now);
  }

  resetActionState(now = performance.now()) {
    const profile = this.calibration.profile || createDefaultCalibrationProfile();
    const boostEventId = this.boost.boostEventId;
    this.steering.setCalibrationProfile(profile);
    this.steps.resetSession();
    this.steps.setCalibrationProfile(profile);
    this.boost.resetSession();
    // 事件序号保持单调，避免游戏消费者在运行中重置后漏掉下一次技能事件。
    this.boost.boostEventId = boostEventId;
    this.boost.setCalibrationProfile(profile);
    this.tracking = false;
    this.confidence = 0;
    this.validLandmarkRatio = 0;
    this.averageVisibility = 0;
    this.steeringConfidence = 0;
    this.steppingConfidence = 0;
    this.boostConfidence = 0;
    this.upperBodyReady = false;
    this.lowerBodyReady = false;
    this.fullBodyReady = false;
    this.missingLandmarks = Object.keys(COVERAGE_LANDMARKS);
    this.lastTrackedAt = null;
    this.lostSince = now;
    this.lastSuppressedReason = null;
    this._resetArbitration('manual-reset');
    this.framingGuide.reset(now);
    this.framing = this.framingGuide.update(null, now);
    this.warning = null;
    return this.snapshot(now);
  }

  stopTracking(warning = '未检测到人体', now = performance.now(), failCalibration = false) {
    this.tracking = false;
    this.confidence = 0;
    this.validLandmarkRatio = 0;
    this.averageVisibility = 0;
    this.steeringConfidence = 0;
    this.steppingConfidence = 0;
    this.boostConfidence = 0;
    this.upperBodyReady = false;
    this.lowerBodyReady = false;
    this.fullBodyReady = false;
    this.missingLandmarks = Object.keys(COVERAGE_LANDMARKS);
    this.lastTrackedAt = null;
    this.lostSince = now;
    this.steering.clearTracking();
    this.steps.clearTracking();
    this.boost.clearTracking();
    this._resetArbitration('safe-tracking-stopped');
    this.lastSuppressedReason = '输入已停止：同步抑制所有动作输出';
    this.framingGuide.reset(now);
    this.framing = this.framingGuide.update(null, now);
    if (failCalibration && this.calibration.status === 'calibrating') {
      this.calibration = this.calibrationSession.fail(warning);
    }
    this.warning = warning;
    return this.snapshot(now);
  }

  _applyCalibrationProfile(profile) {
    this.steering.setCalibrationProfile(profile);
    this.steps.setCalibrationProfile(profile);
    this.boost.setCalibrationProfile(profile);
  }

  _detectPeriodicStepSway(torso, stepState, now) {
    if (!stepState.activeStepping || !torso.valid) {
      this.torsoSwaySamples = [];
      return false;
    }
    const neutral = this.calibration.profile?.neutralTilt || 0;
    const angle = torso.angleDeg - neutral;
    this.torsoSwaySamples.push({ now, angle });
    const cutoff = now - ACTION_ARBITRATION.swayWindowMs;
    this.torsoSwaySamples = this.torsoSwaySamples.filter((sample) => sample.now >= cutoff);

    const directions = this.torsoSwaySamples
      .map((sample) => (Math.abs(sample.angle) >= ACTION_ARBITRATION.swayMinAngleDeg
        ? Math.sign(sample.angle) : 0))
      .filter((direction) => direction !== 0);
    let reversals = 0;
    for (let index = 1; index < directions.length; index += 1) {
      if (directions[index] !== directions[index - 1]) reversals += 1;
    }
    return reversals >= ACTION_ARBITRATION.swayMinReversals
      && Math.abs(angle) <= ACTION_ARBITRATION.swaySuppressionMaxAngleDeg;
  }

  _resetArbitration(status) {
    this.dynamicSteeringDeadZone = false;
    this.torsoSwaySamples = [];
    this.arbitrationStatus = status;
  }

  _calibrationFrame(landmarks) {
    const torso = this.steering.measure(landmarks);
    const step = this.steps.measure(landmarks);
    const hands = this.boost.measure(landmarks);
    const leftHip = landmarks?.[LM.LEFT_HIP];
    const rightHip = landmarks?.[LM.RIGHT_HIP];
    const hipsVisible = leftHip && rightHip
      && (leftHip.visibility ?? 0) >= POSE_COVERAGE.minVisibility
      && (rightHip.visibility ?? 0) >= POSE_COVERAGE.minVisibility;
    return {
      tracking: this.tracking,
      upperBodyReady: this.upperBodyReady,
      lowerBodyReady: this.lowerBodyReady,
      torso,
      step,
      hands,
      bodyProportions: {
        torsoHeight: this.framing.torsoHeight,
        shoulderWidth: this.framing.shoulderWidth,
        hipWidth: hipsVisible ? Math.hypot(leftHip.x - rightHip.x, leftHip.y - rightHip.y) : null,
      },
    };
  }

  snapshot(now = performance.now()) {
    const steps = this.steps.snapshot(now);
    const boost = this.boost.snapshot(now);
    return {
      tracking: this.tracking,
      confidence: this.confidence,
      validLandmarkRatio: this.validLandmarkRatio || 0,
      averageVisibility: this.averageVisibility || 0,
      steeringConfidence: this.steeringConfidence,
      steppingConfidence: this.steppingConfidence,
      boostConfidence: this.boostConfidence,
      arbitrationStatus: this.arbitrationStatus,
      activeStepping: steps.activeStepping,
      dynamicSteeringDeadZone: this.dynamicSteeringDeadZone,
      lastSuppressedReason: this.lastSuppressedReason,
      bodyCentered: this.framing.bodyCentered,
      bodyTooClose: this.framing.bodyTooClose,
      bodyTooFar: this.framing.bodyTooFar,
      facingCamera: this.framing.facingCamera,
      upperBodyReady: this.upperBodyReady,
      lowerBodyReady: this.lowerBodyReady,
      fullBodyReady: this.fullBodyReady,
      missingLandmarks: [...this.missingLandmarks],
      bodyBounds: this.framing.bodyBounds ? { ...this.framing.bodyBounds } : null,
      bodyCenter: this.framing.bodyCenter ? { ...this.framing.bodyCenter } : null,
      torsoHeight: this.framing.torsoHeight,
      shoulderWidth: this.framing.shoulderWidth,
      framingStatus: this.framing.framingStatus,
      framingMessage: this.framing.framingMessage,
      framingStatusSince: this.framing.framingStatusSince,
      steer: this.steering.steer,
      torsoAngleDeg: this.steering.angleDeg,
      stepRate: steps.stepRate,
      stepCount: steps.stepCount,
      stepLiftScore: steps.liftScore,
      lastStepSide: steps.lastStepSide,
      lastStepAmplitude: steps.lastStepAmplitude,
      handsRaised: boost.handsRaised,
      boostReady: boost.boostReady,
      boostEventId: boost.boostEventId,
      calibration: {
        ...this.calibration,
        skippedStages: [...(this.calibration.skippedStages || [])],
        profile: {
          ...this.calibration.profile,
          calibratedActions: [...(this.calibration.profile?.calibratedActions || [])],
          bodyProportions: { ...(this.calibration.profile?.bodyProportions || {}) },
        },
      },
      warning: this.warning,
    };
  }

  _confidence(lms) {
    if (!lms) return 0;
    const indices = [
      LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
      LM.LEFT_WRIST, LM.RIGHT_WRIST,
      LM.LEFT_HIP, LM.RIGHT_HIP,
      LM.LEFT_KNEE, LM.RIGHT_KNEE,
    ];
    const total = indices.reduce((sum, idx) => sum + Math.max(0, Math.min(1, lms[idx]?.visibility ?? 0)), 0);
    return total / indices.length;
  }
}

// 稳定度（0~1）：运动越小越稳定。speed 为归一化位移/帧
export function stabilityFromSpeed(speed) {
  const s = 1 - Math.min(1, speed / 0.06);
  return Math.max(0, s);
}

// 放松度（0~1）：节奏适中最好（太快不放松，完全不动也不算活动）
export function relaxFromSpeed(speed) {
  // 理想速度区间约 0.004 ~ 0.02
  const ideal = 0.012;
  const diff = Math.abs(speed - ideal) / 0.03;
  return Math.max(0, 1 - diff);
}
