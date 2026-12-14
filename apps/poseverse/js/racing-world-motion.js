import { RACING_TRACK_LENGTH, sampleRacingTrack } from './racing-track-path.js';
import { BODY_DIFFICULTY_PROFILES } from './racing-body-difficulty.js';

export const RACING_LANE_CENTERS = Object.freeze([-5, 0, 5]);
export const RACING_ASPHALT_HALF_WIDTH = 7.5;
export const RACING_DRIVABLE_HALF_WIDTH = 6.72;
export const RACING_VEHICLE_EULER_ORDER = 'YXZ';

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function wrapAngle(value) {
  return Math.atan2(Math.sin(finite(value)), Math.cos(finite(value)));
}

export function getRacingWheelDepthScale(radialHeight = 1, radialDepth = 1) {
  const height = Math.max(0.001, Math.abs(finite(radialHeight, 1)));
  const depth = Math.max(0.001, Math.abs(finite(radialDepth, 1)));
  return clamp(height / depth, 0.85, 1.35);
}

export function getRacingCurveSeverity(trackDistance = 0, lookAheadDistance = 28) {
  const startDistance = Math.max(0, finite(trackDistance));
  const previewDistance = clamp(finite(lookAheadDistance, 28), 8, 48);
  const samples = 4;
  let previousHeading = sampleRacingTrack(startDistance).heading;
  let accumulatedTurn = 0;
  for (let index = 1; index <= samples; index += 1) {
    const heading = sampleRacingTrack(startDistance + previewDistance * index / samples).heading;
    accumulatedTurn += Math.abs(wrapAngle(heading - previousHeading));
    previousHeading = heading;
  }
  return clamp(accumulatedTurn / 0.9, 0, 1);
}

export function getRacingControlProfile({
  controlMode = 'keyboard',
  trackDistance = 0,
  speed = 0,
  boost = 0,
  visibility = 1,
  bodyDifficulty = null,
} = {}) {
  const keyboard = controlMode === 'keyboard';
  const gesture = controlMode === 'gesture';
  const safeSpeed = clamp(finite(speed), 0, 3.5);
  const safeBoost = clamp(finite(boost), 0, 1);
  const visibilityPace = 0.94 + clamp(finite(visibility, 1), 0, 1) * 0.06;
  const curveSeverity = getRacingCurveSeverity(trackDistance);
  const basePace = keyboard
    ? 3 + safeSpeed * 13.2 + safeBoost * 6
    : 15 + safeSpeed * 7.8 + safeBoost * 5.5;
  const curvePaceScale = keyboard
    ? 1 - curveSeverity * 0.39
    : 1 - curveSeverity * 0.22;
  const bodyTuning = !keyboard ? BODY_DIFFICULTY_PROFILES[bodyDifficulty] : null;
  const baseBodyAssist = gesture ? 0.96 : 0.94;
  const difficultyShiftRate = bodyDifficulty === 'super-hard'
    ? 2.8 : bodyDifficulty === 'hard' ? 2.55 : 2.25;
  return {
    assisted: true,
    curveSeverity,
    forwardPace: basePace * visibilityPace * curvePaceScale * (bodyTuning?.paceScale ?? 1),
    steeringAssist: keyboard ? 0.94 : clamp(
      baseBodyAssist * (bodyTuning?.steeringAssistScale ?? 1),
      0,
      0.98,
    ),
    steeringScale: keyboard ? 0.72 : gesture ? 0.58 : 0.66,
    maximumSteeringAngle: keyboard ? 0.29 : 0.3,
    steeringResponse: keyboard ? 5.2 : 5.8,
    // Every accessible control mode selects a desired path. The tyre model
    // still resolves yaw/slip, but a noisy body or binary key is no longer
    // treated as a literal steering-wheel angle.
    digitalPathAssist: true,
    targetShiftRate: keyboard ? 3.05 : difficultyShiftRate,
    edgeSpeedRetain: keyboard ? 0.82 : (bodyTuning?.edgeSpeedRetain ?? 0.84),
  };
}

