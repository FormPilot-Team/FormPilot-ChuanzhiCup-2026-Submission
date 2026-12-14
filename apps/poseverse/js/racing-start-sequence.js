const clampDelta = (value) => Math.max(0, Math.min(0.2, Number(value) || 0));

export function createRacingStartSequence() {
  return {
    elapsed: 0,
    label: null,
    cue: null,
    locked: true,
    visible: true,
    justStarted: false,
    complete: false,
  };
}

export function advanceRacingStartSequence(state = createRacingStartSequence(), deltaTime = 0) {
  const elapsed = Math.max(0, Number(state.elapsed) || 0) + clampDelta(deltaTime);
  const label = elapsed < 1 ? '3' : elapsed < 2 ? '2' : elapsed < 3 ? '1' : 'GO!';
  const locked = elapsed < 3;
  const visible = elapsed < 3.8;
  const justStarted = state.locked === true && !locked;
  const cue = label !== state.label ? label : null;
  return {
    elapsed,
    label,
    cue,
    locked,
    visible,
    justStarted,
    complete: !visible,
  };
}
