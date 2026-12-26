// Use wrist and finger bases, not fingertips. Coordinates are fractions of
// the camera frame. Motion is measured separately for each physical hand.
export class PalmMotion {
  constructor() {
    this.samples = [];
    this.moving = false;
  }

  sample(time, x, y, rate) {
    const points = this.samples;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      points.length = 0;
      return null;
    }
    const horizon = 200 * rate;
    while (points.length && time - points[0].time > horizon)
      points.shift();
    let span = 0;
    for (const p of points)
      span = Math.max(span, Math.hypot(x - p.x, y - p.y));
    const last = points.at(-1);
    const delta = last ? Math.hypot(x - last.x, y - last.y) : 0;
    points.push({ time, x, y });
    const still = time - points[0].time >= 75 * rate && span < 0.025;
    const swipe = !this.moving && span >= 0.055;
    if (swipe) this.moving = true;
    if (still) this.moving = false;
    // A stroke can start just before the line and still be in progress.
    const sliding = swipe || (span >= 0.055 && delta >= 0.012);
    return { x, y, swipe, sliding, still, moving: this.moving };
  }
}
