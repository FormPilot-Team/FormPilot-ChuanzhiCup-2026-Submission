import {
  RACING_DRIVABLE_HALF_WIDTH,
  RACING_LANE_CENTERS,
  getRacingRelativeDistance,
} from './racing-world-motion.js';

const clamp = (value, minimum = 0, maximum = 1) => (
  Math.max(minimum, Math.min(maximum, Number(value) || 0))
);
const lerp = (from, to, amount) => from + (to - from) * clamp(amount);

function nearestLaneIndex(lateralOffset = 0) {
  return RACING_LANE_CENTERS.reduce((best, center, index) => (
    Math.abs(center - lateralOffset) < Math.abs(RACING_LANE_CENTERS[best] - lateralOffset)
      ? index : best
  ), 1);
}

function predictionDirection(prediction = {}) {
  if (!['weak', 'strong'].includes(prediction.execution)) return 0;
  if (prediction.intent === 'left') return -1;
  if (prediction.intent === 'right') return 1;
  return 0;
}

function objectRiskAtPath(player = {}, object = {}, targetLateralOffset = 0, horizonSeconds = 0.5) {
  const playerDistance = Number(player.trackDistance ?? player.distance) || 0;
  const playerLateral = Number(player.lateralOffset) || 0;
  const playerSpeed = Math.max(0, Number(player.speedMps ?? player.forwardPace) || 0);
  const objectDistance = Number(object.trackDistance ?? object.distance) || 0;
  const objectLateral = Number(object.lateralOffset) || 0;
  const objectSpeed = Math.max(0, Number(object.speed) || 0);
  const objectLateralVelocity = Number(object.lateralVelocity) || 0;
  const longitudinalLimit = 1.25 + Math.max(0.25, Number(object.halfLength) || 1.15);
  const lateralLimit = 0.58 + Math.max(0.2, Number(object.halfWidth) || 0.55);
  let maximumRisk = 0;
  let closestClearance = Number.POSITIVE_INFINITY;

  for (let step = 0; step <= 6; step += 1) {
    const progress = step / 6;
    const time = horizonSeconds * progress;
    const projectedPlayerDistance = playerDistance + playerSpeed * time;
    const projectedObjectDistance = objectDistance + objectSpeed * time;
    const longitudinal = getRacingRelativeDistance(
      projectedObjectDistance,
      projectedPlayerDistance,
    );
    if (longitudinal < -longitudinalLimit * 1.4 || longitudinal > 20) continue;
    const projectedPlayerLateral = lerp(playerLateral, targetLateralOffset, progress * 0.9);
    const projectedObjectLateral = objectLateral + objectLateralVelocity * time;
    const lateral = Math.abs(projectedObjectLateral - projectedPlayerLateral);
    const longitudinalClearance = Math.abs(longitudinal) - longitudinalLimit;
    const lateralClearance = lateral - lateralLimit;
    closestClearance = Math.min(closestClearance, Math.max(longitudinalClearance, lateralClearance));
    const longitudinalRisk = 1 - clamp(longitudinalClearance / 8);
    const lateralRisk = 1 - clamp(lateralClearance / 2.4);
    maximumRisk = Math.max(maximumRisk, longitudinalRisk * lateralRisk);
  }

  return { risk: clamp(maximumRisk), clearance: closestClearance };
}

