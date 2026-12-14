import {
  CITY_STEERING,
  POSE_QUALITY,
  RACING_CALIBRATION,
  STEP_DETECTION,
} from './config.js';

export const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));
const mean = (values) => values.length
  ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function robustMean(values, trimRatio = 0.1) {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!finite.length) return null;
  const trim = finite.length >= 10 ? Math.floor(finite.length * trimRatio) : 0;
  const selected = finite.slice(trim, finite.length - trim || undefined);
  return mean(selected);
}

export function calculateTrackingQuality({ validLandmarkRatio, averageVisibility, continuity }) {
  const valid = clamp01(validLandmarkRatio);
  const visibility = clamp01(averageVisibility);
  const continuous = clamp01(continuity);
  return {
    status: 'ok',
    score: clamp01(valid * 0.4 + visibility * 0.35 + continuous * 0.25),
    validLandmarkRatio: valid,
    averageVisibility: visibility,
    continuity: continuous,
  };
}

const steerDirection = (steer, threshold) => {
  if (steer <= -threshold) return -1;
  if (steer >= threshold) return 1;
  return 0;
};

export function calculateSteeringStability(samples, config = POSE_QUALITY) {
  const values = samples.map((sample) => Number(sample?.steer ?? sample)).filter(Number.isFinite);
  if (values.length < config.minSteeringSamples) {
    return { status: 'insufficient_data', score: null, samples: values.length };
  }
  const withinDirectionChanges = [];
  const neutralOffsets = [];
  for (let index = 0; index < values.length; index += 1) {
    const direction = steerDirection(values[index], config.steeringDirectionThreshold);
    if (direction === 0) neutralOffsets.push(Math.abs(values[index]));
    if (index === 0) continue;
    const previousDirection = steerDirection(values[index - 1], config.steeringDirectionThreshold);
    if (direction === previousDirection) withinDirectionChanges.push(Math.abs(values[index] - values[index - 1]));
  }
  const noise = robustMean(withinDirectionChanges) ?? 0;
  const neutralOffset = robustMean(neutralOffsets) ?? 0;
  const noisePenalty = noise / Math.max(0.001, config.steeringNoiseScale);
  const offsetPenalty = neutralOffset / Math.max(0.001, config.steeringNeutralMaxAbs * 2);
  return {
    status: 'ok',
    score: clamp01(1 - noisePenalty * 0.7 - offsetPenalty * 0.3),
    samples: values.length,
    averageWithinDirectionChange: noise,
    averageNeutralOffset: neutralOffset,
  };
}

export function normalizeMovementAmplitude({ torsoAngleDeg, stepLiftScore, calibrationProfile }) {
  const profile = calibrationProfile || {};
  const calibrated = new Set(profile.calibratedActions || []);
  const neutral = calibrated.has('neutralTilt') && Number.isFinite(profile.neutralTilt)
    ? profile.neutralTilt : 0;
  const tiltDelta = Number(torsoAngleDeg) - neutral;
  const tiltRange = tiltDelta < 0
    ? (calibrated.has('leftTilt') ? Math.abs(profile.maxComfortableLeftTilt) : CITY_STEERING.fullSteerDeg)
    : (calibrated.has('rightTilt') ? Math.abs(profile.maxComfortableRightTilt) : CITY_STEERING.fullSteerDeg);
  const stepSide = Number(stepLiftScore) < 0 ? 'right' : 'left';
  const stepRange = stepSide === 'left'
    ? (calibrated.has('leftStep') ? profile.leftStepAmplitude : STEP_DETECTION.raiseThreshold)
    : (calibrated.has('rightStep') ? profile.rightStepAmplitude : STEP_DETECTION.raiseThreshold);
  const tilt = clamp01(Math.abs(tiltDelta) / Math.max(
    RACING_CALIBRATION.minSteerRangeDeg,
    Number(tiltRange) || CITY_STEERING.fullSteerDeg,
  ));
  const step = clamp01(Math.abs(Number(stepLiftScore) || 0) / Math.max(
    STEP_DETECTION.raiseThreshold,
    Number(stepRange) || STEP_DETECTION.raiseThreshold,
  ));
  return { status: 'ok', score: Math.max(tilt, step), tilt, step };
}

