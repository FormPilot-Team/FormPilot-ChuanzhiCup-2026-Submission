import { exclusiveNotes } from './special-chart.js';
import { hitWindow, timingJudgement } from './rhythm-core.js';
// One event ID for both visual halves of a jump. Holds score only on completion.
export class SpecialJudge {
  constructor(notes, { duration = 180000, tempo = 82 } = {}) {
    this.notes = exclusiveNotes(notes).map((n) => ({ ...n }));
    this.holds = this.notes.filter((n) => n.type === 'hold');
    this.active = this.notes.find((n) => n.state === 'holding') || null;
    this.rate = 1;
    this.duration = duration;
    this.interval = 60000 / tempo;
    this.lead = 1800;
    this.timing = 'audio-onsets';
  }
  // Times in the chart are media milliseconds, not elapsed wall time.
  windowMs(difficulty, kind) {
    return hitWindow(difficulty) * (kind === 'jump' ? 1.5 : 1) * this.rate;
  }
  judge(side, time, difficulty = 'normal', options = {}) {
    return side === 'jump'
      ? this.jump(time, difficulty)
      : this.lift(side, time, difficulty, options);
  }
  expire(time, difficulty = 'normal') {
    const missed = [];
    for (const n of this.notes)
      if (
        n.state === 'pending' &&
        time > n.at + this.windowMs(difficulty, n.type) + 300 * this.rate
      ) {
        n.state = 'miss';
        n.judgement = 'MISS';
        missed.push(n);
      }
    return missed;
  }
  exclusiveHold(time) {
    return this.holds.find((n) =>
      n.state === 'holding' || (time >= n.at && time <= n.end)
    );
  }
  visible(time, difficulty = 'normal') {
    const hold = this.exclusiveHold(time);
    if (hold) return ['pending', 'holding'].includes(hold.state) ? [hold] : [];
    return this.notes.filter(
      (n) =>
        (n.state === 'pending' || n.state === 'holding') &&
        time >= n.at - this.lead &&
        time <=
          (n.type === 'hold'
            ? n.end
            : n.at + this.windowMs(difficulty, n.type)),
    );
  }
  retime() {
    return false;
  }
  lift(side, time, difficulty = 'normal', { allowEarly = true } = {}) {
    const hold = this.exclusiveHold(time);
    const n = this.notes
      .filter(
        (n) =>
          (!hold || n === hold) &&
          n.state === 'pending' &&
          n.type !== 'jump' &&
          n.side === side &&
          (allowEarly || time >= n.at) &&
          Math.abs(n.at - time) <= this.windowMs(difficulty),
      )
      .sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
    if (!n) return null;
    n.offset = (time - n.at) / this.rate;
    n.judgement = timingJudgement(n.offset, difficulty);
    if (n.type === 'hold') {
      n.state = 'holding';
      this.active = n;
      return null;
    }
    n.state = 'hit';
    return n;
  }
  jump(time, difficulty = 'normal') {
    if (this.exclusiveHold(time)) return null;
    const n = this.notes
      .filter(
        (n) =>
          n.state === 'pending' &&
          n.type === 'jump' &&
          Math.abs(n.at - time) <= this.windowMs(difficulty, 'jump'),
      )
      .sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
    if (!n) return null;
    n.state = 'hit';
    n.offset = (time - n.at) / this.rate;
    n.judgement = timingJudgement(n.offset / 1.5, difficulty);
    return n;
  }
  update(
    time,
    { left = false, right = false, valid = false } = {},
    difficulty = 'normal',
  ) {
    const resolved = [];
    if (this.active) {
      const n = this.active;
      if (n.reacquireUntil !== undefined) {
        if (
          valid &&
          { left, right }[n.side] &&
          !{ left, right }[n.side === 'left' ? 'right' : 'left']
        )
          delete n.reacquireUntil;
        else if (time < n.reacquireUntil) return resolved;
        else {
          n.state = 'miss';
          n.judgement = 'MISS';
          this.active = null;
          resolved.push(n);
          return resolved;
        }
      }
      if (
        !valid ||
        !{ left, right }[n.side] ||
        { left, right }[n.side === 'left' ? 'right' : 'left']
      ) {
        n.state = 'miss';
        n.judgement = 'MISS';
        this.active = null;
        resolved.push(n);
      } else if (time >= n.end) {
        n.state = 'hit';
        this.active = null;
        resolved.push(n);
      }
    }
    for (const n of this.notes)
      if (
        n.state === 'pending' &&
        time > n.at + this.windowMs(difficulty, n.type) + 300 * this.rate
      ) {
        n.state = 'miss';
        n.judgement = 'MISS';
        resolved.push(n);
      }
    return resolved;
  }
  resumeHold(time) {
    if (this.active)
      this.active.reacquireUntil = Math.min(
        this.active.end,
        time + 1000 * this.rate,
      );
  }
  snapshot() {
    return this.notes.map((n) => ({ ...n }));
  }
}
// Separate bilateral detector: the existing single-foot stepper remains unchanged.
export class JumpDetector {
  constructor() {
    this.reset();
  }
  reset() {
    this.armed = false;
    this.groundSince = null;
    this.candidate = null;
    this.lastAt = null;
  }
  update({ leftFootRise = 0, rightFootRise = 0, valid = false }, time) {
    if (!valid || (this.lastAt !== null && time - this.lastAt > 200)) {
      this.reset();
      if (!valid) return null;
    }
    this.lastAt = time;
    const grounded = leftFootRise < 0.02 && rightFootRise < 0.02;
    if (grounded) {
      this.groundSince ??= time;
      if (time - this.groundSince >= 100) this.armed = true;
      this.candidate = null;
      return null;
    }
    this.groundSince = null;
    if (!this.armed) return null;
    if (Math.min(leftFootRise, rightFootRise) >= 0.035) {
      this.armed = false;
      this.candidate = null;
      return { type: 'jump', at: time };
    }
    return null;
  }
}
