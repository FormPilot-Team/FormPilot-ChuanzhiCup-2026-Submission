export const RUNNER_LANES = Object.freeze([0, 1, 2]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const pointVisible = (point, threshold = 0.45) => Boolean(point)
  && Number.isFinite(point.x)
  && Number.isFinite(point.y)
  && (point.vis ?? point.visibility ?? 1) >= threshold;
const pointDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Detect the upper-body slide gesture from scale-independent body geometry.
 * Both wrists must reach the opposite side of the chest; absolute camera height
 * is deliberately ignored so sitting lower or moving the camera cannot trigger it.
 */
export function getRunnerArmCrossSignal(frame, {
  active = false,
  enterDistanceRatio = 0.82,
  exitDistanceRatio = 1.02,
} = {}) {
  const { ls, rs, lw, rw } = frame || {};
  if (![ls, rs, lw, rw].every((point) => pointVisible(point))) {
    return { matched: false, confidence: 0 };
  }

  const shoulderWidth = Number.isFinite(frame?.shoulderWidth) && frame.shoulderWidth > 0.001
    ? frame.shoulderWidth
    : pointDistance(ls, rs);
  if (shoulderWidth <= 0.001) return { matched: false, confidence: 0 };

  const shoulderMid = pointVisible(frame?.shoulderMid)
    ? frame.shoulderMid
    : { x: (ls.x + rs.x) * 0.5, y: (ls.y + rs.y) * 0.5 };
  const torsoHeight = pointVisible(frame?.hipMid)
    ? Math.max(shoulderWidth, Math.abs(frame.hipMid.y - shoulderMid.y))
    : shoulderWidth * 1.35;
  const distanceRatio = Math.max(
    pointDistance(lw, rs) / shoulderWidth,
    pointDistance(rw, ls) / shoulderWidth,
  );
  const distanceLimit = active ? exitDistanceRatio : enterDistanceRatio;
  const upperMargin = shoulderWidth * (active ? 0.24 : 0.16);
  const lowerMargin = Math.max(
    shoulderWidth * (active ? 1.08 : 0.94),
    torsoHeight * (active ? 0.82 : 0.72),
  );
  const wristsInChestBand = [lw, rw].every((wrist) => (
    wrist.y >= shoulderMid.y - upperMargin
    && wrist.y <= shoulderMid.y + lowerMargin
  ));
  const matched = wristsInChestBand && distanceRatio <= distanceLimit;
  const confidence = matched
    ? clamp(0.55 + ((distanceLimit - distanceRatio) / Math.max(0.001, distanceLimit)) * 0.45, 0, 1)
    : 0;
  return { matched, confidence };
}

/** Frame-rate-independent hold/release filter for the upper-body arm-cross gesture. */
export function updateRunnerArmCross({
  frame,
  state = null,
  dt = 1 / 60,
  enterHold = 0.13,
  exitHold = 0.1,
  valid = true,
} = {}) {
  const cleared = { active: false, enterTime: 0, exitTime: 0, confidence: 0, matched: false };
  if (!valid || !frame?.detected) return cleared;

  const wasActive = state?.active === true;
  const signal = getRunnerArmCrossSignal(frame, { active: wasActive });
  // Pose inference runs near 10 fps, so allow one real sample to contribute up
  // to 100 ms. Render-loop duplicates are filtered by FantasyRunnerPoseInput.
  const step = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.1);
  if (wasActive) {
    const exitTime = signal.matched ? 0 : (state?.exitTime || 0) + step;
    if (exitTime >= exitHold) return cleared;
    return {
      active: true,
      enterTime: 0,
      exitTime,
      confidence: signal.matched ? signal.confidence : (state?.confidence || 0),
      matched: signal.matched,
    };
  }

  const enterTime = signal.matched ? (state?.enterTime || 0) + step : 0;
  return {
    active: enterTime >= enterHold,
    enterTime: enterTime >= enterHold ? 0 : enterTime,
    exitTime: 0,
    confidence: signal.confidence,
    matched: signal.matched,
  };
}

export function updateRunnerCrouch({
  baseline = null,
  shoulderY,
  height = 720,
  wasCrouching = false,
  thresholdRatio = 0.035,
  releaseRatio = 0.018,
  alpha = 0.008,
  valid = true,
} = {}) {
  if (!valid || !Number.isFinite(shoulderY)) return { baseline, crouch: false };
  if (!Number.isFinite(baseline)) return { baseline: shoulderY, crouch: false };

  const delta = shoulderY - baseline;
  const threshold = height * (wasCrouching ? releaseRatio : thresholdRatio);
  const crouch = delta > threshold;
  return {
    baseline: crouch ? baseline : baseline * (1 - alpha) + shoulderY * alpha,
    crouch,
  };
}

/** Core state for the fantasy three-lane runner. Rendering and pose input stay outside this module. */
export class TempleRunnerController {
  constructor({
    laneCooldown = 0.34,
    speed = 8.2,
    maxSpeed = 13.6,
    acceleration = 0.072,
    laneThreshold = 0.13,
    laneRelease = 0.07,
  } = {}) {
    this.laneCooldownDuration = laneCooldown;
    this.baseSpeed = speed;
    this.maxSpeed = maxSpeed;
    this.acceleration = acceleration;
    this.laneThreshold = laneThreshold;
    this.laneRelease = laneRelease;
    this.reset();
  }

