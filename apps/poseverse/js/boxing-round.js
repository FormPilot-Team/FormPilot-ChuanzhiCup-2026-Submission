const DEFAULT_CUES = Object.freeze([
  Object.freeze({ id: 'dodge-left', label: '向左闪避', hint: '膝盖微屈 · 保持呼吸' }),
  Object.freeze({ id: 'jab-left', label: '左直拳', hint: '肩部放松 · 拳峰向前' }),
  Object.freeze({ id: 'guard', label: '高位格挡', hint: '双手护住面部 · 收紧核心' }),
  Object.freeze({ id: 'jab-right', label: '右直拳', hint: '脚下稳定 · 迅速收拳' }),
  Object.freeze({ id: 'dodge-right', label: '向右闪避', hint: '视线保持在对手身上' }),
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class BoxingRound {
  constructor({ durationMs = 120000, cueWindowMs = 2200, cues = DEFAULT_CUES } = {}) {
    this.durationMs = durationMs;
    this.cueWindowMs = cueWindowMs;
    this.cues = cues;
    this.reset();
  }

  reset(now = 0) {
    this.status = 'ready';
    this.startedAt = now;
    this.pausedAt = 0;
    this.pauseOffset = 0;
    this.cueIndex = 0;
    this.cueStartedAt = now;
    this.score = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.stamina = 100;
    this.opponentGuard = 100;
    this.hits = 0;
    this.attempts = 0;
    this.lastInputEventId = 0;
    this.lastResult = null;
    return this.snapshot(now);
  }

  start(now = performance.now()) {
    this.reset(now);
    this.status = 'running';
    this.cueStartedAt = now;
    return this.snapshot(now);
  }

  pause(now = performance.now()) {
    if (this.status !== 'running') return this.snapshot(now);
    this.status = 'paused';
    this.pausedAt = now;
    return this.snapshot(now);
  }

  resume(now = performance.now()) {
    if (this.status !== 'paused') return this.snapshot(now);
    const pausedFor = Math.max(0, now - this.pausedAt);
    this.pauseOffset += pausedFor;
    this.cueStartedAt += pausedFor;
    this.status = 'running';
    return this.snapshot(now);
  }

  update(input = {}, now = performance.now()) {
    if (this.status !== 'running') return this.snapshot(now);
    if (this.remainingMs(now) <= 0 || this.stamina <= 0 || this.opponentGuard <= 0) {
      this.status = 'finished';
      return this.snapshot(now);
    }

    const cue = this.currentCue();
    if (input.eventId > this.lastInputEventId) {
      this.lastInputEventId = input.eventId;
      this.attempts += 1;
      if (input.eventType === cue.id) {
        const quality = clamp(Number(input.quality) || 0.72, 0.45, 1);
        const points = Math.round((70 + this.combo * 4) * quality);
        this.score += points;
        this.combo += 1;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        this.hits += 1;
        this.opponentGuard = clamp(this.opponentGuard - (4.5 + quality * 4), 0, 100);
        this.stamina = clamp(this.stamina + 1.5, 0, 100);
        this.lastResult = { type: 'hit', action: cue.id, points, at: now };
        this._advanceCue(now);
      } else if (input.eventType) {
        this.combo = 0;
        this.stamina = clamp(this.stamina - 2.5, 0, 100);
        this.lastResult = { type: 'wrong', action: input.eventType, expected: cue.id, at: now };
      }
    }

    if (now - this.cueStartedAt >= this.cueWindowMs) {
      this.attempts += 1;
      this.combo = 0;
      this.stamina = clamp(this.stamina - 8, 0, 100);
      this.lastResult = { type: 'miss', action: cue.id, at: now };
      this._advanceCue(now);
    }

    if (this.remainingMs(now) <= 0 || this.stamina <= 0 || this.opponentGuard <= 0) this.status = 'finished';
    return this.snapshot(now);
  }

  currentCue() {
    return this.cues[this.cueIndex % this.cues.length];
  }

  remainingMs(now = performance.now()) {
    if (this.status === 'ready') return this.durationMs;
    const effectiveNow = this.status === 'paused' ? this.pausedAt : now;
    return Math.max(0, this.durationMs - (effectiveNow - this.startedAt - this.pauseOffset));
  }

  snapshot(now = performance.now()) {
    const cue = this.currentCue();
    return {
      status: this.status,
      round: 1,
      rounds: 3,
      remainingMs: this.remainingMs(now),
      cue,
      cueProgress: this.status === 'running' ? clamp((now - this.cueStartedAt) / this.cueWindowMs, 0, 1) : 0,
      score: this.score,
      combo: this.combo,
      bestCombo: this.bestCombo,
      stamina: this.stamina,
      opponentGuard: this.opponentGuard,
      accuracy: this.attempts ? Math.round(this.hits / this.attempts * 100) : 100,
      lastResult: this.lastResult ? { ...this.lastResult } : null,
    };
  }

  _advanceCue(now) {
    this.cueIndex = (this.cueIndex + 1) % this.cues.length;
    this.cueStartedAt = now;
  }
}

export { DEFAULT_CUES as BOXING_CUES };