/** Predicts 500 ms of edge, obstacle, and rival collision risk for a requested path. */
export function predictRacingCollisionRisk({
  player = {},
  objects = [],
  requestedTargetLateralOffset = 0,
  horizonSeconds = 0.5,
} = {}) {
  const currentLateral = clamp(
    player.lateralOffset,
    -RACING_DRIVABLE_HALF_WIDTH,
    RACING_DRIVABLE_HALF_WIDTH,
  );
  const requestedTarget = clamp(
    requestedTargetLateralOffset,
    -RACING_DRIVABLE_HALF_WIDTH + 0.75,
    RACING_DRIVABLE_HALF_WIDTH - 0.75,
  );
  const candidates = [...new Set([
    requestedTarget,
    currentLateral,
    ...RACING_LANE_CENTERS,
  ].map((value) => Number(value.toFixed(3))))];

  const evaluate = (candidate) => {
    const edgeMargin = RACING_DRIVABLE_HALF_WIDTH - Math.abs(candidate);
    const edgeRisk = 1 - clamp((edgeMargin - 0.55) / 1.15);
    let collisionRisk = 0;
    let cause = edgeRisk > 0 ? 'edge' : null;
    let closestClearance = Number.POSITIVE_INFINITY;
    for (const object of objects) {
      if (!object || object.dead === true || object.hit === true) continue;
      const projected = objectRiskAtPath(player, object, candidate, horizonSeconds);
      if (projected.risk > collisionRisk) {
        collisionRisk = projected.risk;
        cause = object.kind || object.type || 'traffic';
      }
      closestClearance = Math.min(closestClearance, projected.clearance);
    }
    return {
      targetLateralOffset: candidate,
      probability: clamp(Math.max(edgeRisk, collisionRisk)),
      cause,
      closestClearance,
    };
  };

  const requested = evaluate(requestedTarget);
  const evaluated = candidates.map(evaluate);
  const safest = evaluated.reduce((best, candidate) => {
    const candidateCost = candidate.probability
      + Math.abs(candidate.targetLateralOffset - requestedTarget) * 0.024
      + Math.abs(candidate.targetLateralOffset - currentLateral) * 0.008;
    const bestCost = best.probability
      + Math.abs(best.targetLateralOffset - requestedTarget) * 0.024
      + Math.abs(best.targetLateralOffset - currentLateral) * 0.008;
    return candidateCost < bestCost ? candidate : best;
  }, evaluated[0]);

  return {
    horizonMs: horizonSeconds * 1000,
    collisionProbability: requested.probability,
    cause: requested.cause,
    closestClearance: requested.closestClearance,
    requestedTargetLateralOffset: requestedTarget,
    safeTargetLateralOffset: safest.targetLateralOffset,
    safePathRisk: safest.probability,
    safeSteer: clamp((safest.targetLateralOffset - currentLateral) / 5, -1, 1),
    candidates: evaluated,
  };
}

export function computeSharedAssistWeight({
  playerSkill = 0.5,
  predictionConfidence = 0,
  collisionRisk = 0,
  curveSeverity = 0,
  speedMps = 0,
} = {}) {
  const noviceAssist = (1 - clamp(playerSkill)) * 0.3;
  const riskAssist = clamp(collisionRisk) * 0.36;
  const environmentAssist = clamp(curveSeverity) * 0.07 + clamp(speedMps / 45) * 0.05;
  const uncertainInputAssist = (1 - clamp(predictionConfidence)) * 0.035;
  return clamp(0.12 + noviceAssist + riskAssist + environmentAssist + uncertainInputAssist, 0.12, 0.7);
}

/**
 * High-level shared controller. Player/prediction choose a desired route;
 * world risk supplies a safe route; the low-level tyre model follows the
 * resulting soft path without taking event authority away from the player.
 */
export class PredictiveSharedController {
  constructor() {
    this.reset();
  }

  reset() {
    this.playerSkill = 0.48;
    this.assistWeight = 0.3;
    this.desiredLane = 1;
    this.intentArmed = true;
    this.lastCollisions = 0;
    this.elapsed = 0;
    this.lastRisk = 0;
    this.nearMissCandidate = null;
    this.nearMissCooldownUntil = 0;
    this.safetyTargetLateralOffset = null;
    return this.snapshot();
  }

