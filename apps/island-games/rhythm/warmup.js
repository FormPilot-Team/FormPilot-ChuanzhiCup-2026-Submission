export const TRACKING_MS = 3000;

// Only consecutive, fresh camera frames can advance the final countdown.
export class Warmup {
  constructor() {
    this.reset();
  }
  reset() {
    this.ready = false;
    this.count = 0;
    this.last = -Infinity;
    this.stableSince = null;
    this.lastFrame = null;
  }
  get next() {
    return ['left', 'right', 'left'][this.count];
  }
  get complete() {
    return this.count === 3;
  }
  get remaining() {
    if (this.stableSince === null) return TRACKING_MS / 1000;
    const elapsed = this.lastFrame - this.stableSince;
    return Math.max(0, Math.ceil((TRACKING_MS - elapsed) / 1000));
  }
  sample(ready, actions, move = false, now = performance.now(), tracked = ready) {
    if (!ready && !this.complete) {
      this.reset();
      return false;
    }
    this.ready = ready;
    if (!this.complete && actions.length === 1) {
      const { side, at, hand } = actions[0];
      if (
        Number.isFinite(at) &&
        at - this.last >= 300 &&
        side === this.next &&
        (!move || hand === side)
      ) {
        this.count++;
        this.last = at;
      }
    }
    if (!this.complete) return false;
    // A gap invalidates the wait, not the three already completed beats.
    if (!tracked || now < this.lastFrame || now - this.lastFrame > 500)
      this.stableSince = null;
    if (tracked) this.stableSince ??= now;
    this.lastFrame = now;
    return ready && tracked && this.remaining === 0;
  }
}