function nearestLane(lateralOffset) {
  let best = 1;
  let distance = Number.POSITIVE_INFINITY;
  RACING_LANE_CENTERS.forEach((center, index) => {
    const candidate = Math.abs(center - lateralOffset);
    if (candidate < distance) {
      distance = candidate;
      best = index;
    }
  });
  return best;
}

export function advanceRacingSteering(state = {}, controls = {}, deltaTime = 0) {
  const dt = clamp(finite(deltaTime), 0, 0.2);
  const steer = clamp(finite(controls.steer), -1, 1);
  const speed = clamp(finite(controls.speed, state.speed), 0, 3.5);
  const previousLane = Number.isInteger(state.lane) ? clamp(state.lane, 0, 2) : 1;
  let lateralOffset = clamp(
    finite(state.lateralOffset, RACING_LANE_CENTERS[previousLane]),
    -RACING_DRIVABLE_HALF_WIDTH,
    RACING_DRIVABLE_HALF_WIDTH,
  );
  let lateralVelocity = finite(state.lateralVelocity);
  let steeringAngle = finite(state.steeringAngle);
  let recentering = controls.reset === true || state.recentering === true;
  if (Math.abs(steer) > 0.001) recentering = false;
  let effectiveSteer = steer;

  if (recentering) {
    if (Math.abs(lateralOffset) < 0.035 && Math.abs(lateralVelocity) < 0.12) {
      lateralOffset = 0;
      lateralVelocity = 0;
      steeringAngle = 0;
      recentering = false;
    } else {
      effectiveSteer = clamp(-lateralOffset * 0.38 - lateralVelocity * 0.12, -1, 1);
    }
  }

  if (dt > 0 && (Math.abs(lateralOffset) > 0 || Math.abs(lateralVelocity) > 0 || Math.abs(effectiveSteer) > 0)) {
    const maximumLateralRate = 3.1 + speed * 0.9;
    const targetVelocity = effectiveSteer * maximumLateralRate;
    const response = 1 - Math.exp(-(Math.abs(effectiveSteer) > 0.001 ? 8.5 : 5.5) * dt);
    lateralVelocity += (targetVelocity - lateralVelocity) * response;
    const requestedOffset = lateralOffset + lateralVelocity * dt;
    const clampedOffset = clamp(
      requestedOffset,
      -RACING_DRIVABLE_HALF_WIDTH,
      RACING_DRIVABLE_HALF_WIDTH,
    );
    const edgeImpact = Math.abs(requestedOffset - clampedOffset) > 0.0001;
    lateralOffset = clampedOffset;
    if (edgeImpact && Math.sign(lateralVelocity) === Math.sign(requestedOffset)) {
      lateralVelocity = -Math.sign(requestedOffset) * Math.min(0.35, Math.abs(lateralVelocity) * 0.08);
    }
    const targetSteeringAngle = effectiveSteer * 0.36 + lateralVelocity * 0.018;
    steeringAngle += (targetSteeringAngle - steeringAngle) * (1 - Math.exp(-10 * dt));
    const lane = nearestLane(lateralOffset);
    return {
      ...state,
      lateralOffset,
      lateralVelocity,
      steeringAngle,
      recentering,
      lane,
      laneChanged: lane !== previousLane,
      edgeImpact,
    };
  }

  const lane = nearestLane(lateralOffset);
  return {
    ...state,
    lateralOffset,
    lateralVelocity,
    steeringAngle,
    recentering,
    lane,
    laneChanged: lane !== previousLane,
    edgeImpact: false,
  };
}

