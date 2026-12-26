// Pure scoring and pose transitions. Times are milliseconds on the game timeline.
// Inclusive timing tolerance depends on difficulty, never on BPM.
export function judgementWindows(difficulty = 'normal') {
  const scale =
    {
      easy: 2,
      normal: 1,
      hard: 0.5,
      'hand-easy': 4.5,
      'hand-normal': 2.25,
      'hand-hard': 1.125,
    }[difficulty] ?? 1;
  return { perfect: 200 * scale, great: 350 * scale, good: 550 * scale };
}
export function timingJudgement(offset, difficulty = 'normal') {
  const delta = Math.abs(offset),
    windows = judgementWindows(difficulty);
  if (!Number.isFinite(delta)) return 'MISS';
  return delta <= windows.perfect
    ? 'PERFECT'
    : delta <= windows.great
      ? 'GREAT'
      : delta <= windows.good
        ? 'GOOD'
        : 'MISS';
}
export function hitWindow(difficulty = 'normal') {
  return judgementWindows(difficulty).good;
}
export class NoteChart {
  constructor({
    pattern,
    tempo,
    duration = 180000,
    notes,
    timing = 'grid',
  } = {}) {
    this.timing = timing;
    // Source timestamps are fixed. Convert real-time tolerances to media time.
    this.rate = 1;
    this.interval = 60000 / tempo;
    this.lead = this.interval * 2;
    this.duration = duration;
    this.notes = notes ? notes.map((n) => ({ ...n })) : [];
    if (!notes)
      for (
        let i = 0;
        this.lead + i * this.interval < duration - hitWindow('easy') - 300;
        i++
      )
        this.notes.push({
          id: i,
          side: pattern[i % pattern.length] ? 'right' : 'left',
          at: this.lead + i * this.interval,
          state: 'pending',
        });
  }
  judge(side, time, difficulty = 'normal', { allowEarly = true } = {}) {
    const window = hitWindow(difficulty) * this.rate;
    // A noisy opposite-foot sample must not overwrite a hit with an immediate MISS.
    // A genuinely missed note is counted once when its entire time window closes.
    const note = this.notes
      .filter(
        (n) =>
          n.state === 'pending' &&
          n.side === side &&
          (allowEarly || time >= n.at) &&
          Math.abs(n.at - time) <= window,
      )
      .sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
    if (!note) return null;
    note.state = 'hit';
    note.offset = (time - note.at) / this.rate;
    note.judgement = timingJudgement(note.offset, difficulty);
    return note;
  }
  expire(time, difficulty = 'normal') {
    const expired = [];
    const deadline = (hitWindow(difficulty) + 300) * this.rate;
    for (const note of this.notes)
      if (note.state === 'pending' && time > note.at + deadline) {
        note.state = 'miss';
        note.judgement = 'MISS';
        expired.push(note);
      }
    return expired;
  }
  visible(time, difficulty = 'normal') {
    return this.notes.filter(
      (n) =>
        n.state === 'pending' &&
        time >= n.at - this.lead &&
        time <= n.at + hitWindow(difficulty) * this.rate,
    );
  }
  retime(tempo, time, pattern) {
    if (this.timing === 'audio-onsets') return false;
    const pending = this.notes.filter((n) => n.state === 'pending'),
      resolved = this.notes.filter((n) => n.state !== 'pending');
    const first = pending.length
      ? Math.min(...pending.map((n) => n.id))
      : Math.max(-1, ...resolved.map((n) => n.id)) + 1;
    this.interval = 60000 / tempo;
    this.lead = this.interval * 2;
    const firstAt =
      Math.ceil((time + this.lead) / this.interval) * this.interval;
    this.notes = resolved;
    for (
      let i = 0;
      firstAt + i * this.interval < this.duration - hitWindow('easy') - 300;
      i++
    ) {
      const id = first + i;
      this.notes.push({
        id,
        side: pattern[id % pattern.length] ? 'right' : 'left',
        at: firstAt + i * this.interval,
        state: 'pending',
      });
    }
  }
  snapshot() {
    return this.notes.map((n) => ({ ...n }));
  }
}
const inFrame = (p) =>
  p &&
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  p.x >= 0 &&
  p.x <= 1 &&
  p.y >= 0 &&
  p.y <= 1;
