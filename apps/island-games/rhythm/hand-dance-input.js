import { inspectHand } from './hand-controls.js';
// A closed-to-open transition is one dance action; a held palm never repeats.
export class HandDanceInput {
  constructor({ openDwellMs = 80 } = {}) {
    this.openDwellMs = openDwellMs;
    this.reset();
  }
  reset() {
    this.waiting = {};
    this.sides = {
      left: { armed: false, since: null, last: -Infinity },
      right: { armed: false, since: null, last: -Infinity },
    };
    this.time = -Infinity;
  }
  pose(hands) {
    const left = inspectHand(hands?.left),
      right = inspectHand(hands?.right);
    return {
      valid: !!left && !!right,
      tracked: { left: !!left, right: !!right },
      left: !!left?.open,
      right: !!right?.open,
      leftFist: !!left?.fist,
      rightFist: !!right?.fist,
    };
  }
  // Accept an opening just before the line only if a new camera frame
  // still shows the same open palm at or past the target. Never use a
  // timer or a held palm to create another action.
  onBeat(hands, pose, chart, time, now) {
    const actions = this.update(hands, now);
    const ready = [];
    const lead = 150 * chart.rate;
    for (const action of actions) {
      const { side } = action;
      delete this.waiting[side];
      if (chart.claimed?.has(side)) continue;
      const onset = time - (now - action.at) * chart.rate;
      let nearest = null;
      let distance = lead;
      for (const n of chart.notes) {
        if (n.state !== 'pending' || (n.side !== side && n.type !== 'jump'))
          continue;
        const delta = Math.abs(n.at - onset);
        if (delta > distance) continue;
        nearest = n;
        distance = delta;
      }
      if (nearest && nearest.type !== 'hold' && onset < nearest.at) {
        this.waiting[side] = { action, target: nearest, onset };
      } else ready.push(action);
    }
    for (const side of ['left', 'right']) {
      const pending = this.waiting[side];
      if (!pending) continue;
      const { action, target, onset } = pending;
      if (
        !pose[side] ||
        chart.claimed?.has(side) ||
        target.state !== 'pending' ||
        now - action.at > 300 ||
        time - target.at > lead
      ) {
        delete this.waiting[side];
      } else if (time >= target.at) {
        ready.push({ ...action, at: now, target, onset });
        delete this.waiting[side];
      }
    }
    return ready;
  }

  update(hands, now) {
    if (!Number.isFinite(now) || now < this.time) {
      this.reset();
      return [];
    }
    if (now - this.time > 250) {
      this.waiting = {};
      for (const state of Object.values(this.sides)) {
        state.armed = false;
        state.since = null;
      }
    }
    this.time = now;
    const actions = [];
    for (const side of ['left', 'right']) {
      const state = this.sides[side],
        hand = inspectHand(hands?.[side]);
      if (!hand) {
        // A missing sample cannot trigger a gesture. Briefly retain only
        // the fist, with the other hand still visible as an anchor.
        const other = side === 'left' ? 'right' : 'left';
        if (!hands?.[other] || now - state.seenAt > 150) state.armed = false;
        state.missing = true;
        state.since = null;
        continue;
      }
      const wrist = hands[side][0];
      if (state.missing && state.armed) {
        const drift = Math.hypot(wrist.x - state.x, wrist.y - state.y);
        if (now - state.seenAt > 150 || drift > 0.13) state.armed = false;
      }
      state.missing = false;
      state.seenAt = now;
      state.x = wrist.x;
      state.y = wrist.y;
      if (hand.fist) {
        state.armed = true;
        state.since = null;
        continue;
      }
      if (!hand.open) {
        state.since = null;
        continue;
      }
      if (!state.armed) continue;
      if (state.since === null) {
        state.since = now;
        state.openedAt = now;
      }
      if (
        now - state.since >= this.openDwellMs &&
        now - state.last >= 200
      ) {
        state.armed = false;
        state.since = null;
        state.last = now;
        actions.push({ side, hand: side, at: state.openedAt });
      }
    }
    return actions;
  }
}

// Movement mode: mirrored palm position selects lane; movement is required.
export class HandMoveInput {
  constructor() {
    this.reset();
  }
  reset() {
    this.previous = {};
    this.origin = {};
    this.last = { left: -Infinity, right: -Infinity };
    this.time = -Infinity;
  }
  pose(hands) {
    const positions = {}, heights = {}, tracked = {};
    for (const hand of ['left', 'right']) {
      const points = hands?.[hand];
      tracked[hand] = !!inspectHand(points);
      if (!tracked[hand]) continue;
      const mean = (axis) =>
        [0, 5, 9, 13, 17].reduce((sum, i) => sum + points[i][axis], 0) / 5;
      positions[hand] = 1 - mean('x');
      heights[hand] = mean('y');
    }
    return {
      tracked,
      heights,
      valid: Object.keys(positions).length === 2,
      left: Object.values(positions).some((x) => x < 0.43),
      right: Object.values(positions).some((x) => x > 0.57),
      positions,
    };
  }
  update(hands, now) {
    if (!Number.isFinite(now) || now < this.time || now - this.time > 250)
      this.reset();
    this.time = now;
    const actions = [];
    for (const hand of ['left', 'right']) {
      const points = hands?.[hand];
      if (!inspectHand(points)) {
        delete this.previous[hand];
        delete this.origin[hand];
        continue;
      }
      const x =
          1 -
          [0, 5, 9, 13, 17].reduce((sum, i) => sum + points[i].x, 0) / 5,
        previous = this.previous[hand];
      this.previous[hand] = x;
      const lane = x < 0.43 ? 'left' : x > 0.57 ? 'right' : null,
        origin = this.origin[hand];
      if (lane) this.origin[hand] = lane;
      if (previous === undefined || Math.abs(x - previous) < 0.012)
        continue;
      const side = x < 0.43 ? 'left' : x > 0.57 ? 'right' : null;
      if (side && now - this.last[side] >= 180) {
        this.last[side] = now;
        actions.push({
          side,
          hand,
          stroke: origin && origin !== side ? origin + '-to-' + side : null,
          at: now,
        });
      }
    }
    return actions;
  }
}
