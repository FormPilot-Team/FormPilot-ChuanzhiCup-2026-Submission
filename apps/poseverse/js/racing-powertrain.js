const DEFAULTS = Object.freeze({
  massKg: 1120,
  wheelRadiusM: 0.34,
  finalDrive: 3.55,
  drivetrainEfficiency: 0.88,
  idleRpm: 900,
  redlineRpm: 8400,
  shiftUpRpm: 7600,
  shiftDownRpm: 2700,
  peakTorqueNm: 475,
  brakeForceN: 15500,
  rollingResistance: 0.015,
  dragArea: 0.72,
  maximumSpeedMps: 68,
  maximumAccelerationMps2: 8.2,
  gearRatios: Object.freeze([3.2, 2.25, 1.68, 1.32, 1.08, 0.9]),
});

const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, Number(value) || 0));

function torqueCurve(rpm, config = DEFAULTS) {
  const normalized = clamp((rpm - config.idleRpm) / (config.redlineRpm - config.idleRpm), 0, 1);
  if (normalized < 0.5) return 0.72 + normalized * 0.56;
  return 1 - (normalized - 0.5) * 0.46;
}

function wheelRpm(speedMps, wheelRadiusM) {
  return Math.max(0, speedMps) / Math.max(0.1, 2 * Math.PI * wheelRadiusM) * 60;
}

export function createRacingPowertrainState(overrides = {}) {
  return {
    speedMps: 0,
    rpm: DEFAULTS.idleRpm,
    gear: 1,
    throttle: 0,
    brake: 0,
    engineTorqueNm: 0,
    driveForceN: 0,
    accelerationMps2: 0,
    wheelSlip: 0,
    engineLoad: 0,
    shifting: false,
    shiftTimer: 0,
    shiftCooldown: 0,
    shiftKick: 0,
    shifted: false,
    ...overrides,
  };
}