export function advanceRacingVehicleDynamics(state = {}, controls = {}, deltaTime = 0) {
  const dt = clamp(finite(deltaTime), 0, 0.2);
  const steer = clamp(finite(controls.steer), -1, 1);
  const forwardPace = clamp(finite(controls.forwardPace), 0, 68);
  const grip = clamp(finite(controls.grip, 1), 0.38, 1.08);
  const steeringAssist = clamp(finite(controls.steeringAssist), 0, 1);
  const steeringScale = clamp(finite(controls.steeringScale, 1), 0.45, 1.2);
  const maximumSteeringAngle = clamp(finite(controls.maximumSteeringAngle, 0.36), 0.2, 0.42);
  const steeringResponseRate = clamp(finite(controls.steeringResponse, 6.5), 1.5, 12);
  const digitalPathAssist = controls.digitalPathAssist === true;
  const sharedControlActive = controls.sharedControlActive === true;
  const targetShiftRate = clamp(finite(controls.targetShiftRate, 4.5), 1.5, 7);
  const previousLane = Number.isInteger(state.lane) ? clamp(state.lane, 0, 2) : 1;
  let trackDistance = Math.max(0, finite(state.trackDistance, state.distance));
  let pose = sampleRacingTrack(trackDistance);
  let vehicleHeading = wrapAngle(finite(state.vehicleHeading, pose.heading));
  let lateralOffset = clamp(
    finite(state.lateralOffset, RACING_LANE_CENTERS[previousLane]),
    -RACING_DRIVABLE_HALF_WIDTH,
    RACING_DRIVABLE_HALF_WIDTH,
  );
  let lateralVelocity = finite(state.lateralVelocity);
  let steeringAngle = finite(state.steeringAngle);
  let yawRate = finite(state.yawRate);
  let assistedSteer = finite(state.assistedSteer);
  let targetLateralOffset = clamp(
    finite(state.targetLateralOffset, lateralOffset),
    -RACING_DRIVABLE_HALF_WIDTH + 0.75,
    RACING_DRIVABLE_HALF_WIDTH - 0.75,
  );
  let headingError = wrapAngle(vehicleHeading - pose.heading);
  const wasInEdgeContact = state.edgeContact === true;
  let recentering = controls.reset === true || state.recentering === true;
  if (Math.abs(steer) > 0.001) recentering = false;
  let effectiveSteer = steer;

  if (digitalPathAssist && dt > 0) {
    if (Number.isFinite(controls.targetLateralOffset)) {
      const sharedTarget = clamp(
        controls.targetLateralOffset,
        -RACING_DRIVABLE_HALF_WIDTH + 0.75,
        RACING_DRIVABLE_HALF_WIDTH - 0.75,
      );
      const laneAttraction = clamp(finite(controls.laneAttraction, 0.28), 0.08, 0.65);
      targetLateralOffset += (sharedTarget - targetLateralOffset)
        * (1 - Math.exp(-laneAttraction * 9 * dt));
    } else {
      targetLateralOffset = clamp(
        targetLateralOffset + steer * targetShiftRate * dt,
        -RACING_DRIVABLE_HALF_WIDTH + 0.75,
        RACING_DRIVABLE_HALF_WIDTH - 0.75,
      );
    }
    if (controls.reset === true) targetLateralOffset = 0;
  }

  if (recentering) {
    if (
      Math.abs(lateralOffset) < 0.04
      && Math.abs(lateralVelocity) < 0.14
      && Math.abs(headingError) < 0.018
      && Math.abs(yawRate) < 0.08
    ) {
      lateralOffset = 0;
      lateralVelocity = 0;
      steeringAngle = 0;
      yawRate = 0;
      vehicleHeading = pose.heading;
      headingError = 0;
      recentering = false;
    } else {
      effectiveSteer = clamp(
        -lateralOffset * 0.22 + headingError * 1.15 - lateralVelocity * 0.045,
        -1,
        1,
      );
    }
  }

  if (!recentering && steeringAssist > 0) {
    const previewDistance = digitalPathAssist
      ? 8 + forwardPace * 0.3
      : 6 + forwardPace * 0.45;
    const previewHeading = sampleRacingTrack(trackDistance + previewDistance).heading;
    const pathError = targetLateralOffset - lateralOffset;
    const desiredHeading = digitalPathAssist
      ? wrapAngle(previewHeading - clamp(pathError * 0.04 - lateralVelocity * 0.02, -0.3, 0.3))
      : previewHeading;
    const guideError = wrapAngle(vehicleHeading - desiredHeading);
    const guideSteer = digitalPathAssist
      ? clamp(guideError * 1.35 - lateralVelocity * 0.018, -1, 1)
      : clamp(
        guideError * 1.2 - lateralOffset * 0.06 - lateralVelocity * 0.024,
        -0.9,
        0.9,
      );
    const assistAuthority = steeringAssist * (1 - Math.abs(steer) * 0.65);
    const requestedSteer = digitalPathAssist
      ? clamp(
        guideSteer * steeringAssist + (sharedControlActive ? steer * 0.42 : 0),
        -1,
        1,
      )
      : clamp(steer * steeringScale + guideSteer * assistAuthority, -1, 1);
    const assistResponse = 1 - Math.exp(-steeringResponseRate * dt);
    assistedSteer += (requestedSteer - assistedSteer) * assistResponse;
    effectiveSteer = assistedSteer;
  } else {
    assistedSteer = effectiveSteer;
  }

  if (dt > 0) {
    const targetSteeringAngle = effectiveSteer * maximumSteeringAngle;
    const steeringResponse = 1 - Math.exp(-(Math.abs(effectiveSteer) > 0.001 ? 9.5 : 6.2) * dt);
    steeringAngle += (targetSteeringAngle - steeringAngle) * steeringResponse;

    const wheelbase = 2.8;
    const targetYawRate = clamp(
      -Math.tan(steeringAngle) * forwardPace / wheelbase * 0.55,
      -1.85,
      1.85,
    );
    const yawResponse = 1 - Math.exp(-(4.6 + grip * 2.2) * dt);
    yawRate += (targetYawRate - yawRate) * yawResponse;
    vehicleHeading = wrapAngle(vehicleHeading + yawRate * dt);

    headingError = wrapAngle(vehicleHeading - pose.heading);
    const forwardAlignment = clamp(Math.cos(headingError), 0.16, 1);
    trackDistance += forwardPace * forwardAlignment * dt;
    pose = sampleRacingTrack(trackDistance);
    headingError = wrapAngle(vehicleHeading - pose.heading);

    // A small slip delay makes the body rotate before the tyre contact patch
    // fully changes trajectory. Lower weather grip extends the slide.
    const targetLateralVelocity = -Math.sin(headingError) * forwardPace;
    const lateralResponse = 1 - Math.exp(-(2.8 + grip * 3.6) * dt);
    lateralVelocity += (targetLateralVelocity - lateralVelocity) * lateralResponse;
    const requestedOffset = lateralOffset + lateralVelocity * dt;
    const clampedOffset = clamp(
      requestedOffset,
      -RACING_DRIVABLE_HALF_WIDTH,
      RACING_DRIVABLE_HALF_WIDTH,
    );
    const rawEdgeImpact = Math.abs(requestedOffset - clampedOffset) > 0.0001;
    const edgeImpact = rawEdgeImpact && !wasInEdgeContact;
    lateralOffset = clampedOffset;
    if (rawEdgeImpact) {
      const edgeDirection = Math.sign(requestedOffset) || Math.sign(lateralVelocity) || 1;
      if (Math.sign(lateralVelocity) === edgeDirection) {
        lateralVelocity = -edgeDirection * Math.max(
          0.55,
          Math.min(1.5, Math.abs(lateralVelocity) * 0.2),
        );
      }
      // Resolve the nose a few degrees back toward the road. Merely clamping
      // the old outward heading leaves the tyre force pushing into the wall
      // and reports another collision on every frame.
      headingError = edgeDirection * 0.1;
      vehicleHeading = wrapAngle(pose.heading + headingError);
      yawRate = edgeDirection * Math.max(0.08, Math.min(0.22, Math.abs(yawRate) * 0.2));
    }
    const edgeContact = rawEdgeImpact || (
      wasInEdgeContact
      && Math.abs(lateralOffset) >= RACING_DRIVABLE_HALF_WIDTH - 0.025
    );

    const lane = nearestLane(lateralOffset);
    const previousPace = finite(state.forwardPace, forwardPace);
    const longitudinalAcceleration = clamp((forwardPace - previousPace) / Math.max(dt, 1 / 120), -20, 20);
    return {
      ...state,
      trackDistance,
      distance: trackDistance,
      lateralOffset,
      lateralVelocity,
      steeringAngle,
      vehicleHeading,
      headingError,
      yawRate,
      slipAngle: Math.atan2(lateralVelocity, Math.max(1, forwardPace)),
      longitudinalAcceleration,
      forwardPace,
      assistedSteer,
      targetLateralOffset,
      recentering,
      lane,
      laneChanged: lane !== previousLane,
      edgeImpact,
      edgeContact,
    };
  }

  const lane = nearestLane(lateralOffset);
  return {
    ...state,
    trackDistance,
    distance: trackDistance,
    lateralOffset,
    lateralVelocity,
    steeringAngle,
    vehicleHeading,
    headingError,
    yawRate,
    slipAngle: Math.atan2(lateralVelocity, Math.max(1, forwardPace)),
    longitudinalAcceleration: 0,
    forwardPace,
    assistedSteer,
    targetLateralOffset,
    recentering,
    lane,
    laneChanged: lane !== previousLane,
    edgeImpact: false,
    edgeContact: state.edgeContact === true,
  };
}

