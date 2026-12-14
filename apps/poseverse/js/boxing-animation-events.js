export const BOXING_ANIMATION_BY_EVENT = Object.freeze({
  guard: 'Guard',
  'jab-left': 'LeftPunch',
  'jab-right': 'RightPunch',
});

export function resolveBoxingAnimationEvent(input = {}, lastEventId = 0) {
  const incomingEventId = Number(input.eventId) || 0;
  const previousEventId = incomingEventId < lastEventId ? 0 : lastEventId;

  if (incomingEventId <= previousEventId) {
    return { eventId: previousEventId, actionName: null };
  }

  return {
    eventId: incomingEventId,
    actionName: BOXING_ANIMATION_BY_EVENT[input.eventType] || null,
  };
}
