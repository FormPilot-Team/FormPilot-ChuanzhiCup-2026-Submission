export const BASIC_RACING_LANE_CENTERS = Object.freeze([-1.35, 0, 1.35]);

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

export function getBasicLaneDirection(controls = {}, enterThreshold = 0.12) {
  const laneIntent = Number.isInteger(controls.laneIntent)
    ? clamp(controls.laneIntent, -1, 1) : 0;
  if (laneIntent !== 0) return laneIntent;
  const steer = clamp(finite(controls.steer), -1, 1);
  if (steer <= -Math.abs(enterThreshold)) return -1;
  if (steer >= Math.abs(enterThreshold)) return 1;
  return 0;
}

export function getBasicLaneFromPalmPosition(controls = {}, {
  leftBoundary = 0.42,
  rightBoundary = 0.58,
} = {}) {
  if (controls.mode !== 'gesture' || controls.tracking !== true || controls.openPalm !== true
    || !Number.isFinite(controls.palmX)) {
    return null;
  }
  const palmX = clamp(controls.palmX, 0, 1);
  if (palmX < leftBoundary) return 0;
  if (palmX > rightBoundary) return 2;
  return 1;
}

// Keyboard steering is an explicit lane command: one fresh key press moves
// one adjacent target lane. Holding a key only keeps the current target.
export function updateKeyboardLaneTarget(state = {}, controls = {}) {
  const currentLane = Number.isInteger(state.keyboardTargetLane)
    ? clamp(state.keyboardTargetLane, 0, BASIC_RACING_LANE_CENTERS.length - 1)
    : Number.isInteger(state.lane)
      ? clamp(state.lane, 0, BASIC_RACING_LANE_CENTERS.length - 1)
      : 1;
  const eventId = Number.isFinite(controls.steerEventId)
    ? Math.max(0, Math.trunc(controls.steerEventId)) : 0;
  const previousEventId = Number.isFinite(state.lastKeyboardSteerEventId)
    ? Math.max(0, Math.trunc(state.lastKeyboardSteerEventId)) : eventId;
  const direction = Number.isInteger(controls.steerEventDirection)
    ? clamp(controls.steerEventDirection, -1, 1) : 0;
  const hasNewEvent = eventId > previousEventId && direction !== 0;
  const targetLane = hasNewEvent
    ? clamp(currentLane + direction, 0, BASIC_RACING_LANE_CENTERS.length - 1)
    : currentLane;
  return {
    targetLane,
    targetLateralOffset: BASIC_RACING_LANE_CENTERS[targetLane],
    inputDirection: hasNewEvent ? direction : 0,
    changed: hasNewEvent && targetLane !== currentLane,
    eventId,
  };
}