export function calculateRhythmConsistency(stepTimesMs, config = POSE_QUALITY) {
  const times = stepTimesMs.filter(Number.isFinite).sort((a, b) => a - b);
  if (times.length < config.rhythmMinSteps) {
    return { status: 'insufficient_data', score: null, stepCount: times.length };
  }
  const intervals = times.slice(1).map((time, index) => time - times[index]).filter((value) => value > 0);
  const average = mean(intervals);
  const variance = mean(intervals.map((value) => (value - average) ** 2));
  const coefficientOfVariation = Math.sqrt(variance) / Math.max(1, average);
  return {
    status: 'ok',
    score: clamp01(1 - coefficientOfVariation / config.rhythmMaxIntervalCv),
    stepCount: times.length,
    averageIntervalMs: average,
    coefficientOfVariation,
  };
}

export function calculateLeftRightBalance(stepEvents, config = POSE_QUALITY) {
  const left = stepEvents.filter((event) => event.side === 'left' && Number.isFinite(event.amplitude));
  const right = stepEvents.filter((event) => event.side === 'right' && Number.isFinite(event.amplitude));
  if (left.length < config.balanceMinStepsPerSide || right.length < config.balanceMinStepsPerSide) {
    return {
      status: 'insufficient_data', score: null,
      leftCount: left.length, rightCount: right.length,
    };
  }
  const leftAmplitude = robustMean(left.map((event) => event.amplitude));
  const rightAmplitude = robustMean(right.map((event) => event.amplitude));
  const amplitudeBalance = 1 - Math.abs(leftAmplitude - rightAmplitude)
    / Math.max(leftAmplitude, rightAmplitude, Number.EPSILON);
  const countBalance = 1 - Math.abs(left.length - right.length) / (left.length + right.length);
  return {
    status: 'ok',
    score: clamp01(amplitudeBalance * 0.7 + countBalance * 0.3),
    amplitudeBalance: clamp01(amplitudeBalance),
    countBalance: clamp01(countBalance),
    leftAverageAmplitude: leftAmplitude,
    rightAverageAmplitude: rightAmplitude,
    leftCount: left.length,
    rightCount: right.length,
  };
}

export function calculateDataQuality({ validTrackingRatio, sampleCount }, config = POSE_QUALITY) {
  const ratio = clamp01(validTrackingRatio);
  if (sampleCount < config.minimumSessionSamples || ratio < config.insufficientTrackingRatio) {
    return { status: 'insufficient_data', score: ratio, label: '数据不足' };
  }
  if (ratio < config.goodTrackingRatio) return { status: 'limited', score: ratio, label: '数据有限' };
  return { status: 'good', score: ratio, label: '数据充足' };
}

export function createPoseQualityFeedback(summary) {
  const feedback = [];
  if (summary.dataQuality.status === 'insufficient_data') {
    feedback.push('有效追踪时间不足，本次报告仅供参考。');
  }
  if (summary.rhythmConsistency.status === 'ok') {
    feedback.push(summary.rhythmConsistency.score >= 0.75
      ? '本次踏步节奏较稳定。' : '本次踏步节奏有一定变化。');
  }
  if (summary.leftRightBalance.status === 'ok') {
    feedback.push(summary.leftRightBalance.score >= 0.8
      ? '左右踏步幅度和次数较接近。' : '左右踏步幅度存在一定差异。');
  }
  if (summary.averageSteeringStability != null) {
    feedback.push(summary.averageSteeringStability >= 0.75
      ? '转向动作整体平稳。' : '转向过程中出现了一些小幅波动。');
  }
  const kneeWarning = summary.repeatedWarnings.some((item) => /膝|髋|下半身/.test(item.message));
  if (kneeWarning) feedback.push('建议下次后退半步，确保膝盖进入画面。');
  else if (summary.validTrackingRatio < 0.8) feedback.push('本次有较多时间未完整识别身体关键部位。');
  if (!feedback.length) feedback.push('本次动作表现数据已记录，可在详细指标中查看。');
  return feedback.slice(0, 5);
}

