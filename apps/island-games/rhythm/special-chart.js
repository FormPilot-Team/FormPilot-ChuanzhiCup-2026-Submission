// Hold heads win ties; the release instant belongs to the same hold.
function byArrival(a, b) {
  return a.at - b.at || Number(b.type === 'hold') - Number(a.type === 'hold');
}
export function exclusiveNotes(events) {
  let until = -Infinity;
  return [...events].sort(byArrival).filter((n) => {
    if (n.at <= until) return false;
    if (n.type === 'hold') until = n.end;
    return true;
  });
}

// Pure, synthetic-testable scheduling. Inputs must be measured music
// events, not random guesses.
export function specialChart(
  events,
  { mode = 'custom', relaxRecovery = false } = {},
) {
  if (mode === 'hand')
    return exclusiveNotes(events)
      .map((n, id) => ({ ...n, id, state: n.state || 'pending' }));
  const allowed =
    mode === 'balance'
      ? new Set(['normal', 'hold'])
      : mode === 'jump'
        ? new Set(['normal', 'jump'])
        : new Set(['normal', 'hold', 'jump']);
  const relax = mode === 'custom' && relaxRecovery;
  const out = [];
  let occupiedUntil = -Infinity,
    holdAvailable = -Infinity,
    lastJump = -Infinity;
  for (const event of [...events].sort(byArrival)) {
    if (
      !Number.isFinite(event.at) ||
      event.at < 0 ||
      !allowed.has(event.type) ||
      event.at <= occupiedUntil
    )
      continue;
    if (event.type === 'hold') {
      if (
        !Number.isFinite(event.end) ||
        event.end - event.at < 1000 ||
        event.end - event.at > 4000 ||
        (!relax && event.at < holdAvailable)
      )
        continue;
      occupiedUntil = event.end;
      holdAvailable = event.end + 5000;
    }
    if (event.type === 'jump') {
      if (
        !relax &&
        (event.at - lastJump < 3000 || event.at < holdAvailable)
      )
        continue;
      lastJump = event.at;
    }
    out.push({ ...event, id: out.length, state: 'pending' });
  }
  const holds = out.filter((n) => n.type === 'hold');
  // A note is visible 1800 ms before arrival and may remain for the widest
  // scoring window. Remove opposite-lane events whose visible spans overlap.
  return out
    .filter(
      (n) =>
        n.type !== 'normal' ||
        !holds.some(
          (h) =>
            n.side !== h.side &&
            n.at + 1650 >= h.at - 1800 &&
            n.at - 1800 <= h.end,
        ),
    )
    .map((n, id) => ({ ...n, id }));
}
export function specialWindow(base, note) {
  return base * (note.type === 'jump' ? 1.5 : 1);
}
