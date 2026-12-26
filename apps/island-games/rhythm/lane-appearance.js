// Shared by every game mode. A lane never borrows the opposite lane's color.
export function nextLaneNote(notes, side, time) {
  const candidates = notes.filter(
    (n) =>
      (n.side === side || n.type === 'jump') &&
      (n.state === 'pending' || n.state === 'holding'),
  );
  return (
    candidates
      .filter((n) => n.state === 'holding')
      .sort((a, b) => a.at - b.at)[0] ||
    candidates.filter((n) => n.at >= time).sort((a, b) => a.at - b.at)[0] ||
    null
  );
}
