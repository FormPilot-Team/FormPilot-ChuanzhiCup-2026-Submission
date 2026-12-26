// MediaPipe HandLandmarker 21-point input. Independent from body-pose scoring.
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export function inspectHand(points) {
  if (
    !Array.isArray(points) ||
    points.length !== 21 ||
    points.some((p) => !p || ![p.x, p.y, p.z ?? 0].every(Number.isFinite))
  )
    return null;
  const p = points.map((p) => ({ ...p, z: p.z ?? 0 }));
  const size = distance(p[0], p[9]);
  if (size < 0.025) return null;
  const folded = [8, 12, 16, 20].map(
    (tip) =>
      distance(p[tip], p[0]) < distance(p[tip - 2], p[0]) * 1.08 &&
      distance(p[tip], p[tip - 3]) < size * 0.85,
  );
  return {
    fist: folded.filter(Boolean).length >= 3,
    open: folded.filter((v) => !v).length >= 3,
    x: p.reduce((sum, v) => sum + v.x, 0) / 21,
  };
}
export class HandControls {
  constructor({ maxFrameGap = 250 } = {}) {
    this.maxFrameGap = maxFrameGap;
    this.reset();
  }
  reset() {
    this.since = null;
    this.latched = false;
    this.releaseSince = null;
    this.anchor = null;
    this.lastAction = -Infinity;
    this.lastTime = -Infinity;
    this.identity = null;
  }
  update(points, now, { mirrored = true, identity = null } = {}) {
    if (!Number.isFinite(now) || now < this.lastTime) {
      this.reset();
      return null;
    }
    if (now - this.lastTime > this.maxFrameGap) {
      this.since = null;
      this.anchor = null;
      this.releaseSince = null;
    }
    this.lastTime = now;
    if (identity !== this.identity) {
      this.since = null;
      this.anchor = null;
      this.releaseSince = null;
      this.identity = identity;
    }
    const hand = inspectHand(points);
    if (!hand) {
      this.since = null;
      this.anchor = null;
      this.releaseSince = null;
      return null;
    }
    if (hand.fist) {
      this.anchor = null;
      this.releaseSince = null;
      if (this.since === null) this.since = now;
      if (
        !this.latched &&
        now - this.since >= 600 &&
        now - this.lastAction >= 900
      ) {
        this.latched = true;
        this.lastAction = now;
        return 'confirm';
      }
      return null;
    }
    this.since = null;
    if (this.releaseSince === null) this.releaseSince = now;
    if (now - this.releaseSince >= 250) this.latched = false;
    if (!hand.open) {
      this.anchor = null;
      return null;
    }
    if (!this.anchor || now - this.anchor.at > 700)
      this.anchor = { x: hand.x, at: now };
    const delta = (hand.x - this.anchor.x) * (mirrored ? -1 : 1);
    if (
      Math.abs(delta) >= 0.18 &&
      now - this.anchor.at >= 120 &&
      now - this.lastAction >= 900
    ) {
      this.anchor = null;
      this.lastAction = now;
      return delta > 0 ? 'next' : 'previous';
    }
    return null;
  }
}