export function getRacingRelativeDistance(objectDistance = 0, referenceDistance = 0, trackLength = RACING_TRACK_LENGTH) {
  let delta = finite(objectDistance) - finite(referenceDistance);
  const length = finite(trackLength, RACING_TRACK_LENGTH);
  if (length > 0) {
    delta = ((delta + length * 0.5) % length + length) % length - length * 0.5;
  }
  return Math.abs(delta) < 1e-9 ? 0 : delta;
}

export function detectRacingCollision(first = {}, second = {}, trackLength = RACING_TRACK_LENGTH) {
  const firstDistance = finite(first.distance, finite(first.trackDistance));
  const secondDistance = finite(second.distance, finite(second.trackDistance));
  const longitudinalDistance = Math.abs(getRacingRelativeDistance(
    secondDistance,
    firstDistance,
    trackLength,
  ));
  const lateralDistance = Math.abs(
    finite(second.lateralOffset, RACING_LANE_CENTERS[second.lane ?? 1] ?? 0)
      - finite(first.lateralOffset, RACING_LANE_CENTERS[first.lane ?? 1] ?? 0),
  );
  const longitudinalLimit = Math.max(0, finite(first.halfLength, 1.2))
    + Math.max(0, finite(second.halfLength, 1.2));
  const lateralLimit = Math.max(0, finite(first.halfWidth, 0.58))
    + Math.max(0, finite(second.halfWidth, 0.58));
  return {
    hit: longitudinalDistance <= longitudinalLimit && lateralDistance <= lateralLimit,
    longitudinalDistance,
    lateralDistance,
    longitudinalLimit,
    lateralLimit,
  };
}