const confidence = (p) =>
  Number.isFinite(p?.visibility) ? p.visibility : 1;
export function inspectPose(points, { tracking = false } = {}) {
  const missing = [];
  for (const [i, name, threshold] of [
    [23, '左髋', tracking ? 0.4 : 0.45],
    [24, '右髋', tracking ? 0.4 : 0.45],
    [27, '左脚踝', tracking ? 0.25 : 0.4],
    [28, '右脚踝', tracking ? 0.25 : 0.4],
  ])
    if (!inFrame(points?.[i]) || confidence(points[i]) < threshold)
      missing.push(name);
  const feet = [];
  for (let side = 0; side < 2; side++) {
    const landmarks = [points?.[29 + side], points?.[31 + side]];
    // Heel and toe are often mutually occluded in ordinary frontal video. One
    // reliable endpoint plus the ankle suffices; a reliable endpoint outside the
    // image still means a cropped foot and must not pass framing.
    const clipped = landmarks.some(
      (p) => p && confidence(p) >= 0.25 && !inFrame(p),
    );
    const visible = landmarks.filter(
      (p) => inFrame(p) && confidence(p) >= 0.25,
    );
    if (clipped || !visible.length) missing.push(side ? '右脚' : '左脚');
    feet.push(visible);
  }
  if (missing.length) return { ok: false, missing, features: null };
  const ankles = [points[23].y - points[27].y, points[24].y - points[28].y];
  const scale = (Math.abs(ankles[0]) + Math.abs(ankles[1])) / 2;
  if (scale < 0.08)
    return {
      ok: false,
      missing: ['髋部至双脚的完整站立画面'],
      features: null,
    };
  const footOffsets = [0, 1].map(
    (i) =>
      points[23 + i].y -
      (points[27 + i].y + feet[i].reduce((sum, p) => sum + p.y, 0)) /
        (feet[i].length + 1),
  );
  const ankleY = [points[27].y, points[28].y],
    footY = footOffsets.map((v, i) => points[23 + i].y - v);
  const footContactY = feet.map((visible) =>
    Math.max(...visible.map((p) => p.y)),
  );
  // Knees are optional corroboration for small lifts, never a new
  // framing requirement. Ignore implausible or uncertain knee locations.
  const kneeY = [0, 1].map((i) => {
    const p = points[25 + i];
    if (!inFrame(p) || confidence(p) < 0.45) return null;
    const fraction = (p.y - points[23 + i].y) / scale;
    return fraction > 0.15 && fraction < 0.85 ? p.y : null;
  });
  const features = {
    kneeY,
    footEndY: feet.map(
      (endpoints) => endpoints.reduce((sum, p) => sum + p.y, 0) / endpoints.length,
    ),
    ankleY,
    footY,
    footContactY,
    ankles,
    feet: footOffsets,
    hipAnkle: ankles,
    hipFoot: footOffsets,
    scale,
    centerX: (points[23].x + points[24].x) / 2,
    centerY: (points[23].y + points[24].y) / 2,
  };
  return { ok: true, missing: [], features };
}
export function poseFeatures(points, options) {
  return inspectPose(points, options).features;
}
// Only lower-body landmarks participate in framing/calibration/scoring.
export const LOWER_BODY_PARTS = [
  ['左髋', [23]],
  ['右髋', [24]],
  ['左脚踝', [27]],
  ['右脚踝', [28]],
  ['左脚', [29, 31]],
  ['右脚', [30, 32]],
];
export function framingFeedback(points, inspection = inspectPose(points)) {
  const parts = LOWER_BODY_PARTS.map(([name, indices]) => {
    const ok = !inspection.missing.includes(name) && !!points?.length;
    const cropped = indices.some(
      (i) =>
        points?.[i] && confidence(points[i]) >= 0.25 && !inFrame(points[i]),
    );
    return {
      name,
      ok,
      reason: ok ? '已识别' : cropped ? '超出画面' : '未可靠识别',
    };
  });
  if (inspection.ok) return { parts, message: '' };
  if (!points?.length)
    return {
      parts,
      message:
        '未识别到下半身。请后退并调整摄像头，让双髋、双踝和双脚完整入镜；无需头部或手臂入镜。',
    };
  const missing = parts.filter((p) => !p.ok),
    description = missing
      .map((p) => p.name + '（' + p.reason + '）')
      .join('、');
  const help = missing.some((p) => p.reason === '超出画面')
    ? '请后退或调整摄像头角度，让上述部位回到画面内。'
    : '请调整站位、改善光线，并避免裤腿或另一只脚遮挡上述部位。';
  return {
    parts,
    message: missing.length
      ? '未识别成功：' + description + '。' + help
      : '下半身画面过小或姿态不清，请正对摄像头站稳，调整距离使髋部至双脚清晰可见。',
  };
}
export class StandingCalibrator {
  constructor({ requiredMs = 3000, graceMs = 300 } = {}) {
    this.requiredMs = requiredMs;
    this.graceMs = graceMs;
    this.reset();
  }
  reset() {
    this.elapsed = 0;
    this.lastSample = null;
    this.lastValid = null;
    this.previousValid = false;
    this.filtered = null;
    this.reference = null;
  }
  sample(features, now) {
    const dt =
      this.lastSample === null ? 0 : Math.max(0, now - this.lastSample);
    if (this.lastValid !== null && now - this.lastValid > this.graceMs)
      this.reset();
    if (!features) {
      this.lastSample = now;
      this.previousValid = false;
      return {
        ready: false,
        elapsed: this.elapsed,
        remaining: Math.ceil((this.requiredMs - this.elapsed) / 1000),
        moving: false,
      };
    }
    const alpha = 1 - Math.exp(-Math.min(dt || 33, 100) / 150);
    const raw = [features.centerX, features.centerY, ...features.hipAnkle];
    this.filtered = this.filtered
      ? raw.map((v, i) => this.filtered[i] + alpha * (v - this.filtered[i]))
      : [...raw];
    const ref = this.reference,
      scale = features.scale;
    const moving =
      !!ref &&
      (Math.hypot(this.filtered[0] - ref[0], this.filtered[1] - ref[1]) >
        0.04 ||
        this.filtered
          .slice(2)
          .some((v, i) => Math.abs(v - ref[i + 2]) > scale * 0.12));
    if (!ref || moving) {
      this.reference = [...this.filtered];
      this.elapsed = 0;
    } else if (this.previousValid && dt <= this.graceMs) this.elapsed += dt;
    this.lastSample = now;
    this.lastValid = now;
    this.previousValid = true;
    const ready = this.elapsed >= this.requiredMs;
    return {
      ready,
      elapsed: this.elapsed,
      remaining: Math.max(
        0,
        Math.ceil((this.requiredMs - this.elapsed) / 1000),
      ),
      moving,
    };
  }
}
export class PoseStepper {
  constructor() {
    this.clear();
  }
  clear() {
    this.baseline = null;
    this.resetTracking();
  }
  reset() {
    this.clear();
  }
  missing(now) {
    if (this.lastAt === null) return;
    const gap = now - this.lastAt;
    if (gap > 1000) this.resetTracking();
    else if (gap > 200) this.clearConfirmation();
  }
  clearConfirmation() {
    this.candidates = [null, null];
    this.groundSince = [null, null];
    this.bothGroundSince = null;
  }
  resetTracking() {
    this.smoothed = null;
    this.raised = [false, false];
    this.smallStep = [false, false];
    this.candidates = [null, null];
    this.groundSince = [null, null];
    this.lastAt = null;
    this.lastEvent = -Infinity;
    this.needGround = true;
    this.bothGroundSince = null;
  }
  calibrate(points) {
    const f = poseFeatures(points);
    if (!f) return false;
    this.baseline = f;
    this.resetTracking();
    return true;
  }
  update(points, now) {
    const f = poseFeatures(points, { tracking: true });
    if (!f || !this.baseline) {
      this.missing(now);
      return [];
    }
    if (this.lastAt !== null) {
      const gap = now - this.lastAt;
      if (gap > 1000) this.resetTracking();
    }
    const dt = this.lastAt === null ? 33 : Math.max(1, now - this.lastAt);
    this.lastAt = now;
    const scale = this.baseline.scale;
    const raw = f.ankleY.map(
      (v, i) => (this.baseline.ankleY[i] - v) / scale,
    );
    const footRaw = f.footY.map(
      (v, i) => (this.baseline.footY[i] - v) / scale,
    );
    // Remove shared hip/camera drift before ground/lift tests. Requiring an exact
    // absolute calibration height can otherwise latch needGround indefinitely.
    const ankleCommon = Math.min(...raw),
      footCommon = Math.min(...footRaw);
    const relative = raw.map((v) => v - ankleCommon),
      feet = footRaw.map((v) => v - footCommon);
    const alpha = 1 - Math.exp(-dt / 45);
    this.smoothed = this.smoothed
      ? relative.map(
          (v, i) => this.smoothed[i] + alpha * (v - this.smoothed[i]),
        )
      : [...relative];
    const rise = this.smoothed;
    const kneeBaseline = this.baseline.kneeY;
    const kneeDelta =
      kneeBaseline?.every(Number.isFinite) && f.kneeY.every(Number.isFinite)
        ? (kneeBaseline[0] - f.kneeY[0] - kneeBaseline[1] + f.kneeY[1]) / scale
        : 0;
    // The legacy foot average includes the ankle. Verify the visible
    // toe/heel independently before accepting a smaller movement.
    const endRise = f.footEndY.map(
      (y, i) => (this.baseline.footEndY[i] - y) / scale,
    );
    // Both the ankle and the foot must move. A rising knee on the
    // same side lets us recognize a small lift after a longer check.
    const small = [0, 1].map(
      (i) =>
        (i ? -kneeDelta : kneeDelta) >= 0.035 &&
        relative[i] >= 0.017 &&
        endRise[i] - endRise[1 - i] >= 0.008 &&
        feet[i] >= 0.018,
    );
    if (this.needGround) {
      if (
        !small.some(Boolean) &&
        rise.every((v) => v < 0.035) &&
        feet.every((v) => v < 0.04)
      ) {
        this.bothGroundSince ??= now;
        if (now - this.bothGroundSince >= 100) this.needGround = false;
      } else this.bothGroundSince = null;
      return [];
    }
    const events = [];
    for (let i = 0; i < 2; i++) {
      if (this.raised[i]) {
        // Knee tracking can flicker while the foot is still up.
        const returned =
          !this.smallStep[i] || (relative[i] < 0.017 && feet[i] < 0.018);
        if (returned && !small[i] && rise[i] < 0.025 && feet[i] < 0.035) {
          this.groundSince[i] ??= now;
          if (now - this.groundSince[i] >= 80) {
            this.raised[i] = false;
            this.candidates[i] = null;
          }
        } else this.groundSince[i] = null;
        continue;
      }
      // Use actual ankle/foot displacement (not hip motion), normalised to leg length.
      // Reject shared torso bounce and
      // bilateral jitter rather than always choosing the anatomical left foot.
      const lifted =
        rise[i] >= 0.04 &&
        feet[i] >= 0.025 &&
        rise[i] - rise[1 - i] >= 0.03;
      if (!lifted && !small[i]) {
        this.candidates[i] = null;
        continue;
      }
      // Start on raw evidence; require a sustained, filtered rise to score.
      // A long subthreshold drift must not backdate a later real step.
      this.candidates[i] ??= now;
      if (!lifted && (rise[i] < 0.02 || rise[i] - rise[1 - i] < 0.015)) {
        if (now - this.candidates[i] > 75) this.candidates[i] = now;
        continue;
      }
      const confirmMs = lifted ? 30 : 55;
      if (
        now - this.candidates[i] >= confirmMs &&
        now - this.lastEvent >= 120
      ) {
        events.push({ side: i ? 'right' : 'left', at: this.candidates[i] });
        this.lastEvent = now;
        this.raised[i] = true;
        this.smallStep[i] = !lifted;
        this.groundSince[i] = null;
        this.candidates[i] = null;
      }
    }
    return events;
  }
}

