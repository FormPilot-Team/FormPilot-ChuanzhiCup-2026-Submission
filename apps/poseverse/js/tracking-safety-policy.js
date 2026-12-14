const BODY_TRACKING_CONTROL_MODES = new Set(['upper-body', 'full-body']);

export function requiresBodyTracking(controlMode) {
  return BODY_TRACKING_CONTROL_MODES.has(controlMode);
}

export function resolveTrackingSafetyMode(controlMode, snapshotMode) {
  if (controlMode === 'gesture' || snapshotMode === 'gesture') return 'gesture';
  return controlMode;
}

export function advanceTrackingLossSafety({
  controlMode,
  tracking,
  lostSince = null,
  now,
  timeoutMs = 1500,
}) {
  if (!requiresBodyTracking(controlMode) || tracking !== false) {
    return { lostSince: null, shouldHardPause: false };
  }

  const nextLostSince = Number.isFinite(lostSince) ? lostSince : now;
  return {
    lostSince: nextLostSince,
    shouldHardPause: now - nextLostSince >= timeoutMs,
  };
}
