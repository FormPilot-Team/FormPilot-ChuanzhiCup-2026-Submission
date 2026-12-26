import { PalmMotion } from './palm-motion.js';
import { SpecialJudge } from './special-judge.js';
import { timingJudgement } from './rhythm-core.js';
export class HandChartJudge extends SpecialJudge {
  constructor(notes, options = {}) {
    super(notes, options);
    this.handKind = options.handKind || 'close';
    this.resetHands();
  }

  resetHands() {
    this.palms = {};
    this.claimed = new Set();
    this.finishing = new Set();
    this.motion = { left: new PalmMotion(), right: new PalmMotion() };
  }
  judge(side, time, difficulty = 'hand-normal', options = {}) {
    const gesture = options.gesture || {},
      hand = gesture.hand || side;
    if (this.holds.some((n) => n.side === hand && n.state === 'holding'))
      return null;
    // Direct gesture calls represent an open or a swipe. Camera samples
    // already handle holds before dispatching ordinary lane gestures.
    if (!options.tapsOnly && this.beginHold(hand, time, difficulty))
      return null;
    if (this.exclusiveHold(time)) return null;
    const onset = gesture.onset ?? time;
    this.palms[side] = { time, hand, onset, target: gesture.target };
    const l = this.palms.left,
      r = this.palms.right;
    const jump =
      l && r && l.hand !== r.hand
        ? this.notes
            .filter(
              (n) =>
                n.state === 'pending' &&
                n.type === 'jump' &&
                (!l.target || l.target === n) &&
                (!r.target || r.target === n) &&
                n.at <= Math.min(l.time, r.time) &&
                time - n.at <= this.windowMs(difficulty, 'jump') &&
                Math.abs(l.onset - r.onset) <= 180 * this.rate,
            )
            .sort((a, b) => a.at - b.at)[0]
        : null;
    if (jump) {
      this.palms = {};
      jump.state = 'hit';
      jump.offset = (time - jump.at) / this.rate;
      jump.judgement = timingJudgement(jump.offset / 1.5, difficulty);
      return jump;
    }
    const candidate = this.notes
      .filter(
        (n) =>
          n.state === 'pending' &&
          (!gesture.target || n === gesture.target) &&
          n.type !== 'jump' &&
          n.type !== 'hold' &&
          n.side === side &&
          (options.allowEarly !== false || time >= n.at) &&
          Math.abs(n.at - time) <= this.windowMs(difficulty),
      )
      .sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
    if (!candidate) return null;
    candidate.offset = (time - candidate.at) / this.rate;
    candidate.judgement = timingJudgement(candidate.offset, difficulty);
    candidate.state = 'hit';
    delete this.palms[side];
    return candidate;
  }

  beginHold(side, time, difficulty) {
    const note = this.holds.find(
      (n) =>
        n.side === side &&
        n.state === 'pending' &&
        n.at <= time &&
        time < n.end &&
        time - n.at <= this.windowMs(difficulty),
    );
    if (!note) return false;
    for (const lane of ['left', 'right'])
      if (this.palms[lane]?.hand === side) delete this.palms[lane];
    note.state = 'holding';
    note.hand = side;
    note.offset = (time - note.at) / this.rate;
    note.judgement = timingJudgement(note.offset, difficulty);
    this.active = note;
    return true;
  }

  // A stationary palm may drift slightly. Moving again before the tail
  // breaks the hold, regardless of the direction or lane of that motion.
  moveHold(note, motion, time) {
    if (!note.rest) {
      if (motion.still) note.rest = { x: motion.x, y: motion.y };
      if (time >= note.end && !note.rest) return 'miss';
      return 'holding';
    }
    if (motion.swipe) return time >= note.end ? 'hit' : 'miss';
    const drift = Math.hypot(motion.x - note.rest.x, motion.y - note.rest.y);
    return time < note.end && drift > 0.09 ? 'miss' : 'holding';
  }

  holdState(note, time, pose, motion, difficulty) {
    const side = note.side;
    const move = this.handKind === 'move';
    const tracked = move ? !!motion : pose.tracked?.[side] ?? pose.valid;
    const open = tracked && pose[side];
    const closed = tracked && pose[side + 'Fist'];
    if (time > note.end + this.windowMs(difficulty)) return 'miss';

    if (note.reacquireUntil !== undefined) {
      if (move ? motion?.still : open) delete note.reacquireUntil;
      else return time < note.reacquireUntil ? 'holding' : 'miss';
    }
    if (move ? !tracked : !open && !closed) {
      // Losing a sample is not a release. Keep the same 150 ms allowance.
      note.lostSince ??= time;
      return time - note.lostSince < 150 * this.rate ? 'holding' : 'miss';
    }
    delete note.lostSince;
    if (move) return this.moveHold(note, motion, time);
    if (closed) return time >= note.end ? 'hit' : 'miss';
    return 'holding';
  }

  // Called once for each new camera sample, using its music timestamp.
  update(time, pose = {}, difficulty = 'hand-normal') {
    const resolved = [];
    this.claimed.clear();
    if (this.holds.length) {
      for (const side of ['left', 'right']) {
        const move = this.handKind === 'move';
        const tracked = pose.tracked?.[side] ?? pose.valid;
        const motion = move && this.motion[side].sample(
          time,
          tracked ? pose.positions?.[side] : undefined,
          pose.heights?.[side] ?? 0,
          this.rate,
        );
        const note = this.holds.find(
          (n) => n.side === side && n.state === 'holding',
        );
        if (note) {
          this.claimed.add(side);
          note.state = this.holdState(note, time, pose, motion, difficulty);
          if (note.state === 'holding') continue;
          if (note.state === 'miss') note.judgement = 'MISS';
          if (motion?.moving) this.finishing.add(side);
          resolved.push(note);
          continue;
        }
        if (this.finishing.has(side)) {
          if (motion?.moving) {
            this.claimed.add(side);
            continue;
          }
          this.finishing.delete(side);
        }
        const trigger = move ? motion?.sliding : tracked && pose[side];
        if (trigger && this.beginHold(side, time, difficulty))
          this.claimed.add(side);
      }
      this.active = this.holds.find((n) => n.state === 'holding') || null;
    }
    resolved.push(...this.expire(time, difficulty));
    return resolved;
  }
  visible(time, difficulty = 'hand-normal') {
    const hold = this.exclusiveHold(time);
    if (hold) return ['pending', 'holding'].includes(hold.state) ? [hold] : [];
    return this.notes.filter(
      (n) =>
        (n.state === 'pending' || n.state === 'holding') &&
        time >= n.at - this.lead &&
        time <=
          (n.type === 'hold'
            ? n.end + this.windowMs(difficulty)
            : n.at + this.windowMs(difficulty, 'jump')),
    );
  }
  resumeHold(time, difficulty = 'hand-normal') {
    for (const note of this.notes)
      if (note.state === 'holding') {
        delete note.lostSince;
        delete note.rest;
        note.reacquireUntil = Math.min(
          note.end + this.windowMs(difficulty),
          time + 1000 * this.rate,
        );
      }
    this.resetHands();
  }
}