// Select the foreground lower body, then retain that identity geometrically.
// Never switch to a bystander just because the current player's confidence drops.
export function selectPlayerPose(poses, target = null) {
  const candidates = poses
    .map((points) => {
      const hip = [points[23], points[24]],
        ankle = [points[27], points[28]];
      if (
        [...hip, ...ankle].some((p) => !inFrame(p) || confidence(p) < 0.2)
      )
        return null;
      const x = (hip[0].x + hip[1].x) / 2,
        y = (hip[0].y + hip[1].y) / 2;
      const scale =
        ankle.reduce((sum, p, i) => sum + Math.abs(p.y - hip[i].y), 0) / 2;
      if (scale < 0.08 || ankle.some((p, i) => p.y - hip[i].y < 0.08))
        return null;
      const bottom = Math.max(...ankle.map((p) => p.y));
      return {
        points,
        target: { x, y, scale },
        score: 3 * scale + bottom - 1.5 * Math.abs(x - 0.5),
      };
    })
    .filter(Boolean);
  if (target) {
    const locked = candidates.filter(
      (c) =>
        Math.hypot(c.target.x - target.x, c.target.y - target.y) < 0.18 &&
        c.target.scale / target.scale > 0.55 &&
        c.target.scale / target.scale < 1.8,
    );
    locked.sort(
      (a, b) =>
        Math.hypot(a.target.x - target.x, a.target.y - target.y) +
        Math.abs(Math.log(a.target.scale / target.scale)) * 0.15 -
        (Math.hypot(b.target.x - target.x, b.target.y - target.y) +
          Math.abs(Math.log(b.target.scale / target.scale)) * 0.15),
    );
    return locked[0] || { points: [], target };
  }
  const foreground = candidates.filter(
    (c) => c.target.x >= 0.22 && c.target.x <= 0.78,
  );
  foreground.sort((a, b) => b.score - a.score);
  return foreground[0] || { points: [], target: null };
}

