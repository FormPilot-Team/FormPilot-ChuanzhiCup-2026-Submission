const clamp = (value, min = 0, max = 1) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(min, Math.min(max, numeric)) : 0;
};

const eventId = (value) => Number.isFinite(Number(value))
  ? Math.max(0, Math.trunc(Number(value))) : 0;

export function getFantasyRunnerKeyboardInput(snapshot = {}, previous = {}) {
  const jumpEventId = eventId(snapshot.boostEventId);
  const resetEventId = eventId(snapshot.resetEventId);
  const previousJumpEventId = eventId(previous.jumpEventId);
  const previousResetEventId = eventId(previous.resetEventId);
  const forwardPressed = clamp(snapshot.throttle) > 0.5 || clamp(snapshot.stepRate, 0, 20) > 0.5;

  return {
    lean: clamp(snapshot.steer ?? snapshot.laneIntent, -1, 1),
    jump: forwardPressed || jumpEventId > previousJumpEventId,
    slide: clamp(snapshot.brake) > 0.5,
    reset: resetEventId > previousResetEventId,
    jumpEventId,
    resetEventId,
  };
}
