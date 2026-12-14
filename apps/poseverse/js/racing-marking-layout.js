export const RACING_START_GRID = Object.freeze([
  Object.freeze({ id: 1, distanceBehindFinish: 10, lateralOffset: -3 }),
  Object.freeze({ id: 2, distanceBehindFinish: 18, lateralOffset: 3 }),
  Object.freeze({ id: 3, distanceBehindFinish: 26, lateralOffset: -3 }),
  Object.freeze({ id: 4, distanceBehindFinish: 34, lateralOffset: 3 }),
]);

const FINISH_CLEAR_DASH = /^LaneDash_(?:Left|Right)_(?:048|000)$/;

export function getRacingMarkingPolicy(name = '') {
  if (/^Grid_/.test(name)) {
    return { visible: false, reason: 'legacy-grid' };
  }
  if (FINISH_CLEAR_DASH.test(name)) {
    return { visible: false, reason: 'finish-clear-zone' };
  }
  return { visible: true, reason: null };
}

export function applyRacingMarkingPolicy(root) {
  const stats = {
    inspected: 0,
    hidden: 0,
    hiddenByReason: {},
  };
  if (!root?.traverse) return stats;

  root.traverse((object) => {
    stats.inspected += 1;
    const policy = getRacingMarkingPolicy(object?.name || '');
    if (policy.visible) return;
    object.visible = false;
    stats.hidden += 1;
    stats.hiddenByReason[policy.reason] = (stats.hiddenByReason[policy.reason] || 0) + 1;
  });
  return stats;
}