export function detectSweptRacingCollision(
  firstStart = {},
  firstEnd = firstStart,
  secondStart = {},
  secondEnd = secondStart,
  trackLength = RACING_TRACK_LENGTH,
) {
  const length = finite(trackLength, RACING_TRACK_LENGTH);
  let startLongitudinal = getRacingRelativeDistance(
    finite(secondStart.distance, finite(secondStart.trackDistance)),
    finite(firstStart.distance, finite(firstStart.trackDistance)),
    length,
  );
  let endLongitudinal = getRacingRelativeDistance(
    finite(secondEnd.distance, finite(secondEnd.trackDistance)),
    finite(firstEnd.distance, finite(firstEnd.trackDistance)),
    length,
  );
  if (length > 0) {
    while (endLongitudinal - startLongitudinal > length * 0.5) endLongitudinal -= length;
    while (endLongitudinal - startLongitudinal < -length * 0.5) endLongitudinal += length;
  }
  const startLateral = finite(
    secondStart.lateralOffset,
    RACING_LANE_CENTERS[secondStart.lane ?? 1] ?? 0,
  ) - finite(firstStart.lateralOffset, RACING_LANE_CENTERS[firstStart.lane ?? 1] ?? 0);
  const endLateral = finite(
    secondEnd.lateralOffset,
    RACING_LANE_CENTERS[secondEnd.lane ?? 1] ?? 0,
  ) - finite(firstEnd.lateralOffset, RACING_LANE_CENTERS[firstEnd.lane ?? 1] ?? 0);
  const distanceToSegment = (start, end) => (
    Math.min(start, end) <= 0 && Math.max(start, end) >= 0
      ? 0
      : Math.min(Math.abs(start), Math.abs(end))
  );
  const longitudinalDistance = distanceToSegment(startLongitudinal, endLongitudinal);
  const lateralDistance = distanceToSegment(startLateral, endLateral);
  const longitudinalLimit = Math.max(0, finite(firstEnd.halfLength, finite(firstStart.halfLength, 1.2)))
    + Math.max(0, finite(secondEnd.halfLength, finite(secondStart.halfLength, 1.2)));
  const lateralLimit = Math.max(0, finite(firstEnd.halfWidth, finite(firstStart.halfWidth, 0.58)))
    + Math.max(0, finite(secondEnd.halfWidth, finite(secondStart.halfWidth, 0.58)));
  const overlapInterval = (start, end, limit) => {
    const delta = end - start;
    if (Math.abs(delta) < 1e-9) return Math.abs(start) <= limit ? [0, 1] : null;
    const first = (-limit - start) / delta;
    const second = (limit - start) / delta;
    const enter = Math.max(0, Math.min(first, second));
    const leave = Math.min(1, Math.max(first, second));
    return enter <= leave ? [enter, leave] : null;
  };
  const longitudinalInterval = overlapInterval(
    startLongitudinal,
    endLongitudinal,
    longitudinalLimit,
  );
  const lateralInterval = overlapInterval(startLateral, endLateral, lateralLimit);
  const hit = !!(
    longitudinalInterval
    && lateralInterval
    && Math.max(longitudinalInterval[0], lateralInterval[0])
      <= Math.min(longitudinalInterval[1], lateralInterval[1])
  );
  return {
    hit,
    longitudinalDistance,
    lateralDistance,
    longitudinalLimit,
    lateralLimit,
    startLongitudinal,
    endLongitudinal,
  };
}

