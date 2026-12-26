// Pure timeline operations, in milliseconds. Keep final two seconds for settlement.
export function resizeTimelineNote(
  note,
  edge,
  delta,
  duration,
  scale = 50,
) {
  const limit = duration - 2025,
    end = note.end ?? note.at + 24000 / scale;
  let start = note.at,
    finish = end;
  if (edge === 'left') start = Math.max(0, Math.min(end, note.at + delta));
  else finish = Math.min(limit, Math.max(start, end + delta));
  const width = finish - start;
  if (width <= 24000 / scale) {
    const result = {
      ...note,
      type: 'normal',
      at: Math.max(0, Math.min(limit, start)),
      side: note.side || 'left',
    };
    delete result.end;
    return result;
  }
  const length = Math.min(4000, Math.max(1000, width));
  if (edge === 'left') start = Math.max(0, finish - length);
  else finish = Math.min(limit, start + length);
  if (finish - start < 1000) {
    const result = {
      ...note,
      type: 'normal',
      at: start,
      side: note.side || 'left',
    };
    delete result.end;
    return result;
  }
  return {
    ...note,
    type: 'hold',
    side: note.side || 'left',
    at: start,
    end: finish,
  };
}

export function timelineSelection(x, y, bounds, scale, duration) {
  return {
    at: Math.max(
      0,
      Math.min(
        duration - 2025,
        Math.round((((x - bounds.left) / scale) * 1000) / 25) * 25,
      ),
    ),
    side: y - bounds.top >= 120 ? 'right' : 'left',
  };
}