function samePlayerGeometry(a, b) {
  return (
    Math.hypot(a.x - b.x, a.y - b.y) < 0.18 &&
    a.scale / b.scale > 0.55 &&
    a.scale / b.scale < 1.8
  );
}
export class PlayerPoseTracker {
  constructor({ acquireMs = 500, reacquireMs = 1000 } = {}) {
    this.acquireMs = acquireMs;
    this.reacquireMs = reacquireMs;
    this.reset();
  }
  reset() {
    this.target = null;
    this.pending = null;
    this.pendingSince = null;
    this.lastSeen = null;
    this.lastPendingSeen = null;
  }
  update(poses, now, { active = false } = {}) {
    let selected = selectPlayerPose(poses, this.target),
      changed = false;
    if (
      this.target &&
      !selected.points.length &&
      !active &&
      now - this.lastSeen >= this.reacquireMs
    ) {
      this.reset();
      changed = true;
      selected = selectPlayerPose(poses);
    }
    if (this.target) {
      if (selected.points.length) {
        this.target = selected.target;
        this.lastSeen = now;
      }
      return { ...selected, target: this.target, locked: true, changed };
    }
    if (!selected.points.length) {
      if (
        this.lastPendingSeen !== null &&
        now - this.lastPendingSeen > 300
      ) {
        this.pending = null;
        this.pendingSince = null;
      }
      return { points: [], target: null, locked: false, changed };
    }
    if (
      !this.pending ||
      !samePlayerGeometry(selected.target, this.pending) ||
      now - this.lastPendingSeen > 300
    ) {
      this.pendingSince = now;
      this.pending = selected.target;
    }
    this.lastPendingSeen = now;
    if (now - this.pendingSince >= this.acquireMs) {
      this.target = selected.target;
      this.lastSeen = now;
      changed = true;
    }
    return {
      ...selected,
      target: this.target,
      locked: !!this.target,
      changed,
    };
  }
}

export function poseFailureMessage(rawCount, hasTarget, missing = []) {
  if (rawCount === 0)
    return '模型未检测到人体，尚未开始校准。请抬高镜头或后退，让头部、肩部和双脚同时入镜；定位后仅用下半身校准和计分。';
  if (hasTarget)
    return '模型仍在检测，但原游玩者暂未匹配，正在重新定位，请站稳。';
  if (missing.length)
    return (
      '模型已检测到人体，尚未稳定识别：' +
      missing.join('、') +
      '。请调整取景或光线。'
    );
  return (
    '模型检测到 ' +
    rawCount +
    ' 个人体候选，但未选中可校准的下半身。请调整距离，或点击“重新识别人”。'
  );
}