export function getRacingTargetProfile(type = 'obstacle', kind = type) {
  if (type === 'coin') return { height: 0.78, halfLength: 0.48, halfWidth: 0.38 };
  if (type === 'boost') return { height: 0.03, halfLength: 0.62, halfWidth: 0.44 };
  if (type === 'sign') return { height: 0.6, halfLength: 0.36, halfWidth: 0.46 };
  if (type === 'curve') return { height: 0.12, halfLength: 0.46, halfWidth: 0.46 };
  if (kind === 'barrier') return { height: 0.02, halfLength: 0.28, halfWidth: 0.5 };
  if (kind === 'sign') return { height: 0.6, halfLength: 0.36, halfWidth: 0.46 };
  return { height: 0.24, halfLength: 0.28, halfWidth: 0.26 };
}

export function getRacingVehicleVisualYaw(
  heading = 0,
  steeringAngle = 0,
  noseAlongNegativeZ = false,
) {
  const modelAxisOffset = noseAlongNegativeZ ? Math.PI : 0;
  // Track +lateralOffset is the right-hand side vector. Three.js positive Y
  // rotation turns a +Z-facing model toward the opposite side, so the visual
  // yaw must subtract the gameplay steering angle.
  return finite(heading) + modelAxisOffset - clamp(finite(steeringAngle), -0.4, 0.4);
}