export function updateBasicLaneCommand(state = {}, controls = {}, {
  enterThreshold = 0.12,
  releaseThreshold = 0.055,
} = {}) {
  const currentLane = Number.isInteger(state.basicTargetLane)
    ? clamp(state.basicTargetLane, 0, BASIC_RACING_LANE_CENTERS.length - 1)
    : Number.isInteger(state.lane)
      ? clamp(state.lane, 0, BASIC_RACING_LANE_CENTERS.length - 1)
      : 1;
  const rawSteer = clamp(finite(controls.steer), -1, 1);
  const explicitIntent = Number.isInteger(controls.laneIntent)
    ? clamp(controls.laneIntent, -1, 1) : 0;
  const absolutePalmLane = getBasicLaneFromPalmPosition(controls);
  const released = explicitIntent === 0 && Math.abs(rawSteer) <= releaseThreshold;
  const previousDirection = Number.isInteger(state.basicLaneInputDirection)
    ? clamp(state.basicLaneInputDirection, -1, 1) : 0;
  const direction = getBasicLaneDirection(controls, enterThreshold);
  let activeDirection = released ? 0 : previousDirection;
  let targetLane = currentLane;
  let changed = false;

  // In basic gesture mode the hand's absolute horizontal position selects the
  // lane: left side -> left lane, centre -> middle lane, right side -> right
  // lane. This is intentionally independent from the hard-mode steer axis.
  if (absolutePalmLane !== null) {
    targetLane = absolutePalmLane;
    changed = targetLane !== currentLane;
    activeDirection = targetLane === currentLane ? 0 : Math.sign(targetLane - currentLane);
  // Gesture laneIntent is a discrete movement pulse. Every pulse is a new
  // command, including two consecutive pulses in the same direction. This
  // lets left-left and right-right traverse adjacent lanes without a neutral
  // return between movements.
  } else if (explicitIntent !== 0) {
    const nextLane = clamp(currentLane + explicitIntent, 0, BASIC_RACING_LANE_CENTERS.length - 1);
    changed = nextLane !== currentLane;
    targetLane = nextLane;
    activeDirection = explicitIntent;
  } else if (direction !== 0 && (activeDirection === 0 || activeDirection !== direction)) {
    const nextLane = clamp(currentLane + direction, 0, BASIC_RACING_LANE_CENTERS.length - 1);
    changed = nextLane !== currentLane;
    targetLane = nextLane;
    activeDirection = direction;
  }

  return {
    targetLane,
    targetLateralOffset: BASIC_RACING_LANE_CENTERS[targetLane],
    inputDirection: activeDirection,
    changed,
  };
}

export function advanceBasicLaneVehicle(state = {}, command = {}, forwardPace = 0, deltaTime = 0) {
  const dt = clamp(finite(deltaTime), 0, 0.2);
  const targetLane = Number.isInteger(command.targetLane)
    ? clamp(command.targetLane, 0, BASIC_RACING_LANE_CENTERS.length - 1)
    : Number.isInteger(state.lane) ? clamp(state.lane, 0, BASIC_RACING_LANE_CENTERS.length - 1) : 1;
  const targetLateralOffset = BASIC_RACING_LANE_CENTERS[targetLane];
  let lateralOffset = finite(state.lateralOffset, BASIC_RACING_LANE_CENTERS[state.lane ?? 1] || 0);
  let lateralVelocity = finite(state.lateralVelocity);
  let steeringAngle = finite(state.steeringAngle);
  const safePace = clamp(finite(forwardPace), 0, 68);

  if (dt > 0) {
    const error = targetLateralOffset - lateralOffset;
    const desiredVelocity = clamp(error * 5.2, -9.5, 9.5);
    const velocityResponse = 1 - Math.exp(-9.5 * dt);
    lateralVelocity += (desiredVelocity - lateralVelocity) * velocityResponse;
    lateralOffset += lateralVelocity * dt;
    if (Math.abs(error) < 0.025 && Math.abs(lateralVelocity) < 0.16) {
      lateralOffset = targetLateralOffset;
      lateralVelocity = 0;
    }
    const targetSteeringAngle = clamp(lateralVelocity * 0.045, -0.28, 0.28);
    steeringAngle += (targetSteeringAngle - steeringAngle) * (1 - Math.exp(-11 * dt));
  }

  const trackDistance = Math.max(0, finite(state.trackDistance, state.distance)) + safePace * dt;
  const laneChanged = command.changed === true;
  return {
    ...state,
    trackDistance,
    distance: trackDistance,
    lateralOffset,
    lateralVelocity,
    steeringAngle,
    vehicleHeading: 0,
    headingError: 0,
    yawRate: 0,
    slipAngle: Math.atan2(lateralVelocity, Math.max(1, safePace)),
    longitudinalAcceleration: dt > 0
      ? clamp((safePace - finite(state.forwardPace, safePace)) / Math.max(dt, 1 / 120), -20, 20)
      : 0,
    forwardPace: safePace,
    assistedSteer: command.inputDirection || 0,
    targetLateralOffset,
    recentering: false,
    lane: targetLane,
    laneChanged,
    edgeImpact: false,
    edgeContact: false,
  };
}
