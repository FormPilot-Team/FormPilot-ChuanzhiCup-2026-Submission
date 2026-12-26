// The detector may reverse result order, repeat a label or lose confidence
// while fingers unfold. Only current landmarks are returned to the game.
const sides = ['left', 'right'];
const palmBase = [0, 5, 9, 13, 17];

function center(points) {
  const mean = (axis) =>
    palmBase.reduce((sum, i) => sum + points[i][axis], 0) / palmBase.length;
  return { x: mean('x'), y: mean('y') };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export class HandTracker {
  constructor() {
    this.reset();
  }
  reset() {
    this.previous = {};
    this.swapSince = null;
  }
  match(palm, at) {
    const distances = sides.map((side) => {
      const last = this.previous[side];
      return last && at >= last.at && at - last.at <= 200
        ? distance(palm, last)
        : Infinity;
    });
    const [left, right] = distances;
    if (Math.min(left, right) > 0.13 || Math.abs(left - right) < 0.045)
      return null;
    return left < right ? 'left' : 'right';
  }
  update(result, at, track) {
    const seen = [];
    for (const [i, points] of (result.landmarks || []).entries()) {
      if (
        points?.length !== 21 ||
        !points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
      )
        continue;
      const label = result.handedness?.[i]?.[0];
      const side = label?.categoryName?.toLowerCase();
      const score = label?.score ?? 0;
      const named = sides.includes(side) && score >= 0.6 ? side : null;
      const palm = center(points);
      const nearby = track ? this.match(palm, at) : null;
      seen.push({ points, palm, named, score, nearby });
    }

    const hands = {};
    if (!track) {
      // Movement mode lets players cross hands between lanes.
      this.reset();
      for (const h of seen) if (h.named) hands[h.named] = h.points;
      return hands;
    }

    // A reliable pair fixes a bad initial label. Ignore transient swaps
    // only if both wrists still match their own recent positions.
    const pair =
      seen.length === 2 && seen[0].named && seen[1].named &&
      seen[0].named !== seen[1].named;
    const swapped =
      pair && seen.every((h) => h.nearby && h.nearby !== h.named);
    if (swapped) this.swapSince ??= at;
    else this.swapSince = null;
    const useLabels = pair && (!swapped || at - this.swapSince >= 200);

    // Reserve unambiguous continuations before assigning new detections.
    // Never invent a second hand from an isolated or ambiguous detection.
    seen.sort((a, b) =>
      Number(!!b.nearby) - Number(!!a.nearby) || b.score - a.score,
    );
    for (const { points, palm, nearby, named } of seen) {
      const side = useLabels ? named : nearby || named;
      if (!side || hands[side]) continue;
      hands[side] = points;
      this.previous[side] = { ...palm, at };
    }
    return hands;
  }
}
