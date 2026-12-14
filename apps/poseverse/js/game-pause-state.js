const finiteTime = (value) => Number.isFinite(value) ? value : 0;

export class GamePauseState {
  constructor(maxDeltaSeconds = 0.05) {
    this.maxDeltaSeconds = maxDeltaSeconds;
    this.paused = false;
    this.lastTime = 0;
  }

  start(now) {
    this.paused = false;
    this.lastTime = finiteTime(now);
  }

  pause(now) {
    if (this.paused) return false;
    this.paused = true;
    this.lastTime = finiteTime(now);
    return true;
  }

  resume(now) {
    if (!this.paused) return false;
    this.paused = false;
    this.lastTime = finiteTime(now);
    return true;
  }

  frame(now) {
    const current = finiteTime(now);
    const elapsed = Math.max(0, (current - this.lastTime) / 1000);
    this.lastTime = current;
    return this.paused ? null : Math.min(this.maxDeltaSeconds, elapsed);
  }
}

export function neutralizePausedRacingInput(city, snapshot = {}) {
  if (!city) return;
  const safeSnapshot = snapshot || {};
  city.steer = 0;
  city.kneeMotion = 0;
  const eventId = Number.isFinite(safeSnapshot.boostEventId)
    ? Math.max(0, Math.trunc(safeSnapshot.boostEventId)) : 0;
  city.lastBoostEventId = Math.max(city.lastBoostEventId || 0, eventId);
}

export function requestGamePause(game, onError = null) {
  if (!game || typeof game.pause !== 'function') return false;
  try {
    const pending = game.pause();
    if (pending && typeof pending.catch === 'function') {
      pending.catch((error) => onError?.(error));
    }
    return true;
  } catch (error) {
    onError?.(error);
    return false;
  }
}

export function isEditablePauseTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return target.isContentEditable === true || ['input', 'textarea', 'select'].includes(tag);
}

export function shouldTogglePauseForEvent(event, currentlyPaused = false) {
  if (event?.repeat) return false;
  const key = String(event?.key || '').toLowerCase();
  if (key !== 'escape' && key !== 'p') return false;
  if (isEditablePauseTarget(event?.target) && !(currentlyPaused && key === 'escape')) return false;
  return true;
}
