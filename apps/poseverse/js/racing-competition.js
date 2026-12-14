import {
  RACING_LANE_CENTERS,
  getRacingRelativeDistance,
} from './racing-world-motion.js';

const RIVAL_BLUEPRINTS = Object.freeze([
  // The player occupies the centre of the front row. Two rivals launch from
  // the side lanes on the same line and the fourth car sits one safe car
  // length ahead, keeping the whole field visible in a single start zone.
  { id: 'NR-16', color: 0x2f7cff, accent: 0xbfd7ff, startDistance: 0, startLateralOffset: -3, baseSpeed: 26.8, targetGap: -2, lane: 0, laneInterval: 7.5 },
  { id: 'AX-09', color: 0xf0a22e, accent: 0xffe0a8, startDistance: 0, startLateralOffset: 3, baseSpeed: 27.4, targetGap: 3, lane: 2, laneInterval: 9.5 },
  { id: 'VX-21', color: 0xe9edf5, accent: 0x8ee7ff, startDistance: 5, baseSpeed: 28.0, targetGap: 8, lane: 1, laneInterval: 11.5 },
]);

export function createRacingCompetition() {
  return {
    elapsed: 0,
    playerPace: 12,
    position: 2,
    totalCars: RIVAL_BLUEPRINTS.length + 1,
    rivals: RIVAL_BLUEPRINTS.map((spec, index) => ({
      ...spec,
      seed: index * 1.73 + 0.8,
      distance: spec.startDistance,
      // Rivals launch from the grid with the player instead of starting at
      // full race velocity and immediately disappearing before turn one.
      speed: 0,
      targetLane: spec.lane,
      lateralOffset: Number.isFinite(spec.startLateralOffset)
        ? spec.startLateralOffset : RACING_LANE_CENTERS[spec.lane],
      lateralVelocity: 0,
      steeringAngle: 0,
      nextLaneDecisionAt: spec.laneInterval * (0.68 + index * 0.12),
    })),
  };
}

