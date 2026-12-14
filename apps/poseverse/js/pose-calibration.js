import {
  CITY_STEERING,
  HANDS_RAISED_BOOST,
  RACING_CALIBRATION,
  STEP_DETECTION,
} from './config.js';

export const CALIBRATION_STAGES = Object.freeze([
  Object.freeze({ key: 'neutral', label: '自然站立', prompt: '自然站立约 2 秒，双手放松，保持身体完整入镜。' }),
  Object.freeze({ key: 'leftTilt', label: '舒适左倾', prompt: '身体缓慢向左倾斜，到舒适位置后保持，不需要做到极限。' }),
  Object.freeze({ key: 'rightTilt', label: '舒适右倾', prompt: '身体缓慢向右倾斜，到舒适位置后保持，不需要做到极限。' }),
  Object.freeze({ key: 'steps', label: '左右踏步', prompt: '原地左右各踏一步，每次抬腿后先放回自然站姿。' }),
  Object.freeze({ key: 'hands', label: '双手抬起', prompt: '双手举过肩膀并短暂保持，确保两侧手腕都清晰可见。' }),
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const stdDev = (values) => {
  if (!values.length) return Infinity;
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
};

export function createDefaultCalibrationProfile() {
  return {
    neutralTilt: 0,
    naturalSway: 0,
    maxComfortableLeftTilt: -CITY_STEERING.fullSteerDeg,
    maxComfortableRightTilt: CITY_STEERING.fullSteerDeg,
    leftStepAmplitude: STEP_DETECTION.raiseThreshold,
    rightStepAmplitude: STEP_DETECTION.raiseThreshold,
    handRaiseMargin: HANDS_RAISED_BOOST.raiseMargin,
    calibrationConfidence: 0,
    calibratedActions: [],
    bodyProportions: {
      torsoHeight: null,
      shoulderWidth: null,
      hipWidth: null,
    },
  };
}

export function mapPersonalizedSteer(angleDeg, profile = createDefaultCalibrationProfile(), config = {}) {
  const steering = { ...CITY_STEERING, ...config };
  const calibrated = new Set(profile.calibratedActions || []);
  const neutral = calibrated.has('neutralTilt') && Number.isFinite(profile.neutralTilt)
    ? profile.neutralTilt : 0;
  const delta = angleDeg - neutral;
  const naturalSway = calibrated.has('neutralTilt') && Number.isFinite(profile.naturalSway)
    ? Math.max(0, profile.naturalSway) : 0;
  const sideKey = delta < 0 ? 'leftTilt' : 'rightTilt';
  const comfortable = delta < 0
    ? Math.abs(profile.maxComfortableLeftTilt)
    : Math.abs(profile.maxComfortableRightTilt);
  const range = calibrated.has(sideKey) && Number.isFinite(comfortable)
    ? clamp(comfortable, RACING_CALIBRATION.minSteerRangeDeg, RACING_CALIBRATION.maxSteerRangeDeg)
    : steering.fullSteerDeg;
  const deadZone = Math.min(
    Math.max(steering.deadZoneDeg, naturalSway * RACING_CALIBRATION.swayDeadZoneMultiplier),
    range * RACING_CALIBRATION.maxSteerDeadZoneRatio,
  );
  if (Math.abs(delta) <= deadZone) return 0;
  const usableRange = Math.max(0.001, range - deadZone);
  return clamp(Math.sign(delta) * (Math.abs(delta) - deadZone) / usableRange, -1, 1);
}

export function getPersonalizedStepThresholds(profile = createDefaultCalibrationProfile()) {
  const calibrated = new Set(profile.calibratedActions || []);
  const thresholdFor = (action, amplitude) => {
    if (!calibrated.has(action) || !Number.isFinite(amplitude)) return STEP_DETECTION.raiseThreshold;
    return clamp(
      amplitude * RACING_CALIBRATION.stepThresholdRatio,
      Math.max(STEP_DETECTION.raiseThreshold, RACING_CALIBRATION.minStepAmplitude),
      RACING_CALIBRATION.maxStepThreshold,
    );
  };
  return {
    left: thresholdFor('leftStep', profile.leftStepAmplitude),
    right: thresholdFor('rightStep', profile.rightStepAmplitude),
  };
}

export function getPersonalizedHandRaiseMargin(profile = createDefaultCalibrationProfile()) {
  if (!(profile.calibratedActions || []).includes('handsRaised')
    || !Number.isFinite(profile.handRaiseMargin)) return HANDS_RAISED_BOOST.raiseMargin;
  return clamp(
    profile.handRaiseMargin * RACING_CALIBRATION.handAdaptRatio,
    Math.max(HANDS_RAISED_BOOST.raiseMargin, RACING_CALIBRATION.minHandRaiseMargin),
    RACING_CALIBRATION.maxHandRaiseMargin,
  );
}

export class PersonalizedCalibrationSession {
  constructor(config = RACING_CALIBRATION) {
    this.config = config;
    this.profile = createDefaultCalibrationProfile();
    this.resetForNewUser();
  }

  start(now = performance.now()) {
    this.profile = createDefaultCalibrationProfile();
    this.stageIndex = 0;
    this.status = 'calibrating';
    this.skippedStages = [];
    this.qualityScores = [];
    this._beginStage(now);
    return this.snapshot();
  }

  resetForNewUser(now = performance.now()) {
    this.profile = createDefaultCalibrationProfile();
    this.stageIndex = 0;
    this.status = 'idle';
    this.skippedStages = [];
    this.qualityScores = [];
    this.stageStartedAt = now;
    this.stageProgress = 0;
    this.stageSamples = [];
    this.ratioSamples = [];
    this.holdSince = null;
    this.stepCaptured = { left: false, right: false };
    this.stepActiveSide = null;
    this.stepPeaks = { left: 0, right: 0 };
    this.message = '尚未进行个性化校准';
    return this.snapshot();
  }

  restoreDefaults(now = performance.now()) {
    this.profile = createDefaultCalibrationProfile();
    this.status = 'ready';
    this.stageIndex = CALIBRATION_STAGES.length;
    this.skippedStages = CALIBRATION_STAGES.map((stage) => stage.key);
    this.qualityScores = [];
    this.stageStartedAt = now;
    this.stageProgress = 1;
    this.message = '已恢复安全默认参数';
    return this.snapshot();
  }

  retryStage(now = performance.now()) {
    if (this.status === 'ready' || this.status === 'idle') return this.snapshot();
    this.status = 'calibrating';
    this._beginStage(now);
    return this.snapshot();
  }

  skipStage(now = performance.now()) {
    if (!['calibrating', 'stage-timeout'].includes(this.status)) return this.snapshot();
    const stage = CALIBRATION_STAGES[this.stageIndex];
    if (stage && !this.skippedStages.includes(stage.key)) this.skippedStages.push(stage.key);
    this._advance(now);
    return this.snapshot();
  }

  fail(message = '校准中断，请重试或使用安全默认参数') {
    this.status = 'failed';
    this.message = message;
    this.stageProgress = 0;
    return this.snapshot();
  }

  update(frame, now = performance.now()) {
    if (this.status !== 'calibrating') return this.snapshot();
    const timeoutMs = this.currentStageKey === 'steps' ? this.config.stepTimeoutMs : this.config.timeoutMs;
    if (now - this.stageStartedAt >= timeoutMs) {
      this.status = 'stage-timeout';
      this.message = `${this.currentStage.label}未完成，可以重试或跳过此步骤。`;
      return this.snapshot();
    }

    switch (this.currentStageKey) {
      case 'neutral': this._updateNeutral(frame, now); break;
      case 'leftTilt': this._updateTilt(frame, now, -1); break;
      case 'rightTilt': this._updateTilt(frame, now, 1); break;
      case 'steps': this._updateSteps(frame, now); break;
      case 'hands': this._updateHands(frame, now); break;
      default: break;
    }
    return this.snapshot();
  }

  get currentStage() {
    return CALIBRATION_STAGES[this.stageIndex] || CALIBRATION_STAGES.at(-1);
  }

  get currentStageKey() {
    return CALIBRATION_STAGES[this.stageIndex]?.key || 'complete';
  }

  snapshot() {
    const stage = CALIBRATION_STAGES[this.stageIndex];
    const overallProgress = this.status === 'ready'
      ? 1 : clamp((this.stageIndex + this.stageProgress) / CALIBRATION_STAGES.length, 0, 1);
    return {
      status: this.status,
      stage: stage?.key || 'complete',
      stageLabel: stage?.label || '校准完成',
      stageIndex: Math.min(this.stageIndex, CALIBRATION_STAGES.length),
      stageCount: CALIBRATION_STAGES.length,
      progress: this.stageProgress,
      overallProgress,
      prompt: this.message,
      canRetry: ['calibrating', 'stage-timeout', 'failed'].includes(this.status),
      canSkip: ['calibrating', 'stage-timeout'].includes(this.status),
      skippedStages: [...this.skippedStages],
      complete: this.status === 'ready' && this.skippedStages.length === 0,
      profile: this._profileSnapshot(),
    };
  }

  _beginStage(now) {
    this.stageStartedAt = now;
    this.stageProgress = 0;
    this.stageSamples = [];
    this.ratioSamples = [];
    this.holdSince = null;
    this.stepCaptured = { left: false, right: false };
    this.stepActiveSide = null;
    this.stepPeaks = { left: 0, right: 0 };
    this.message = this.currentStage.prompt;
  }

  _advance(now) {
    this.stageIndex += 1;
    if (this.stageIndex >= CALIBRATION_STAGES.length) {
      this.status = 'ready';
      this.stageProgress = 1;
      this.profile.calibrationConfidence = this.qualityScores.length
        ? clamp(mean(this.qualityScores) * (this.qualityScores.length / CALIBRATION_STAGES.length), 0, 1)
        : 0;
      this.message = this.skippedStages.length
        ? '校准完成，跳过的动作将继续使用安全默认参数。'
        : '个性化校准完成。';
      return;
    }
    this.status = 'calibrating';
    this._beginStage(now);
  }

  _updateNeutral(frame, now) {
    if (!frame.tracking || !frame.torso?.valid) {
      this._resetHold('请自然站立，并保持肩部和髋部清晰可见。');
      return;
    }
    this.stageSamples.push(frame.torso.angleDeg);
    if (frame.bodyProportions) this.ratioSamples.push(frame.bodyProportions);
    if (this.holdSince == null) this.holdSince = now;
    const sway = stdDev(this.stageSamples);
    if (this.stageSamples.length >= 5 && sway > this.config.maxAngleStdDevDeg) {
      this.stageSamples = [frame.torso.angleDeg];
      this.ratioSamples = frame.bodyProportions ? [frame.bodyProportions] : [];
      this.holdSince = now;
      this.stageProgress = 0;
      this.message = '请放松站直，暂时不要侧倾。';
      return;
    }
    this.stageProgress = clamp((now - this.holdSince) / this.config.durationMs, 0, 1);
    this.message = `自然站立保持中 ${Math.round(this.stageProgress * 100)}%`;
    if (this.stageProgress >= 1 && this.stageSamples.length >= this.config.minSamples) {
      this.profile.neutralTilt = mean(this.stageSamples);
      this.profile.naturalSway = sway;
      this.profile.bodyProportions = this._averageRatios();
      this._markCalibrated('neutralTilt');
      this.qualityScores.push(clamp(1 - sway / this.config.maxAngleStdDevDeg, 0, 1));
      this._advance(now);
    }
  }

  _updateTilt(frame, now, direction) {
    if (!frame.tracking || !frame.torso?.valid) {
      this._resetHold('请保持肩部和髋部清晰可见。');
      return;
    }
    const delta = frame.torso.angleDeg - this.profile.neutralTilt;
    if (Math.sign(delta) !== direction || Math.abs(delta) < this.config.tiltMinCaptureDeg) {
      this._resetHold(direction < 0 ? '请缓慢向左倾斜并保持。' : '请缓慢向右倾斜并保持。');
      return;
    }
    this.stageSamples.push(delta);
    if (this.holdSince == null) this.holdSince = now;
    const variation = stdDev(this.stageSamples);
    if (this.stageSamples.length >= 4 && variation > this.config.tiltMaxStdDevDeg) {
      this.stageSamples = [delta];
      this.holdSince = now;
      this.stageProgress = 0;
      this.message = '找到舒适倾斜位置后，请短暂保持。';
      return;
    }
    this.stageProgress = clamp((now - this.holdSince) / this.config.tiltHoldMs, 0, 1);
    this.message = `${direction < 0 ? '左倾' : '右倾'}保持中 ${Math.round(this.stageProgress * 100)}%`;
    if (this.stageProgress >= 1 && this.stageSamples.length >= this.config.tiltMinSamples) {
      const comfortable = mean(this.stageSamples);
      if (direction < 0) this.profile.maxComfortableLeftTilt = comfortable;
      else this.profile.maxComfortableRightTilt = comfortable;
      this._markCalibrated(direction < 0 ? 'leftTilt' : 'rightTilt');
      this.qualityScores.push(clamp(Math.abs(comfortable) / CITY_STEERING.fullSteerDeg, 0, 1));
      this._advance(now);
    }
  }

  _updateSteps(frame, now) {
    if (!frame.lowerBodyReady || !frame.step?.valid) {
      this.message = '未检测到双膝，可调整站位后重试，或跳过并使用原有安全踏步阈值。';
      this.stageProgress = (Number(this.stepCaptured.left) + Number(this.stepCaptured.right)) / 2;
      return;
    }
    const score = frame.step.liftScore;
    if (Math.abs(score) <= STEP_DETECTION.releaseThreshold && this.stepActiveSide) {
      const completedSide = this.stepActiveSide;
      this.stepCaptured[completedSide] = true;
      if (completedSide === 'left') this.profile.leftStepAmplitude = this.stepPeaks.left;
      else this.profile.rightStepAmplitude = this.stepPeaks.right;
      this.stepActiveSide = null;
    }
    const side = score >= this.config.minStepAmplitude
      ? 'left' : (score <= -this.config.minStepAmplitude ? 'right' : null);
    if (side && (this.stepActiveSide == null || side === this.stepActiveSide)) {
      this.stepActiveSide = side;
      this.stepPeaks[side] = Math.max(this.stepPeaks[side], Math.abs(score));
    }
    this.stageProgress = (Number(this.stepCaptured.left) + Number(this.stepCaptured.right)) / 2;
    if (this.stepActiveSide) this.message = `请放下${this.stepActiveSide === 'left' ? '左' : '右'}腿，回到自然站姿。`;
    else if (!this.stepCaptured.left) this.message = '请抬起左腿踏一步，然后放回。';
    else if (!this.stepCaptured.right) this.message = '左腿已记录，请抬起右腿踏一步。';
    if (this.stepCaptured.left && this.stepCaptured.right) {
      this._markCalibrated('leftStep');
      this._markCalibrated('rightStep');
      const amplitude = Math.min(this.profile.leftStepAmplitude, this.profile.rightStepAmplitude);
      this.qualityScores.push(clamp(amplitude / (STEP_DETECTION.raiseThreshold * 1.5), 0, 1));
      this._advance(now);
    }
  }

  _updateHands(frame, now) {
    if (!frame.upperBodyReady || !frame.hands?.valid) {
      this._resetHold('请确保双肩和双手腕完整进入画面。');
      return;
    }
    const margin = frame.hands.raiseMargin;
    if (margin < this.config.handMinCaptureMargin) {
      this._resetHold('请将双手举过肩膀并保持。');
      return;
    }
    this.stageSamples.push(margin);
    if (this.holdSince == null) this.holdSince = now;
    const variation = stdDev(this.stageSamples);
    if (this.stageSamples.length >= 4 && variation > this.config.handMaxStdDev) {
      this.stageSamples = [margin];
      this.holdSince = now;
      this.stageProgress = 0;
      return;
    }
    this.stageProgress = clamp((now - this.holdSince) / this.config.handHoldMs, 0, 1);
    this.message = `双手保持中 ${Math.round(this.stageProgress * 100)}%`;
    if (this.stageProgress >= 1 && this.stageSamples.length >= this.config.handMinSamples) {
      this.profile.handRaiseMargin = mean(this.stageSamples);
      this._markCalibrated('handsRaised');
      this.qualityScores.push(clamp(this.profile.handRaiseMargin / 0.12, 0, 1));
      this._advance(now);
    }
  }

  _resetHold(message) {
    this.holdSince = null;
    this.stageSamples = [];
    this.stageProgress = 0;
    this.message = message;
  }

  _markCalibrated(action) {
    if (!this.profile.calibratedActions.includes(action)) this.profile.calibratedActions.push(action);
  }

  _averageRatios() {
    const averageKey = (key) => {
      const values = this.ratioSamples.map((sample) => sample[key]).filter(Number.isFinite);
      return values.length ? mean(values) : null;
    };
    return {
      torsoHeight: averageKey('torsoHeight'),
      shoulderWidth: averageKey('shoulderWidth'),
      hipWidth: averageKey('hipWidth'),
    };
  }

  _profileSnapshot() {
    return {
      ...this.profile,
      calibratedActions: [...this.profile.calibratedActions],
      bodyProportions: { ...this.profile.bodyProportions },
    };
  }
}