  reset() {
    this.lane = 1;
    this.laneCooldown = 0;
    this.jumpY = 0;
    this.jumpVelocity = 0;
    this.slide = 0;
    this.speed = this.baseSpeed;
    this.distance = 0;
    this.coins = 0;
    this.score = 0;
    this.collisions = 0;
    this.laneSwitches = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.multiplier = 1;
    this.perfectDodges = 0;
    this.danger = 0.14;
    this.stumble = 0;
    this.closeCalls = 0;
    this._scoreRemainder = 0;
    this._jumpHeld = false;
    this._leanDirection = 0;
  }

  applyInput({ lean = 0, jump = false, slide = false } = {}) {
    const leanValue = Number.isFinite(lean) ? clamp(lean, -1, 1) : 0;
    const direction = leanValue <= -this.laneThreshold ? -1 : leanValue >= this.laneThreshold ? 1 : 0;
    if (Math.abs(leanValue) <= this.laneRelease) this._leanDirection = 0;
    if (this.laneCooldown <= 0.001 && direction !== 0 && this._leanDirection === 0) {
      const nextLane = clamp(this.lane + direction, 0, 2);
      if (nextLane !== this.lane) this.laneSwitches += 1;
      this.lane = nextLane;
      this.laneCooldown = this.laneCooldownDuration;
      this._leanDirection = direction;
    }

    const wantsJump = jump === true;
    if (wantsJump && !this._jumpHeld && this.jumpY <= 0.001 && this.slide <= 0.001) {
      this.jumpVelocity = 7.35;
    }
    this._jumpHeld = wantsJump;
    if (slide && this.jumpY <= 0.08) this.slide = Math.max(this.slide, 0.62);
  }

  advance(dt = 1 / 60) {
    const delta = clamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.5);
    this.laneCooldown = Math.max(0, this.laneCooldown - delta);
    if (this.jumpVelocity !== 0 || this.jumpY > 0) {
      this.jumpY = Math.max(0, this.jumpY + this.jumpVelocity * delta);
      this.jumpVelocity -= 18.5 * delta;
      if (this.jumpY === 0) this.jumpVelocity = 0;
    }
    this.slide = Math.max(0, this.slide - delta);
    this.stumble = Math.max(0, this.stumble - delta);
    this.danger = Math.max(0.08, this.danger - delta * 0.018);
    this.speed = Math.min(this.maxSpeed, this.speed + delta * this.acceleration);
    this.distance += this.speed * delta;
    this._scoreRemainder += this.speed * delta * (2.2 + (this.multiplier - 1) * 0.18);
    const gained = Math.floor(this._scoreRemainder);
    this.score += gained;
    this._scoreRemainder -= gained;
  }

  _raiseCombo(amount = 1) {
    this.combo += amount;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.multiplier = Math.min(5, 1 + Math.floor(this.combo / 6));
  }

  _rewardDodge() {
    this._raiseCombo(2);
    this.perfectDodges += 1;
    this.danger = Math.max(0.08, this.danger - 0.065);
    this.score += 34 * this.multiplier;
    return 'dodged';
  }

  resolveChallenge({ obstacles = [] } = {}) {
    const normalized = obstacles.map((obstacle) => ({
      kind: obstacle?.kind || 'wall',
      lane: clamp(Math.trunc(obstacle?.lane), 0, 2),
    }));
    const obstacle = normalized.find((item) => item.lane === this.lane);
    if (!obstacle) return this._rewardDodge();
    const safe = obstacle.kind === 'low'
      ? (this.jumpY > 0.48 || this.jumpVelocity > 0)
      : obstacle.kind === 'overhead'
        ? this.slide > 0.12
        : false;
    if (safe) {
      return this._rewardDodge();
    }
    this.collisions += 1;
    this.combo = 0;
    this.multiplier = 1;
    this.stumble = 0.72;
    this.speed = Math.max(this.baseSpeed * 0.7, this.speed - 2.35);
    this.score = Math.max(0, this.score - 55);
    this.danger = Math.min(1, this.danger + 0.38);
    if (this.danger >= 0.98) {
      this.closeCalls += 1;
      this.danger = 0.64;
      this.speed = this.baseSpeed * 0.7;
      return 'caught';
    }
    return 'hit';
  }

  resolveObstacle({ kind = 'wall', lane = 1 } = {}) {
    return this.resolveChallenge({ obstacles: [{ kind, lane }] });
  }

  collectCoin(lane) {
    if (clamp(Math.trunc(lane), 0, 2) !== this.lane) return false;
    this.coins += 1;
    this._raiseCombo(1);
    this.score += 12 * this.multiplier;
    this.danger = Math.max(0.08, this.danger - 0.008);
    return true;
  }

  snapshot() {
    return {
      lane: this.lane,
      jumpY: this.jumpY,
      jumpVelocity: this.jumpVelocity,
      slide: this.slide,
      speed: this.speed,
      distance: this.distance,
      coins: this.coins,
      score: this.score,
      collisions: this.collisions,
      laneSwitches: this.laneSwitches,
      combo: this.combo,
      bestCombo: this.bestCombo,
      multiplier: this.multiplier,
      perfectDodges: this.perfectDodges,
      danger: this.danger,
      stumble: this.stumble,
      closeCalls: this.closeCalls,
      zone: Math.floor(this.distance / 110) % 3,
    };
  }
}