export function getRacingVehicleTransform(distance = 0, lateralOffset = 0) {
  const pose = sampleRacingTrack(distance);
  const horizontalLength = Math.max(0.0001, Math.hypot(pose.tangent.x, pose.tangent.z));
  const side = {
    x: -pose.tangent.z / horizontalLength,
    y: 0,
    z: pose.tangent.x / horizontalLength,
  };
  const lane = finite(lateralOffset);
  return {
    position: {
      x: pose.position.x + side.x * lane,
      // The GLB's positive banking lowers the +lane side. The previous plus
      // sign mirrored the crossfall, placing left/right-lane vehicles below
      // the asphalt and causing the chase camera to follow them underground.
      y: pose.position.y - Math.tan(pose.bankRadians) * lane,
      z: pose.position.z + side.z * lane,
    },
    tangent: { ...pose.tangent },
    side,
    heading: pose.heading,
    bankRadians: pose.bankRadians,
    distance: pose.distance,
    lap: pose.lap,
    progress: pose.progress,
    lateralOffset: lane,
  };
}

export function getRacingVehicleRideRootY(roadY = 0, tyreLowestLocalY = -0.03, clearance = 0.008) {
  return finite(roadY) + Math.max(0.002, finite(clearance, 0.008)) - finite(tyreLowestLocalY, -0.03);
}

/**
 * Samples the road under all four tyres. The Eclipse model points along local
 * +Z, so a rising road needs a negative Three.js X rotation to lift its nose.
 */
export function getRacingSuspensionPose(distance = 0, lateralOffset = 0, geometry = {}) {
  const wheelbase = clamp(finite(geometry.wheelbase, 1.335), 0.8, 3.2);
  const trackWidth = clamp(finite(geometry.trackWidth, 0.847), 0.55, 2.2);
  const halfWheelbase = wheelbase * 0.5;
  const halfTrack = trackWidth * 0.5;
  const centerDistance = Math.max(0, finite(distance));
  const contactDistance = (offset) => {
    const candidate = centerDistance + offset;
    return candidate < 0 ? candidate + RACING_TRACK_LENGTH : candidate;
  };
  const contact = (longitudinal, lateral) => (
    getRacingVehicleTransform(contactDistance(longitudinal), finite(lateralOffset) + lateral).position
  );
  // The imported GLB uses negative local X for its left wheels. Track
  // +lateral follows that same side after the model's yaw is applied.
  const contacts = {
    FL: contact(halfWheelbase, halfTrack),
    FR: contact(halfWheelbase, -halfTrack),
    RL: contact(-halfWheelbase, halfTrack),
    RR: contact(-halfWheelbase, -halfTrack),
  };
  const frontY = (contacts.FL.y + contacts.FR.y) * 0.5;
  const rearY = (contacts.RL.y + contacts.RR.y) * 0.5;
  const leftY = (contacts.FL.y + contacts.RL.y) * 0.5;
  const rightY = (contacts.FR.y + contacts.RR.y) * 0.5;
  const roadY = (frontY + rearY) * 0.5;
  const predicted = {
    FL: frontY + leftY - roadY,
    FR: frontY + rightY - roadY,
    RL: rearY + leftY - roadY,
    RR: rearY + rightY - roadY,
  };
  return {
    roadY,
    modelPitch: -Math.atan2(frontY - rearY, wheelbase),
    modelRoll: Math.atan2(rightY - leftY, trackWidth),
    contacts,
    wheelOffsets: {
      FL: contacts.FL.y - predicted.FL,
      FR: contacts.FR.y - predicted.FR,
      RL: contacts.RL.y - predicted.RL,
      RR: contacts.RR.y - predicted.RR,
    },
    wheelbase,
    trackWidth,
  };
}

