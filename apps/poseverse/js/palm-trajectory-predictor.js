const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Timestamp-aware alpha-beta-gamma filter for short hand-motion prediction.
 *
 * It predicts only 90 ms ahead. That is long enough to offset camera/model
 * latency, but short enough that an accidental twitch cannot steer the car.
 */
export class PalmTrajectoryPredictor {
  constructor({ horizonMs = 90 } = {}) {
    this.horizonMs = clamp(Number(horizonMs) || 90, 50, 140);
    this.reset();
  }

  reset() {
    this.position = null;
    this.previousMeasurement = null;
    this.velocity = 0;
    this.acceleration = 0;
    this.innovationRatio = 0;
    this.sampleCount = 0;
    this.lastTimestampMs = null;
  }

  markMissing() {
    // Keep the last position for a short re-acquisition, but do not carry
    // stale momentum across a dropped frame.
    this.velocity = 0;
    this.acceleration = 0;
    this.sampleCount = Math.min(this.sampleCount, 3);
  }

  update(measurement, timestampMs, handScale = 0.3) {
    const safeScale = clamp(Number(handScale) || 0.3, 0.08, 0.7);
    if (!Number.isFinite(measurement)) return this.snapshot();
    if (this.position == null || !Number.isFinite(this.lastTimestampMs)) {
      this.position = measurement;
      this.previousMeasurement = measurement;
      this.lastTimestampMs = timestampMs;
      this.sampleCount = 1;
      return this.snapshot();
    }

    const dtMs = clamp(timestampMs - this.lastTimestampMs, 16, 100);
    const dt = dtMs / 1000;
    const observedVelocity = clamp(
      (measurement - this.previousMeasurement) / dt,
      -safeScale * 12,
      safeScale * 12,
    );
    const previousVelocity = this.velocity;
    const velocityAlpha = Math.abs(observedVelocity) > safeScale * 0.22 ? 0.58 : 0.32;
    this.velocity += (observedVelocity - this.velocity) * velocityAlpha;
    const observedAcceleration = clamp(
      (this.velocity - previousVelocity) / dt,
      -safeScale * 80,
      safeScale * 80,
    );
    this.acceleration += (observedAcceleration - this.acceleration) * 0.16;

    const innovation = measurement - this.position;
    const normalizedSpeed = Math.abs(this.velocity) / Math.max(0.001, safeScale);
    const positionAlpha = clamp(0.42 + normalizedSpeed * 0.16, 0.42, 0.82);
    this.position += innovation * positionAlpha;
    this.innovationRatio = this.innovationRatio * 0.78
      + Math.abs(innovation) / safeScale * 0.22;

    this.previousMeasurement = measurement;
    this.lastTimestampMs = timestampMs;
    this.sampleCount += 1;
    return this.snapshot(safeScale);
  }

  snapshot(handScale = 0.3) {
    const safeScale = clamp(Number(handScale) || 0.3, 0.08, 0.7);
    const filteredPalmX = Number.isFinite(this.position) ? this.position : 0.5;
    const horizonSeconds = this.horizonMs / 1000;
    const rawLookahead = this.velocity * horizonSeconds
      + 0.5 * this.acceleration * horizonSeconds * horizonSeconds;
    const lookahead = clamp(rawLookahead, -safeScale * 0.18, safeScale * 0.18);
    const warmup = clamp((this.sampleCount - 1) / 4, 0, 1);
    const stability = clamp(1 - this.innovationRatio / 0.34, 0, 1);
    const confidence = warmup * (0.55 + stability * 0.45);
    return {
      filteredPalmX,
      predictedPalmX: clamp(filteredPalmX + lookahead, 0, 1),
      palmVelocityX: this.velocity,
      palmAccelerationX: this.acceleration,
      predictionConfidence: clamp(confidence, 0, 1),
      predictionHorizonMs: this.horizonMs,
      sampleCount: this.sampleCount,
    };
  }
}
