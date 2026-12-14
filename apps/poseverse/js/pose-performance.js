import { POSE_PERFORMANCE } from './config.js';

function finiteNonNegative(value, fallback = 0) {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function percentile(values, ratio) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
}

function rate(timestamps, windowMs, now) {
  if (timestamps.length < 2) return 0;
  const span = Math.max(1, Math.min(windowMs, now - timestamps[0]));
  return (timestamps.length - 1) * 1000 / span;
}

export class PosePerformanceTelemetry {
  constructor(config = POSE_PERFORMANCE) {
    this.config = config;
    this.enabled = false;
    this.detailEnabled = false;
    this.reset('none', 0);
  }

  configure(enabled, detailEnabled = enabled) {
    this.enabled = !!enabled;
    this.detailEnabled = this.enabled && !!detailEnabled;
    if (!this.enabled) this.reset('none', performance.now());
    return this.enabled;
  }

  setDetailEnabled(enabled) {
    this.detailEnabled = this.enabled && !!enabled;
  }

  reset(inputSource = 'none', now = performance.now(), { preserveSession = false } = {}) {
    const restartSession = !preserveSession && !!this.sessionActive;
    this.inputSource = inputSource;
    this.cameraFrames = [];
    this.inferenceFrames = [];
    this.renderFrames = [];
    this.controlFrames = [];
    this.inferenceSamples = [];
    this.latencySamples = [];
    this.droppedPoseFrames = 0;
    this.lastInferenceAt = -Infinity;
    this.level = 'normal';
    this.levelSince = now;
    this.levelCandidate = null;
    this.levelCandidateSince = null;
    this.performanceWarning = null;
    this.lastLevelEvaluationAt = -Infinity;
    this.sourceTrackingLostCount = 0;
    this.sourceLastTracking = false;
    this.sourceHasTracked = false;
    if (!preserveSession) {
      this._resetSession();
      if (restartSession && this.enabled) {
        this.sessionActive = true;
        this.sessionStartedAt = now;
        this.sessionLastAt = now;
      }
    }
  }

  _resetSession() {
    this.sessionActive = false;
    this.sessionPaused = false;
    this.sessionStartedAt = null;
    this.sessionLastAt = null;
    this.sessionActiveMs = 0;
    this.sessionInferenceDurations = [];
    this.sessionLatencies = [];
    this.sessionInferenceCount = 0;
    this.sessionTrackingBuckets = new Map();
    this.sessionTrackingLostCount = 0;
    this.sessionLastTracking = false;
    this.sessionHasTracked = false;
    this.sessionDegraded = false;
  }

  startSession(now = performance.now()) {
    this._resetSession();
    if (!this.enabled) return this.finishSession(now);
    this.sessionActive = true;
    this.sessionStartedAt = now;
    this.sessionLastAt = now;
    this.sessionDegraded = this.level === 'degraded';
    return this.snapshot(now);
  }

  pause(now = performance.now()) {
    if (!this.enabled) return;
    this._advanceSession(now);
    this.sessionPaused = true;
    this.cameraFrames = [];
    this.inferenceFrames = [];
    this.renderFrames = [];
    this.controlFrames = [];
    this.sourceLastTracking = false;
    this.sourceHasTracked = false;
    this.sessionLastTracking = false;
  }

  resume(now = performance.now()) {
    if (!this.enabled) return;
    this.sessionPaused = false;
    this.sessionLastAt = now;
    this.cameraFrames = [];
    this.inferenceFrames = [];
    this.renderFrames = [];
    this.controlFrames = [];
  }

  recordCameraFrame(now = performance.now()) {
    if (!this.enabled || this.sessionPaused) return;
    this.cameraFrames.push(now);
    this._prune(now);
  }

  recordRenderFrame(now = performance.now()) {
    if (!this.enabled || this.sessionPaused) return;
    this._advanceSession(now);
    this.renderFrames.push(now);
    this._prune(now);
  }

  shouldProcessFrame(now = performance.now()) {
    if (!this.enabled || this.sessionPaused) return !this.sessionPaused;
    const minInterval = this.level === 'degraded' ? this.config.degradedMinInferenceIntervalMs : 0;
    if (now - this.lastInferenceAt < minInterval) {
      this.droppedPoseFrames += 1;
      return false;
    }
    this.lastInferenceAt = now;
    return true;
  }

  recordDroppedFrame() {
    if (this.enabled && !this.sessionPaused) this.droppedPoseFrames += 1;
  }

  recordInference(durationMs, now = performance.now()) {
    if (!this.enabled || this.sessionPaused) return;
    const duration = finiteNonNegative(durationMs);
    this.inferenceFrames.push(now);
    this.inferenceSamples.push({ at: now, value: duration });
    this._advanceSession(now);
    if (this.sessionActive) {
      this.sessionInferenceDurations.push(duration);
      this.sessionInferenceCount += 1;
    }
    this._prune(now);
    this._evaluateLevel(now);
  }

  recordControlUpdate({ tracking, inputStartedAt = null }, now = performance.now()) {
    if (!this.enabled || this.sessionPaused) return;
    this.controlFrames.push(now);
    if (Number.isFinite(inputStartedAt)) {
      const latency = finiteNonNegative(now - inputStartedAt);
      this.latencySamples.push({ at: now, value: latency });
      if (this.sessionActive) this.sessionLatencies.push(latency);
    }
    this._advanceSession(now);
    if (tracking) this.sourceHasTracked = true;
    else if (this.sourceHasTracked && this.sourceLastTracking) this.sourceTrackingLostCount += 1;
    this.sourceLastTracking = !!tracking;
    if (this.sessionActive) {
      const bucket = Math.floor(this.sessionActiveMs / 1000);
      if (tracking) {
        this.sessionTrackingBuckets.set(bucket, (this.sessionTrackingBuckets.get(bucket) || 0) + 1);
        this.sessionHasTracked = true;
      } else if (this.sessionHasTracked && this.sessionLastTracking) {
        this.sessionTrackingLostCount += 1;
      }
      this.sessionLastTracking = !!tracking;
    }
    this._prune(now);
  }