export function getRacingChaseFrame(transform, {
  chaseDistance = 6.4,
  cameraHeight = 2.35,
  lookAhead = 5.2,
  focusHeight = 0.72,
} = {}) {
  const position = transform?.position || { x: 0, y: 0, z: 0 };
  const tangent = transform?.tangent || { x: 0, y: 0, z: -1 };
  const chase = Math.max(2.5, finite(chaseDistance, 6.4));
  const ahead = Math.max(1, finite(lookAhead, 5.2));
  return {
    position: {
      x: position.x - tangent.x * chase,
      y: position.y - tangent.y * chase + finite(cameraHeight, 2.35),
      z: position.z - tangent.z * chase,
    },
    focus: {
      x: position.x + tangent.x * ahead,
      y: position.y + tangent.y * ahead + finite(focusHeight, 0.72),
      z: position.z + tangent.z * ahead,
    },
  };
}

export function chooseRacingCameraClearanceMode({
  desiredDistance = 6.4,
  normalHitDistance = Number.POSITIVE_INFINITY,
  lowClearanceHitDistance = Number.POSITIVE_INFINITY,
  safetyMargin = 0.2,
  minimumTrailingDistance = 3.2,
} = {}) {
  const desired = Math.max(0.1, finite(desiredDistance, 6.4));
  const margin = Math.max(0, finite(safetyMargin, 0.2));
  const clearance = (hitDistance) => Number.isFinite(hitDistance)
    ? Math.max(0, Math.min(desired, hitDistance - margin))
    : desired;
  const normalClearance = clearance(normalHitDistance);
  const lowClearance = clearance(lowClearanceHitDistance);
  const required = Math.min(
    Math.max(2.5, finite(minimumTrailingDistance, 4.5)),
    desired * 0.78,
  );
  const useLowClearance = normalClearance < required && lowClearance >= required;
  return {
    mode: useLowClearance ? 'low-clearance' : 'chase',
    safeDistance: useLowClearance ? lowClearance : normalClearance,
    normalClearance,
    lowClearance,
    requiredClearance: required,
  };
}

export function getRacingRoadTargetVisualYaw(type = '', currentYaw = 0) {
  // Coins and boost pads are painted road furniture. Their parent follows the
  // sampled track heading, so rotating the visual child makes the arrows point
  // sideways and reads as a vehicle with a broken nose direction.
  if (type === 'coin' || type === 'boost') return 0;
  return finite(currentYaw);
}

export function isRacingCameraOccluderName(name = '') {
  // The collision GLB already represents the drivable ribbon. Visual road
  // skins are broad meshes that a banked camera ray can enter from below,
  // producing a false hit immediately behind the car. Structural meshes still
  // participate, as do COL_* proxies from the dedicated collision model.
  return !/^(?:Track_(?:Deck|Asphalt)|GravelRunoff_|Curb_|TrackLimitWhite_|LaneDash_|PitLane$|PitCurb_|PitBoundarySolid_|RuntimeStartGrid_)/i
    .test(String(name));
}

export function getRacingTrackObjectTransform(distance = 0, laneIndex = 1, height = 0) {
  const clampedLane = Math.max(0, Math.min(2, Math.trunc(finite(laneIndex, 1))));
  const transform = getRacingVehicleTransform(distance, RACING_LANE_CENTERS[clampedLane]);
  return {
    ...transform,
    position: { ...transform.position, y: transform.position.y + finite(height) },
  };
}
