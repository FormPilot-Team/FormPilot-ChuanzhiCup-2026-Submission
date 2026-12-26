// Settlement data is derived from consumed notes, never from UI text or rounding.
export function completionRank(percent) {
  const value = Number.isFinite(percent)
    ? Math.max(0, Math.min(100, percent))
    : 0;
  return value >= 90
    ? 'S'
    : value >= 80
      ? 'A'
      : value >= 70
        ? 'B'
        : value >= 60
          ? 'C'
          : 'D';
}
export function resultSummary({
  notes = [],
  score = 0,
  maxCombo = 0,
  previousBest = null,
  levelName = '',
  difficulty = 'normal',
} = {}) {
  const counts = { PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0 };
  for (const note of notes) {
    const grade =
      note.state === 'hit'
        ? Object.hasOwn(counts, note.judgement) && note.judgement !== 'MISS'
          ? note.judgement
          : 'PERFECT'
        : 'MISS';
    counts[grade]++;
  }
  const hitCount = counts.PERFECT + counts.GREAT + counts.GOOD,
    total = notes.length,
    completion = total ? (hitCount * 100) / total : 0;
  const integer = (value) =>
    Number.isFinite(value)
      ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value)))
      : 0;
  return {
    levelName,
    difficulty,
    score: integer(score),
    maxCombo: Math.min(hitCount, integer(maxCombo)),
    completion,
    rank: completionRank(completion),
    counts,
    total,
    hitCount,
    previousBest: previousBest === null ? null : integer(previousBest),
  };
}
export function formatResultScore(value) {
  return String(
    Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0,
  ).padStart(6, '0');
}
export const RESULT_COUNT_DURATION_MS = 2400;
export const RESULT_COUNT_DELAY_MS = 450;