  update({
    city = {},
    controls = {},
    objects = [],
    curveSeverity = 0,
    speedMps = city.forwardPace,
    deltaTime = 0,
  } = {}) {
    const dt = clamp(deltaTime, 0, 0.2);
    this.elapsed += dt;
    const collisions = Math.max(0, Math.trunc(Number(city.collisions) || 0));
    const newCollisions = Math.max(0, collisions - this.lastCollisions);
    this.lastCollisions = collisions;

    const trackingQuality = controls.quality?.trackingQuality;
    const steeringStability = controls.quality?.steeringStability;
    const qualityValues = [trackingQuality, steeringStability]
      .filter((metric) => metric?.status === 'ok' && Number.isFinite(metric.score))
      .map((metric) => clamp(metric.score));
    const observedSkill = qualityValues.length
      ? qualityValues.reduce((sum, value) => sum + value, 0) / qualityValues.length
      : this.playerSkill;
    this.playerSkill += (observedSkill - this.playerSkill) * Math.min(1, dt * 0.8);
    if (newCollisions > 0) this.playerSkill = clamp(this.playerSkill - newCollisions * 0.08);
    else if (controls.tracking === true) this.playerSkill = clamp(this.playerSkill + dt * 0.0012);

    const prediction = controls.racingPrediction || {};
    const predictedDirection = predictionDirection(prediction);
    const playerSteer = clamp(city.steer, -1, 1);
    const liveDirection = Math.abs(Number(controls.steer) || 0) >= 0.22
      ? Math.sign(Number(controls.steer)) : 0;
    const requestedDirection = liveDirection || predictedDirection;
    if (!requestedDirection) this.intentArmed = true;
    if (this.intentArmed && requestedDirection) {
      const currentLane = nearestLaneIndex(city.lateralOffset);
      this.desiredLane = clamp(currentLane + requestedDirection, 0, RACING_LANE_CENTERS.length - 1);
      this.intentArmed = false;
    }
    if (!Number.isInteger(this.desiredLane)) this.desiredLane = nearestLaneIndex(city.lateralOffset);
    const requestedTargetLateralOffset = RACING_LANE_CENTERS[this.desiredLane];
    const risk = predictRacingCollisionRisk({
      player: { ...city, speedMps },
      objects,
      requestedTargetLateralOffset,
    });
    if (Number.isFinite(this.safetyTargetLateralOffset)) {
      const previousSafetyPath = risk.candidates.find((candidate) => (
        Math.abs(candidate.targetLateralOffset - this.safetyTargetLateralOffset) < 0.01
      ));
      if (previousSafetyPath && previousSafetyPath.probability <= risk.safePathRisk + 0.14) {
        risk.safeTargetLateralOffset = previousSafetyPath.targetLateralOffset;
        risk.safePathRisk = previousSafetyPath.probability;
        risk.safeSteer = clamp(
          (previousSafetyPath.targetLateralOffset - (Number(city.lateralOffset) || 0)) / 5,
          -1,
          1,
        );
      }
    }
    const predictionConfidence = Number.isFinite(prediction.intentConfidence)
      ? prediction.intentConfidence : Number(prediction.confidence) || 0;
    const targetAssist = computeSharedAssistWeight({
      playerSkill: this.playerSkill,
      predictionConfidence,
      collisionRisk: risk.collisionProbability,
      curveSeverity,
      speedMps,
    });
    this.assistWeight += (targetAssist - this.assistWeight) * Math.min(1, dt * 4.5 + 0.08);

    const safetyActive = risk.collisionProbability >= 0.18
      && (risk.safePathRisk + 0.08 < risk.collisionProbability || risk.safePathRisk >= 0.45);
    if (safetyActive) this.safetyTargetLateralOffset = risk.safeTargetLateralOffset;
    else if (risk.collisionProbability < 0.12) this.safetyTargetLateralOffset = null;
    const safeControl = safetyActive ? risk.safeSteer : playerSteer;
    const effectiveAssist = safetyActive ? this.assistWeight : 0;
    const finalSteer = clamp(
      playerSteer * (1 - effectiveAssist) + safeControl * effectiveAssist,
      -1,
      1,
    );
    const safetyPathAuthority = clamp(
      this.assistWeight + risk.collisionProbability * 0.22,
      0,
      0.82,
    );
    const targetLateralOffset = safetyActive
      ? lerp(requestedTargetLateralOffset, risk.safeTargetLateralOffset, safetyPathAuthority)
      : requestedTargetLateralOffset;
    const brakeAssist = safetyActive && risk.collisionProbability >= 0.42
      ? clamp(
        risk.collisionProbability * 0.86 + risk.safePathRisk * 0.1,
        0,
        0.9,
      )
      : 0;
    let nearMissEvent = null;
    if (
      !this.nearMissCandidate
      && this.elapsed >= this.nearMissCooldownUntil
      && safetyActive
      && risk.collisionProbability >= 0.4
      && risk.safePathRisk + 0.08 < risk.collisionProbability
    ) {
      this.nearMissCandidate = {
        startedAt: this.elapsed,
        collisionCount: collisions,
        peakRisk: risk.collisionProbability,
        cause: risk.cause,
      };
    }
    if (this.nearMissCandidate) {
      this.nearMissCandidate.peakRisk = Math.max(
        this.nearMissCandidate.peakRisk,
        risk.collisionProbability,
      );
      if (collisions > this.nearMissCandidate.collisionCount) {
        this.nearMissCandidate = null;
        this.nearMissCooldownUntil = this.elapsed + 1.2;
      } else if (risk.collisionProbability < 0.12 && this.lastRisk >= 0.25) {
        nearMissEvent = {
          type: 'predictive-near-miss',
          label: 'PERFECT DODGE',
          score: 120,
          peakRisk: this.nearMissCandidate.peakRisk,
          cause: this.nearMissCandidate.cause,
        };
        this.nearMissCandidate = null;
        this.nearMissCooldownUntil = this.elapsed + 2.5;
      } else if (this.elapsed - this.nearMissCandidate.startedAt > 2.2) {
        this.nearMissCandidate = null;
      }
    }
    this.lastRisk = risk.collisionProbability;

    this.lastSnapshot = {
      playerIntent: playerSteer,
      predictedIntent: prediction.intent || 'neutral',
      predictionExecution: prediction.execution || 'ignore',
      predictionConfidence: clamp(predictionConfidence),
      playerSkill: this.playerSkill,
      playerWeight: 1 - this.assistWeight,
      assistWeight: this.assistWeight,
      safetyActive,
      safeControl,
      finalSteer,
      brakeAssist,
      nearMissOpportunity: this.nearMissCandidate !== null,
      nearMissEvent,
      desiredLane: this.desiredLane,
      targetLateralOffset,
      laneAttraction: safetyActive
        ? clamp(0.34 + this.assistWeight * 0.45, 0.42, 0.64)
        : clamp(0.16 + this.assistWeight * 0.42, 0.18, 0.46),
      risk,
    };
    return this.snapshot();
  }

  snapshot() {
    return this.lastSnapshot ? {
      ...this.lastSnapshot,
      risk: { ...this.lastSnapshot.risk },
    } : {
      playerIntent: 0,
      predictedIntent: 'neutral',
      predictionExecution: 'ignore',
      predictionConfidence: 0,
      playerSkill: this.playerSkill,
      playerWeight: 1 - this.assistWeight,
      assistWeight: this.assistWeight,
      safetyActive: false,
      safeControl: 0,
      finalSteer: 0,
      brakeAssist: 0,
      nearMissOpportunity: false,
      nearMissEvent: null,
      desiredLane: this.desiredLane,
      targetLateralOffset: RACING_LANE_CENTERS[this.desiredLane],
      laneAttraction: 0.28,
      risk: {
        horizonMs: 500,
        collisionProbability: 0,
        cause: null,
        safePathRisk: 0,
        safeTargetLateralOffset: RACING_LANE_CENTERS[this.desiredLane],
      },
    };
  }
}