export function advanceRacingPowertrain(state = {}, input = {}, deltaTime = 0, config = DEFAULTS) {
  const dt = clamp(deltaTime, 0, 0.1);
  const current = { ...createRacingPowertrainState(), ...state };
  const targetSpeed = clamp(input.targetSpeedMps, 0, config.maximumSpeedMps);
  const grip = clamp(input.grip ?? 1, 0.45, 1.08);
  const boost = clamp(input.boost, 0, 1);
  const requestedThrottle = clamp(input.throttle, 0, 1);
  const requestedBrake = clamp(input.brake, 0, 1);
  const assistedThrottle = input.assistedThrottle !== false;
  const steeringLoad = clamp(Math.abs(Number(input.steer) || 0) * current.speedMps / 55, 0, 0.72);
  const previousSpeed = clamp(current.speedMps, 0, config.maximumSpeedMps);
  let speedMps = previousSpeed;
  let gear = Math.round(clamp(current.gear, 1, config.gearRatios.length));
  let shiftTimer = Math.max(0, Number(current.shiftTimer) || 0);
  let shiftCooldown = Math.max(0, Number(current.shiftCooldown) || 0);
  let shiftKick = clamp(current.shiftKick, 0, 1);
  let shifted = false;

  if (input.hold === true) {
    const heldThrottle = requestedThrottle * 0.4;
    const heldRpm = config.idleRpm + heldThrottle * 2600;
    return {
      ...current,
      speedMps: 0,
      rpm: current.rpm + (heldRpm - current.rpm) * (1 - Math.exp(-5 * dt)),
      throttle: heldThrottle,
      brake: 1,
      engineTorqueNm: 0,
      driveForceN: 0,
      accelerationMps2: 0,
      wheelSlip: 0,
      engineLoad: heldThrottle * 0.35,
      shifting: false,
      shiftTimer: 0,
      shiftCooldown: Math.max(0, shiftCooldown - dt),
      shiftKick: Math.max(0, shiftKick - dt * 7),
      shifted: false,
    };
  }

  shiftTimer = Math.max(0, shiftTimer - dt);
  shiftCooldown = Math.max(0, shiftCooldown - dt);
  shiftKick = Math.max(0, shiftKick - dt * 6.5);
  const ratioBeforeShift = config.gearRatios[gear - 1] * config.finalDrive;
  const coupledRpm = Math.max(config.idleRpm, wheelRpm(speedMps, config.wheelRadiusM) * ratioBeforeShift);
  if (shiftCooldown <= 0 && shiftTimer <= 0) {
    if (coupledRpm >= config.shiftUpRpm && gear < config.gearRatios.length) {
      gear += 1;
      shifted = true;
    } else if (coupledRpm <= config.shiftDownRpm && gear > 1 && speedMps > 4) {
      gear -= 1;
      shifted = true;
    }
    if (shifted) {
      shiftTimer = 0.18;
      shiftCooldown = 0.42;
      shiftKick = 1;
    }
  }

  const gearRatio = config.gearRatios[gear - 1] * config.finalDrive;
  const targetRpm = Math.max(config.idleRpm, wheelRpm(speedMps, config.wheelRadiusM) * gearRatio);
  const rpm = clamp(
    current.rpm + (targetRpm - current.rpm) * (1 - Math.exp(-12 * dt)),
    config.idleRpm,
    config.redlineRpm,
  );
  const speedError = targetSpeed - speedMps;
  const automaticThrottle = assistedThrottle ? clamp(speedError / 10, 0, 1) : 0;
  const manualSpeedLimiter = assistedThrottle
    ? 1
    : clamp((targetSpeed + 3 - speedMps) / 5, 0, 1);
  const desiredThrottle = assistedThrottle
    ? clamp(Math.max(requestedThrottle * 0.8, automaticThrottle), 0, 1)
    : clamp(requestedThrottle * manualSpeedLimiter, 0, 1);
  const throttleResponseRate = desiredThrottle > current.throttle ? 7 : 12;
  const throttle = clamp(
    current.throttle + (desiredThrottle - current.throttle) * (1 - Math.exp(-throttleResponseRate * dt)),
    0,
    1,
  );
  // Body control intentionally auto-cruises. Keyboard control is a real
  // accelerator: releasing W must coast and only S may request braking.
  const automaticBrake = assistedThrottle ? clamp((-speedError - 1.2) / 9, 0, 0.72) : 0;
  const brake = clamp(Math.max(requestedBrake, automaticBrake), 0, 1);
  const shiftTorqueScale = shiftTimer > 0 ? 0.22 : 1;
  const engineTorqueNm = config.peakTorqueNm * torqueCurve(rpm, config)
    * throttle * (1 + boost * 0.28) * shiftTorqueScale;
  const requestedDriveForce = engineTorqueNm * gearRatio * config.drivetrainEfficiency
    / config.wheelRadiusM;
  const tractionLimit = config.massKg * 9.81 * grip * (0.94 - steeringLoad * 0.38);
  const driveForceN = Math.min(requestedDriveForce, tractionLimit);
  const wheelSlip = requestedDriveForce > tractionLimit
    ? clamp((requestedDriveForce - tractionLimit) / tractionLimit, 0, 1) : 0;
  const dragForce = 0.5 * 1.225 * config.dragArea * speedMps * speedMps;
  const rollingForce = speedMps > 0.02 ? config.massKg * 9.81 * config.rollingResistance : 0;
  const engineBrakeForce = throttle < 0.08 ? Math.min(900, speedMps * 28) : 0;
  const brakeForce = config.brakeForceN * brake;
  const netForce = driveForceN - dragForce - rollingForce - engineBrakeForce - brakeForce;
  const accelerationMps2 = clamp(
    netForce / config.massKg,
    -13.5,
    config.maximumAccelerationMps2 ?? 8.2,
  );
  speedMps = clamp(speedMps + accelerationMps2 * dt, 0, config.maximumSpeedMps);

  return {
    ...current,
    speedMps,
    rpm,
    gear,
    throttle,
    brake,
    engineTorqueNm,
    driveForceN,
    accelerationMps2: dt > 0 ? (speedMps - previousSpeed) / dt : 0,
    wheelSlip,
    engineLoad: clamp(engineTorqueNm / config.peakTorqueNm, 0, 1.4),
    shifting: shiftTimer > 0,
    shiftTimer,
    shiftCooldown,
    shiftKick,
    shifted,
  };
}

export function applyRacingPowertrainImpact(state = {}, speedRetain = 0.65) {
  const current = { ...createRacingPowertrainState(), ...state };
  const retain = clamp(speedRetain, 0, 1);
  return {
    ...current,
    speedMps: Math.max(0, current.speedMps * retain),
    rpm: Math.max(DEFAULTS.idleRpm, current.rpm * Math.max(0.55, retain)),
    accelerationMps2: -8 * (1 - retain),
    shiftKick: Math.max(current.shiftKick, 1 - retain),
  };
}

export const RACING_POWERTRAIN_CONFIG = DEFAULTS;
