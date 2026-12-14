export const DASHBOARD_ROBOT_FRAMING = Object.freeze({
  targetHeight: 2.2,
  baseY: 0.48,
  maxBobUp: 0.06,
  maxBobDown: 0.06,
  maxActionLift: 0.13,
});

export function getDashboardRobotScale(modelHeight) {
  return DASHBOARD_ROBOT_FRAMING.targetHeight / Math.max(modelHeight, Number.EPSILON);
}

export function projectDashboardRobotEnvelope({
  stageHeight = 104,
  cameraFov = 28,
  cameraY = 0.76,
  cameraZ = 6.45,
  targetY = 0.55,
  targetZ = 0,
} = {}) {
  const directionY = targetY - cameraY;
  const directionZ = targetZ - cameraZ;
  const directionLength = Math.hypot(directionY, directionZ);
  const forwardY = directionY / directionLength;
  const forwardZ = directionZ / directionLength;
  const upY = -forwardZ;
  const upZ = forwardY;
  const tangent = Math.tan((cameraFov * Math.PI) / 360);
  const projectY = (worldY) => {
    const relativeY = worldY - cameraY;
    const relativeZ = -cameraZ;
    const cameraSpaceY = relativeY * upY + relativeZ * upZ;
    const depth = relativeY * forwardY + relativeZ * forwardZ;
    const ndcY = cameraSpaceY / depth / tangent;
    return (1 - ndcY) * stageHeight * 0.5;
  };
  const halfHeight = DASHBOARD_ROBOT_FRAMING.targetHeight * 0.5;
  const top = projectY(
    DASHBOARD_ROBOT_FRAMING.baseY
      + halfHeight
      + DASHBOARD_ROBOT_FRAMING.maxBobUp
      + DASHBOARD_ROBOT_FRAMING.maxActionLift,
  );
  const bottom = projectY(
    DASHBOARD_ROBOT_FRAMING.baseY
      - halfHeight
      - DASHBOARD_ROBOT_FRAMING.maxBobDown,
  );
  return { top, bottom, topMargin: top, bottomMargin: stageHeight - bottom };
}