export function updateRacingCompetition(competition, playerDistance, deltaTime, weather = {}) {
  if (!competition) return null;
  const dt = Number.isFinite(deltaTime) ? Math.max(0, Math.min(0.1, deltaTime)) : 0;
  const player = Number.isFinite(playerDistance) ? Math.max(0, playerDistance) : 0;
  const grip = Number.isFinite(weather.grip) ? Math.max(0.65, Math.min(1, weather.grip)) : 1;
  const measuredPlayerPace = Number.isFinite(weather.playerSpeed)
    ? Math.max(12, Math.min(45, weather.playerSpeed)) : null;
  if (measuredPlayerPace != null) {
    competition.playerPace += (measuredPlayerPace - competition.playerPace) * Math.min(1, dt * 1.35);
  }
  const playerPace = Math.max(12, Number(competition.playerPace) || 27);
  const playerLateralOffset = Number.isFinite(weather.playerLateralOffset)
    ? weather.playerLateralOffset : 0;
  competition.elapsed += dt;

  for (let index = 0; index < competition.rivals.length; index += 1) {
    const rival = competition.rivals[index];
    const variation = Math.sin(competition.elapsed * 0.43 + rival.seed) * 0.42;
    const gap = getRacingRelativeDistance(rival.distance, player);
    // The target gap breathes slowly so opponents naturally pass and fall
    // back. Pace correction is bounded and hidden inside normal race flow.
    const targetGap = rival.targetGap
      + Math.sin(competition.elapsed * 0.2 + rival.seed * 1.7) * 7.5;
    const gapCorrection = Math.max(-3.2, Math.min(3.2, (targetGap - gap) * 0.16));
    let desiredSpeed = (playerPace + gapCorrection + variation) * (0.9 + grip * 0.1);
    if (gap > 40) desiredSpeed = Math.min(desiredSpeed, playerPace - 2.8);
    if (gap < -28) desiredSpeed = Math.max(desiredSpeed, playerPace + 2.2);
    const playerLateralGap = Math.abs(rival.lateralOffset - playerLateralOffset);
    if (Math.abs(gap) < 7.5 && playerLateralGap < 1.55) {
      const escapeLane = RACING_LANE_CENTERS.reduce((best, center, lane) => (
        Math.abs(center - playerLateralOffset)
          > Math.abs(RACING_LANE_CENTERS[best] - playerLateralOffset) ? lane : best
      ), 1);
      rival.targetLane = escapeLane;
      // Separate longitudinally while the lane change is developing; this
      // prevents repeated side-to-side contacts around the player.
      desiredSpeed = gap >= 0
        ? Math.max(desiredSpeed, playerPace + 2.4)
        : Math.min(desiredSpeed, Math.max(8, playerPace - 2.2));
    }

    if (competition.elapsed >= rival.nextLaneDecisionAt) {
      const direction = (Math.floor(rival.seed * 10 + competition.elapsed / rival.laneInterval) % 2) ? 1 : -1;
      const candidates = [
        Math.max(0, Math.min(2, rival.targetLane + direction)),
        Math.max(0, Math.min(2, rival.targetLane - direction)),
        rival.targetLane,
      ];
      const safeLane = candidates.find((lane) => {
        const playerClear = Math.abs(gap) >= 8
          || Math.abs(playerLateralOffset - RACING_LANE_CENTERS[lane]) >= 2.2;
        if (!playerClear) return false;
        return competition.rivals.every((other) => {
        if (other === rival) return true;
        const longitudinal = Math.abs(getRacingRelativeDistance(other.distance, rival.distance));
        const otherTarget = RACING_LANE_CENTERS[other.targetLane ?? other.lane ?? 1];
        return longitudinal >= 8 || Math.abs(otherTarget - RACING_LANE_CENTERS[lane]) >= 2.2;
        });
      });
      if (Number.isInteger(safeLane)) rival.targetLane = safeLane;
      rival.nextLaneDecisionAt += rival.laneInterval;
    }

    const front = competition.rivals
      .filter((other) => other !== rival)
      .map((other) => ({
        other,
        gap: getRacingRelativeDistance(other.distance, rival.distance),
        lateral: Math.abs(other.lateralOffset - rival.lateralOffset),
      }))
      .filter((entry) => entry.gap > 0 && entry.gap < 12 && entry.lateral < 1.45)
      .sort((left, right) => left.gap - right.gap)[0];
    if (front) {
      const followRatio = Math.max(0, Math.min(1, (front.gap - 3.2) / 8.8));
      desiredSpeed = Math.min(
        desiredSpeed,
        front.other.speed + (desiredSpeed - front.other.speed) * followRatio,
      );
    }

    rival.speed += (desiredSpeed - rival.speed) * Math.min(1, dt * 2.4);
    rival.distance += rival.speed * dt;

    const targetOffset = RACING_LANE_CENTERS[rival.targetLane];
    const difference = targetOffset - rival.lateralOffset;
    const maximumStep = 2.4 * dt;
    const lateralStep = Math.max(-maximumStep, Math.min(maximumStep, difference));
    rival.lateralOffset += lateralStep;
    rival.lateralVelocity = dt > 0 ? lateralStep / dt : 0;
    rival.steeringAngle = Math.max(-0.32, Math.min(0.32, difference * 0.09));
    rival.lane = RACING_LANE_CENTERS.reduce((best, center, lane) => (
      Math.abs(center - rival.lateralOffset) < Math.abs(RACING_LANE_CENTERS[best] - rival.lateralOffset)
        ? lane : best
    ), 1);
  }

  // Resolve the small residual error left by discrete time integration. This
  // keeps AI collision envelopes separated even while two cars cross lanes.
  for (let left = 0; left < competition.rivals.length; left += 1) {
    for (let right = left + 1; right < competition.rivals.length; right += 1) {
      const first = competition.rivals[left];
      const second = competition.rivals[right];
      const delta = getRacingRelativeDistance(second.distance, first.distance);
      const lateral = Math.abs(second.lateralOffset - first.lateralOffset);
      const safeLongitudinalGap = 2.7;
      if (Math.abs(delta) >= safeLongitudinalGap || lateral >= 1.2) continue;
      const correction = safeLongitudinalGap - Math.abs(delta);
      const trailing = delta >= 0 ? first : second;
      const leading = delta >= 0 ? second : first;
      trailing.distance -= correction;
      trailing.speed = Math.min(trailing.speed, Math.max(0, leading.speed - 0.35));
    }
  }

  competition.position = 1 + competition.rivals.filter((rival) => rival.distance > player).length;
  return competition;
}

export function getCompetitionSnapshot(competition) {
  if (!competition) return { position: 1, totalCars: 1, rivals: [] };
  return {
    position: competition.position,
    totalCars: competition.totalCars,
    rivals: competition.rivals.map(({
      id, color, accent, distance, speed, lane, targetLane,
      lateralOffset, lateralVelocity, steeringAngle,
    }) => ({
      id, color, accent, distance, speed, lane, targetLane,
      lateralOffset, lateralVelocity, steeringAngle,
    })),
  };
}
