const PALM_INDICES = Object.freeze([0, 5, 9, 13, 17]);

const finitePoint = (point) => point
  && Number.isFinite(point.x)
  && Number.isFinite(point.y);

const handGeometry = (hand) => {
  const landmarks = hand?.landmarks;
  if (!Array.isArray(landmarks) || landmarks.length < 21
    || !landmarks.slice(0, 21).every(finitePoint)) return null;
  const center = PALM_INDICES.reduce((value, index) => ({
    x: value.x + landmarks[index].x / PALM_INDICES.length,
    y: value.y + landmarks[index].y / PALM_INDICES.length,
  }), { x: 0, y: 0 });
  const wrist = landmarks[0];
  const middleTip = landmarks[12];
  const size = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y);
  return { hand, center, size };
};

/**
 * Keeps one physical hand in control even when MediaPipe changes the order of
 * its multi-hand result. Initial selection follows Palm Racer's largest-hand
 * rule; subsequent frames add position and handedness continuity.
 */
export class PrimaryHandSelector {
  constructor({ continuityMs = 500 } = {}) {
    this.continuityMs = Math.max(100, continuityMs);
    this.reset();
  }

  reset() {
    this.lastCenter = null;
    this.lastHandedness = null;
    this.lastSeenAt = null;
  }

  select(hands, timestampMs = performance.now()) {
    const candidates = (Array.isArray(hands) ? hands : [])
      .map(handGeometry)
      .filter(Boolean);
    if (!candidates.length) {
      if (Number.isFinite(this.lastSeenAt)
        && timestampMs - this.lastSeenAt > this.continuityMs) this.reset();
      return null;
    }

    const continuityActive = this.lastCenter
      && Number.isFinite(this.lastSeenAt)
      && timestampMs - this.lastSeenAt <= this.continuityMs;
    let selected;
    if (!continuityActive) {
      selected = candidates.reduce((largest, candidate) => (
        !largest || candidate.size > largest.size ? candidate : largest
      ), null);
    } else {
      selected = candidates.reduce((best, candidate) => {
        const distance = Math.hypot(
          candidate.center.x - this.lastCenter.x,
          candidate.center.y - this.lastCenter.y,
        );
        const continuity = Math.max(0, 0.34 - distance) * 1.8;
        const handedness = candidate.hand?.handedness;
        const sameHandedness = this.lastHandedness && handedness === this.lastHandedness ? 0.12 : 0;
        const score = candidate.size * 1.4 + continuity + sameHandedness;
        return !best || score > best.score ? { ...candidate, score } : best;
      }, null);
    }

    this.lastCenter = selected.center;
    this.lastSeenAt = timestampMs;
    if (typeof selected.hand?.handedness === 'string'
      && Number(selected.hand?.handednessConfidence) >= 0.55) {
      this.lastHandedness = selected.hand.handedness;
    }
    return selected.hand;
  }
}