export function buildPoseQualityDisplayMetrics(summary) {
  const percent = (metric) => metric?.status === 'ok' && metric.score != null
    ? `${Math.round(metric.score * 100)}%` : '数据不足';
  return [
    { label: '有效追踪', value: `${Math.round(summary.validTrackingRatio * 100)}%`, pct: summary.validTrackingRatio * 100 },
    { label: '完成踏步', value: `${summary.totalSteps} 次`, pct: Math.min(100, summary.totalSteps * 4) },
    { label: '转向平稳', value: summary.averageSteeringStability == null
      ? '数据不足' : `${Math.round(summary.averageSteeringStability * 100)}%`, pct: (summary.averageSteeringStability || 0) * 100 },
    { label: '踏步节奏', value: percent(summary.rhythmConsistency), pct: (summary.rhythmConsistency.score || 0) * 100 },
    { label: '左右协调', value: percent(summary.leftRightBalance), pct: (summary.leftRightBalance.score || 0) * 100 },
  ];
}

export class PoseQualitySession {
  constructor(config = POSE_QUALITY) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.active = false;
    this.measureResponsiveness = false;
    this.startedAtMs = null;
    this.lastAtMs = null;
    this.sampledDurationMs = 0;
    this.trackedDurationMs = 0;
    this.sampleCount = 0;
    this.trackingWindow = [];
    this.steerSamples = [];
    this.amplitudeSamples = [];
    this.stepRateSamples = [];
    this.stepTimes = [];
    this.stepEvents = [];
    this.previousStepCount = null;
    this.baseStepCount = null;
    this.previousBoostEventId = null;
    this.baseBoostEventId = null;
    this.boostTriggerCount = 0;
    this.trackingLostCount = 0;
    this.previousTracking = null;
    this.warningCounts = new Map();
    this.responsivenessSamples = [];
    this.pendingSteering = null;
    this.steeringResponseArmed = true;
    this.pendingStep = null;
    this.pendingBoost = null;
    this.realtime = this._emptyRealtime();
  }

  start(nowMs = performance.now(), options = {}) {
    this.reset();
    this.active = true;
    this.startedAtMs = nowMs;
    this.lastAtMs = nowMs;
    this.measureResponsiveness = !!options.measureResponsiveness;
    return this.realtime;
  }

  update(controls, nowMs = performance.now()) {
    if (!this.active || !controls) return this.realtime;
    const deltaMs = Math.max(0, Math.min(this.config.maxSampleGapMs, nowMs - this.lastAtMs));
    this.lastAtMs = nowMs;
    this.sampleCount += 1;
    this.sampledDurationMs += deltaMs;
    if (controls.tracking) this.trackedDurationMs += deltaMs;
    if (this.previousTracking === true && !controls.tracking) this.trackingLostCount += 1;
    this.previousTracking = !!controls.tracking;

    this.trackingWindow.push(Number(!!controls.tracking));
    this.trackingWindow = this.trackingWindow.slice(-this.config.trackingWindowSamples);
    const continuity = mean(this.trackingWindow) ?? 0;
    const trackingQuality = calculateTrackingQuality({
      validLandmarkRatio: controls.validLandmarkRatio,
      averageVisibility: controls.averageVisibility,
      continuity,
    });

    const amplitude = normalizeMovementAmplitude({
      torsoAngleDeg: controls.torsoAngleDeg,
      stepLiftScore: controls.stepLiftScore,
      calibrationProfile: controls.calibration?.profile,
    });
    if (controls.tracking && trackingQuality.score >= this.config.insufficientTrackingRatio) {
      this.steerSamples.push({ steer: controls.steer, at: nowMs });
      this.steerSamples = this.steerSamples.slice(-3600);
      if (amplitude.score >= this.config.activeAmplitudeThreshold) this.amplitudeSamples.push(amplitude.score);
      if (controls.lowerBodyReady) this.stepRateSamples.push(Number(controls.stepRate) || 0);
    }

    if (this.measureResponsiveness) this._collectResponsiveness(controls, amplitude, nowMs);
    this._collectStepEvents(controls, nowMs);
    this._collectBoostEvents(controls);
    this._collectWarnings(controls.warning);

    const steeringStability = calculateSteeringStability(
      this.steerSamples.slice(-this.config.steeringWindowSamples), this.config,
    );
    const rhythmConsistency = calculateRhythmConsistency(this.stepTimes, this.config);
    const leftRightBalance = calculateLeftRightBalance(this.stepEvents, this.config);
    const responsiveness = this._responsivenessMetric();
    this.realtime = {
      trackingQuality,
      steeringStability,
      movementAmplitude: controls.tracking
        ? { ...amplitude, confidence: trackingQuality.score }
        : { status: 'insufficient_data', score: null, tilt: null, step: null, confidence: 0 },
      rhythmConsistency,
      leftRightBalance,
      controlResponsiveness: responsiveness,
    };
    return this.realtime;
  }

  finish(nowMs = performance.now()) {
    const duration = this.startedAtMs == null ? 0 : Math.max(0, (nowMs - this.startedAtMs) / 1000);
    const validTrackingRatio = this.sampledDurationMs
      ? this.trackedDurationMs / this.sampledDurationMs : 0;
    const steering = calculateSteeringStability(this.steerSamples, this.config);
    const rhythmConsistency = calculateRhythmConsistency(this.stepTimes, this.config);
    const leftRightBalance = calculateLeftRightBalance(this.stepEvents, this.config);
    const repeatedWarnings = [...this.warningCounts.entries()]
      .filter(([, count]) => count >= this.config.warningRepeatMinimum)
      .sort((a, b) => b[1] - a[1])
      .slice(0, this.config.summaryWarningLimit)
      .map(([message, count]) => ({ message, count }));
    const summary = {
      duration,
      validTrackingRatio: clamp01(validTrackingRatio),
      averageStepRate: robustMean(this.stepRateSamples) ?? 0,
      totalSteps: Math.max(0, (this.previousStepCount ?? 0) - (this.baseStepCount ?? 0)),
      averageSteeringStability: steering.status === 'ok' ? steering.score : null,
      averageMovementAmplitude: robustMean(this.amplitudeSamples),
      rhythmConsistency,
      leftRightBalance,
      boostTriggerCount: this.boostTriggerCount,
      trackingLostCount: this.trackingLostCount,
      repeatedWarnings,
      dataQuality: calculateDataQuality({ validTrackingRatio, sampleCount: this.sampleCount }, this.config),
      controlResponsiveness: this._responsivenessMetric(),
    };
    summary.feedback = createPoseQualityFeedback(summary);
    this.active = false;
    return summary;
  }

  snapshot() {
    return { ...this.realtime };
  }

  _collectStepEvents(controls, nowMs) {
    const current = Math.max(0, Math.trunc(Number(controls.stepCount) || 0));
    if (this.previousStepCount == null || current < this.previousStepCount) {
      this.previousStepCount = current;
      if (this.baseStepCount == null || current < this.baseStepCount) this.baseStepCount = current;
      return;
    }
    const increase = current - this.previousStepCount;
    for (let index = 0; index < increase; index += 1) {
      this.stepTimes.push(nowMs);
      this.stepEvents.push({
        at: nowMs,
        side: controls.lastStepSide,
        amplitude: Number(controls.lastStepAmplitude),
      });
    }
    this.previousStepCount = current;
  }

  _collectBoostEvents(controls) {
    const current = Math.max(0, Math.trunc(Number(controls.boostEventId) || 0));
    if (this.previousBoostEventId == null || current < this.previousBoostEventId) {
      this.previousBoostEventId = current;
      this.baseBoostEventId = current;
      return;
    }
    this.boostTriggerCount += Math.max(0, current - this.previousBoostEventId);
    this.previousBoostEventId = current;
  }

  _collectWarnings(warning) {
    if (!warning) return;
    this.warningCounts.set(warning, (this.warningCounts.get(warning) || 0) + 1);
  }

  _collectResponsiveness(controls, amplitude, nowMs) {
    const tiltDirection = Math.sign((Number(controls.torsoAngleDeg) || 0)
      - (Number(controls.calibration?.profile?.neutralTilt) || 0));
    if (amplitude.tilt >= this.config.responsivenessActionThreshold
      && tiltDirection && this.steeringResponseArmed) {
      if (!this.pendingSteering || this.pendingSteering.direction !== tiltDirection) {
        this.pendingSteering = { at: nowMs, direction: tiltDirection };
      }
      if (Math.abs(Number(controls.steer) || 0) >= this.config.responsivenessControlThreshold
        && Math.sign(controls.steer) === this.pendingSteering.direction) {
        this.responsivenessSamples.push({ action: 'steering', delayMs: nowMs - this.pendingSteering.at });
        this.pendingSteering = null;
        this.steeringResponseArmed = false;
      }
    } else if (amplitude.tilt < this.config.activeAmplitudeThreshold) {
      this.pendingSteering = null;
      this.steeringResponseArmed = true;
    }

    if (amplitude.step >= this.config.responsivenessActionThreshold && !this.pendingStep) {
      this.pendingStep = { at: nowMs, count: Number(controls.stepCount) || 0 };
    }
    if (this.pendingStep && Number(controls.stepCount) > this.pendingStep.count) {
      this.responsivenessSamples.push({ action: 'stepping', delayMs: nowMs - this.pendingStep.at });
      this.pendingStep = null;
    } else if (amplitude.step < this.config.activeAmplitudeThreshold) this.pendingStep = null;

    if (controls.handsRaised && !this.pendingBoost) {
      this.pendingBoost = { at: nowMs, eventId: Number(controls.boostEventId) || 0 };
    }
    if (this.pendingBoost && Number(controls.boostEventId) > this.pendingBoost.eventId) {
      this.responsivenessSamples.push({ action: 'boost', delayMs: nowMs - this.pendingBoost.at });
      this.pendingBoost = null;
    } else if (!controls.handsRaised) this.pendingBoost = null;
  }

  _responsivenessMetric() {
    if (!this.measureResponsiveness || !this.responsivenessSamples.length) {
      return { status: 'insufficient_data', averageMs: null, samples: 0 };
    }
    return {
      status: 'ok',
      averageMs: robustMean(this.responsivenessSamples.map((sample) => sample.delayMs)),
      samples: this.responsivenessSamples.length,
    };
  }

  _emptyRealtime() {
    return {
      trackingQuality: { status: 'insufficient_data', score: null },
      steeringStability: { status: 'insufficient_data', score: null, samples: 0 },
      movementAmplitude: { status: 'insufficient_data', score: null },
      rhythmConsistency: { status: 'insufficient_data', score: null, stepCount: 0 },
      leftRightBalance: { status: 'insufficient_data', score: null, leftCount: 0, rightCount: 0 },
      controlResponsiveness: { status: 'insufficient_data', averageMs: null, samples: 0 },
    };
  }
}

export function mergePoseQualityIntoReport(report, summary) {
  return {
    ...report,
    subtitle: '本次赛道动作表现总结',
    badge: '动作表现记录',
    metrics: buildPoseQualityDisplayMetrics(summary),
    advice: summary.feedback,
    poseQuality: summary,
  };
}