  snapshot(now = performance.now()) {
    if (!this.enabled) return { enabled: false };
    this._prune(now);
    const durations = this.inferenceSamples.map((sample) => sample.value);
    const latencies = this.latencySamples.map((sample) => sample.value);
    return {
      enabled: true,
      inputSource: this.inputSource,
      cameraFps: finiteNonNegative(rate(this.cameraFrames, this.config.windowMs, now)),
      poseInferenceFps: finiteNonNegative(rate(this.inferenceFrames, this.config.windowMs, now)),
      renderFps: finiteNonNegative(rate(this.renderFrames, this.config.windowMs, now)),
      averageInferenceMs: durations.length
        ? finiteNonNegative(durations.reduce((sum, value) => sum + value, 0) / durations.length) : null,
      p95InferenceMs: percentile(durations, 0.95),
      droppedPoseFrames: finiteNonNegative(this.droppedPoseFrames),
      controlUpdateFps: finiteNonNegative(rate(this.controlFrames, this.config.windowMs, now)),
      trackingLostCount: finiteNonNegative(this.sourceTrackingLostCount),
      estimatedControlLatencyMs: latencies.length
        ? finiteNonNegative(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null,
      performanceLevel: this.level,
      performanceDegraded: this.sessionDegraded,
      performanceWarning: this.performanceWarning,
      measurementKinds: {
        estimatedControlLatencyMs: 'estimated',
        cameraFps: 'observed',
        poseInferenceFps: 'observed',
        renderFps: 'observed',
        inferenceMs: 'measured_wall_clock',
      },
    };
  }

  finishSession(now = performance.now()) {
    this._advanceSession(now);
    const activeMs = finiteNonNegative(this.sessionActiveMs);
    const durations = this.sessionInferenceDurations;
    const latencies = this.sessionLatencies;
    const bucketCount = Math.max(0, Math.ceil(activeMs / 1000));
    const trackingRates = Array.from({ length: bucketCount }, (_, index) =>
      this.sessionTrackingBuckets.get(index) || 0);
    const summary = {
      enabled: this.enabled,
      averagePoseFps: activeMs > 0 ? finiteNonNegative(this.sessionInferenceCount * 1000 / activeMs) : 0,
      averageInferenceMs: durations.length
        ? finiteNonNegative(durations.reduce((sum, value) => sum + value, 0) / durations.length) : null,
      p95InferenceMs: percentile(durations, 0.95),
      minimumTrackingFps: trackingRates.length ? Math.min(...trackingRates) : null,
      trackingLostCount: finiteNonNegative(this.sessionTrackingLostCount),
      estimatedControlLatencyMs: latencies.length
        ? finiteNonNegative(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null,
      performanceDegraded: !!this.sessionDegraded,
      activeDurationMs: activeMs,
    };
    this.sessionActive = false;
    return summary;
  }

  _advanceSession(now) {
    if (!this.sessionActive || this.sessionPaused || !Number.isFinite(this.sessionLastAt)) return;
    const delta = Math.max(0, Math.min(this.config.maxSessionGapMs, now - this.sessionLastAt));
    this.sessionActiveMs += delta;
    this.sessionLastAt = now;
  }

  _prune(now) {
    const cutoff = now - this.config.windowMs;
    const pruneTimes = (values) => {
      while (values.length && values[0] < cutoff) values.shift();
    };
    const pruneSamples = (values) => {
      while (values.length && values[0].at < cutoff) values.shift();
    };
    pruneTimes(this.cameraFrames);
    pruneTimes(this.inferenceFrames);
    pruneTimes(this.renderFrames);
    pruneTimes(this.controlFrames);
    pruneSamples(this.inferenceSamples);
    pruneSamples(this.latencySamples);
  }

  _evaluateLevel(now) {
    if (now - this.lastLevelEvaluationAt < this.config.levelEvaluationIntervalMs) return;
    this.lastLevelEvaluationAt = now;
    if (this.inferenceSamples.length < this.config.minimumInferenceSamples) return;
    const p95 = percentile(this.inferenceSamples.map((sample) => sample.value), 0.95) || 0;
    const wantsDegraded = this.level === 'normal' && p95 >= this.config.degradeEnterP95Ms;
    const wantsNormal = this.level === 'degraded' && p95 <= this.config.degradeExitP95Ms;
    const candidate = wantsDegraded ? 'degraded' : (wantsNormal ? 'normal' : null);
    if (!candidate) {
      this.levelCandidate = null;
      this.levelCandidateSince = null;
      return;
    }
    if (this.levelCandidate !== candidate) {
      this.levelCandidate = candidate;
      this.levelCandidateSince = now;
      return;
    }
    const confirmMs = candidate === 'degraded'
      ? this.config.degradeConfirmMs : this.config.recoverConfirmMs;
    if (now - this.levelCandidateSince < confirmMs
      || now - this.levelSince < this.config.minimumLevelDurationMs) return;
    this.level = candidate;
    this.levelSince = now;
    this.levelCandidate = null;
    this.levelCandidateSince = null;
    if (candidate === 'degraded') {
      this.sessionDegraded = true;
      this.performanceWarning = '姿态推理持续偏慢，已降低识别频率以保持画面流畅。';
    } else {
      this.performanceWarning = null;
    }
  }
}

export const posePerformanceMath = { finiteNonNegative, percentile, rate };

