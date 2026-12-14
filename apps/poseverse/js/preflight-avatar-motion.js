export function getTorsoLeanPose(seconds, { dodge = false } = {}) {
  const sidePhase = Math.sin(Number(seconds || 0) * 1.25);
  const amount = sidePhase * (dodge ? 0.12 : 0.085);
  return {
    x: sidePhase * (dodge ? 0.05 : 0.025),
    pivotZ: 0,
    spineZ: -amount * 0.55,
    chestZ: -amount * 0.35,
    headZ: amount * 0.12,
  };
}

export function getNaturalStandingPose() {
  return {
    leftArmX: 1.25,
    rightArmX: 1.25,
    leftArmZ: 0,
    rightArmZ: 0,
  };
}

export function getHandGesturePose(motion) {
  const natural = getNaturalStandingPose();
  const poses = {
    'palm-open': { leftArmX: 0.46, leftForeArmX: -0.18 },
    'palm-steer': { leftArmX: 0.34, leftForeArmX: -0.12 },
    'palm-fist': { leftArmX: 0.56, leftForeArmX: -0.48 },
  };
  const selected = poses[motion] || {};
  return {
    leftArmX: selected.leftArmX ?? natural.leftArmX,
    rightArmX: natural.rightArmX,
    leftForeArmX: selected.leftForeArmX ?? 0,
    rightForeArmX: 0,
  };
}

export function getArmsOpenPose() {
  return {
    leftArmX: 0,
    rightArmX: 0,
    leftForeArmX: 0,
    rightForeArmX: 0,
  };
}

export function getArmsCrossPose() {
  return {
    leftArmX: 1.39,
    rightArmX: 1.39,
    leftArmY: 0.39,
    rightArmY: -0.39,
    leftArmZ: 0.89,
    rightArmZ: -0.89,
    leftForeArmX: -0.34,
    rightForeArmX: -0.34,
    leftForeArmY: 0.98,
    rightForeArmY: -0.98,
    leftForeArmZ: 2.09,
    rightForeArmZ: -2.09,
  };
}

export function getReachSidePose(left = true) {
  const natural = getNaturalStandingPose();
  return {
    leftArmX: left ? -0.42 : natural.leftArmX,
    rightArmX: left ? natural.rightArmX : -0.42,
    leftForeArmX: 0,
    rightForeArmX: 0,
  };
}

export function getHandsUpPose(seconds) {
  // The authored idle clip is a T-pose. Move from arms-down to clearly above
  // shoulder height so the cue reads as a real boost gesture, not a T-pose.
  const raise = 0.5 - 0.5 * Math.cos(Number(seconds || 0) * 1.6);
  const armAngle = 1.25 - raise * 2.2;
  return {
    raise,
    shoulderZ: 0.04 * raise,
    leftArmX: armAngle,
    rightArmX: armAngle,
    leftArmZ: 0,
    rightArmZ: 0,
  };
}
