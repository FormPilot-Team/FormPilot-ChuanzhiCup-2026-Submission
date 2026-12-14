import { POSE_TEST_LOGGING } from './config.js';

const LOG_FIELDS = Object.freeze([
  'timestamp', 'inputSource', 'tracking', 'confidence', 'steer', 'stepCount', 'stepRate',
  'handsRaised', 'boostEventId', 'upperBodyReady', 'fullBodyReady', 'calibrationState', 'warning',
  'actionParametersVersion',
]);

const finite = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

export class PoseActionLogger {
  constructor(config = POSE_TEST_LOGGING) {
    this.config = config;
    this.enabled = !!config.enabled;
    this.reset();
  }

  configure({ enabled = this.enabled } = {}) {
    this.enabled = !!enabled;
    return this.enabled;
  }

  reset(metadata = {}) {
    this.startedAtMs = null;
    this.baseStepCount = null;
    this.baseBoostEventId = null;
    this.metadata = { ...metadata };
    this.entries = [];
  }

  record(controls, context = {}) {
    if (!this.enabled || !controls) return null;
    const nowMs = finite(context.nowMs, typeof performance !== 'undefined' ? performance.now() : 0);
    if (this.startedAtMs == null) this.startedAtMs = nowMs;
    const hasVideoTime = context.videoTime !== null && context.videoTime !== undefined
      && Number.isFinite(Number(context.videoTime));
    const videoTime = hasVideoTime ? Number(context.videoTime) : null;
    const timestamp = videoTime != null && videoTime >= 0
      ? videoTime : Math.max(0, (nowMs - this.startedAtMs) / 1000);
    const rawStepCount = Math.max(0, Math.trunc(finite(controls.stepCount)));
    const rawBoostEventId = Math.max(0, Math.trunc(finite(controls.boostEventId)));
    if (this.baseStepCount == null || rawStepCount < this.baseStepCount) this.baseStepCount = rawStepCount;
    if (this.baseBoostEventId == null || rawBoostEventId < this.baseBoostEventId) {
      this.baseBoostEventId = rawBoostEventId;
    }
    const entry = {
      timestamp: Number(timestamp.toFixed(4)),
      inputSource: context.inputSource || 'none',
      tracking: !!controls.tracking,
      confidence: finite(controls.confidence),
      steer: finite(controls.steer),
      stepCount: rawStepCount - this.baseStepCount,
      stepRate: Math.max(0, finite(controls.stepRate)),
      handsRaised: !!controls.handsRaised,
      boostEventId: rawBoostEventId - this.baseBoostEventId,
      upperBodyReady: !!controls.upperBodyReady,
      fullBodyReady: !!controls.fullBodyReady,
      calibrationState: controls.calibration?.status || 'idle',
      warning: controls.warning || null,
      actionParametersVersion: this.config.actionParametersVersion,
    };
    this.entries.push(entry);
    if (this.entries.length > this.config.maxEntries) {
      this.entries.splice(0, this.entries.length - this.config.maxEntries);
    }
    return entry;
  }

  snapshot() {
    return {
      schemaVersion: this.config.schemaVersion,
      actionParametersVersion: this.config.actionParametersVersion,
      metadata: { ...this.metadata },
      entries: this.entries.map((entry) => ({ ...entry })),
    };
  }

  toJSON() {
    return JSON.stringify(this.snapshot(), null, 2);
  }

  toCSV() {
    const escape = (value) => {
      if (value == null) return '';
      const text = String(value);
      return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    };
    return [
      LOG_FIELDS.join(','),
      ...this.entries.map((entry) => LOG_FIELDS.map((field) => escape(entry[field])).join(',')),
    ].join('\n');
  }
}

export { LOG_FIELDS };

