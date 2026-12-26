/* Map comfortable camera movements to the full playfield, without edge scrolling. */
(function (root) {
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const safe = { x: [0.2, 0.8], y: [0.24, 0.76] };
  function mapPoint(point) {
    return {
      x: clamp((point.x - safe.x[0]) / (safe.x[1] - safe.x[0]), 0, 1),
      y: clamp((point.y - safe.y[0]) / (safe.y[1] - safe.y[0]), 0, 1),
    };
  }
  function createDrag(
    point,
    center,
    halfSize,
    bounds = { x: [0, 1], y: [0, 1] },
  ) {
    const axes = {};
    for (const axis of ["x", "y"]) {
      // Even a grab near the safe boundary gets some travel in both directions.
      const low = clamp(Math.min(safe[axis][0], point[axis] - 0.12), 0, 1);
      const high = clamp(Math.max(safe[axis][1], point[axis] + 0.12), 0, 1);
      const range = bounds[axis],
        inset = clamp(halfSize[axis], 0, (range[1] - range[0]) * 0.49);
      const min = range[0] + inset,
        max = range[1] - inset;
      axes[axis] = {
        origin: point[axis],
        center: clamp(center[axis], min, max),
        low,
        high,
        min,
        max,
      };
    }
    return axes;
  }
  function targetPoint(drag, point) {
    const target = {};
    for (const axis of ["x", "y"]) {
      const a = drag[axis],
        delta = point[axis] - a.origin;
      const travel = delta < 0 ? a.origin - a.low : a.high - a.origin;
      const extent = delta < 0 ? a.center - a.min : a.max - a.center;
      target[axis] = clamp(
        a.center + (delta / Math.max(travel, 0.001)) * extent,
        a.min,
        a.max,
      );
    }
    return target;
  }
  // Adaptive low-pass: damp tiny tremors, increase responsiveness during a sweep.
  function smoothCursor(previous, point, time) {
    if (!previous || time - previous.time > 240)
      return {
        x: point.x,
        y: point.y,
        raw: { ...point },
        velocity: { x: 0, y: 0 },
        time,
      };
    const dt = clamp((time - previous.time) / 1000, 0.001, 0.1);
    const blend = (cutoff) => 1 - Math.exp(-2 * Math.PI * cutoff * dt);
    const velocityAlpha = blend(1),
      velocity = {};
    for (const axis of ["x", "y"])
      velocity[axis] =
        previous.velocity[axis] +
        ((point[axis] - previous.raw[axis]) / dt - previous.velocity[axis]) *
          velocityAlpha;
    const alpha = blend(1.6 + 12 * Math.hypot(velocity.x, velocity.y));
    return {
      x: previous.x + (point.x - previous.x) * alpha,
      y: previous.y + (point.y - previous.y) * alpha,
      raw: { ...point },
      velocity,
      time,
    };
  }
  const api = { mapPoint, createDrag, targetPoint, smoothCursor };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HandMotion = api;
})(globalThis);
