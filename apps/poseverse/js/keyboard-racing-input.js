const SAFE_SNAPSHOT = Object.freeze({
  tracking: false,
  confidence: 0,
  steer: 0,
  laneIntent: 0,
  stepRate: 0,
  stepCount: 0,
  throttle: 0,
  brake: 0,
  handsRaised: false,
  boostReady: false,
  boostEventId: 0,
  resetEventId: 0,
  steerEventId: 0,
  steerDirection: 0,
  steerEventDirection: 0,
  warning: null,
  timestamp: 0,
});

function isEditableTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return target.isContentEditable === true
    || ['input', 'textarea', 'select', 'button'].includes(tag);
}

export class KeyboardRacingInput {
  constructor({ eventTarget = globalThis.document, visibilityTarget = globalThis.document,
    blurTarget = globalThis.window, stepRate = 3, cruiseThrottle = 0,
    clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    directionHoldTimeoutMs = 760 } = {}) {
    this.eventTarget = eventTarget;
    this.visibilityTarget = visibilityTarget;
    this.blurTarget = blurTarget;
    this.simulatedStepRate = stepRate;
    this.cruiseThrottle = Math.max(0, Math.min(1, cruiseThrottle));
    this.clock = typeof clock === 'function' ? clock : () => Date.now();
    this.directionHoldTimeoutMs = Math.max(250, Number(directionHoldTimeoutMs) || 760);
    this.enabled = false;
    this.active = false;
    this.leftPressed = false;
    this.rightPressed = false;
    this.stepPressed = false;
    this.brakePressed = false;
    this.spacePressed = false;
    this.laneIntent = 0;
    this.stepCount = 0;
    this.boostEventId = 0;
    this.resetEventId = 0;
    this.steerEventId = 0;
    this.steerEventDirection = 0;
    this._lastDirectionInputAt = null;
    this._onKeyDown = (event) => this._handleKeyDown(event);
    this._onKeyUp = (event) => this._handleKeyUp(event);
    this._onBlur = () => this.reset();
    this._onVisibility = () => {
      if (this.visibilityTarget?.hidden) this.reset();
    };
  }

  enable() {
    if (this.enabled) return;
    this.enabled = true;
    this.eventTarget?.addEventListener?.('keydown', this._onKeyDown);
    this.eventTarget?.addEventListener?.('keyup', this._onKeyUp);
    this.blurTarget?.addEventListener?.('blur', this._onBlur);
    this.visibilityTarget?.addEventListener?.('visibilitychange', this._onVisibility);
  }

  activate() {
    this.enable();
    this.active = true;
    this.reset();
  }

  deactivate() {
    this.active = false;
    this.reset();
  }

  reset() {
    this.leftPressed = false;
    this.rightPressed = false;
    this.stepPressed = false;
    this.brakePressed = false;
    this.spacePressed = false;
    this.laneIntent = 0;
    this._lastDirectionInputAt = null;
  }

  _expireDirectionHold() {
    if (!Number.isFinite(this._lastDirectionInputAt)) return;
    if (this.clock() - this._lastDirectionInputAt <= this.directionHoldTimeoutMs) return;
    this.leftPressed = false;
    this.rightPressed = false;
    this.laneIntent = 0;
    this._lastDirectionInputAt = null;
  }

  getSnapshot() {
    if (!this.active) return { ...SAFE_SNAPSHOT, boostEventId: this.boostEventId, resetEventId: this.resetEventId };
    this._expireDirectionHold();
    const steer = this.leftPressed === this.rightPressed ? 0 : (this.leftPressed ? -1 : 1);
    const throttle = this.brakePressed ? 0 : (this.stepPressed ? 1 : this.cruiseThrottle);
    return {
      tracking: true,
      confidence: 1,
      steer,
      laneIntent: steer,
      stepRate: this.stepPressed ? this.simulatedStepRate : 0,
      stepCount: this.stepCount,
      throttle,
      brake: this.brakePressed ? 1 : 0,
      handsRaised: false,
      boostReady: !this.spacePressed,
      boostEventId: this.boostEventId,
      resetEventId: this.resetEventId,
      steerEventId: this.steerEventId,
      steerDirection: steer,
      steerEventDirection: this.steerEventDirection,
      warning: null,
      timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      inputSource: 'keyboard',
    };
  }

  async suspend() {
    this.reset();
  }

  async resume() {}

  async stop() {
    this.deactivate();
    if (!this.enabled) return;
    this.enabled = false;
    this.eventTarget?.removeEventListener?.('keydown', this._onKeyDown);
    this.eventTarget?.removeEventListener?.('keyup', this._onKeyUp);
    this.blurTarget?.removeEventListener?.('blur', this._onBlur);
    this.visibilityTarget?.removeEventListener?.('visibilitychange', this._onVisibility);
  }

  _handleKeyDown(event) {
    if (!this.active || isEditableTarget(event?.target)) return;
    const key = String(event?.key || '').toLowerCase();
    let handled = true;
    if (key === 'a' || key === 'arrowleft') {
      if (!this.leftPressed && !event?.repeat) {
        this.steerEventId += 1;
        this.steerEventDirection = -1;
      }
      this.leftPressed = true;
      this._lastDirectionInputAt = this.clock();
    }
    else if (key === 'd' || key === 'arrowright') {
      if (!this.rightPressed && !event?.repeat) {
        this.steerEventId += 1;
        this.steerEventDirection = 1;
      }
      this.rightPressed = true;
      this._lastDirectionInputAt = this.clock();
    }
    else if (key === 'w' || key === 'arrowup') {
      if (!this.stepPressed && !event?.repeat) this.stepCount += 1;
      this.stepPressed = true;
    } else if (key === 's' || key === 'arrowdown') {
      this.brakePressed = true;
    } else if (key === ' ') {
      if (!this.spacePressed) this.boostEventId += 1;
      this.spacePressed = true;
    } else if (key === 'r') {
      if (!event?.repeat) this.resetEventId += 1;
      this.reset();
    }
    else handled = false;
    if (handled) event?.preventDefault?.();
  }

  _handleKeyUp(event) {
    if (!this.active || isEditableTarget(event?.target)) return;
    const key = String(event?.key || '').toLowerCase();
    let handled = true;
    if (key === 'a' || key === 'arrowleft') this.leftPressed = false;
    else if (key === 'd' || key === 'arrowright') this.rightPressed = false;
    else if (key === 'w' || key === 'arrowup') this.stepPressed = false;
    else if (key === 's' || key === 'arrowdown') this.brakePressed = false;
    else if (key === ' ') this.spacePressed = false;
    else handled = false;
    if (!this.leftPressed && !this.rightPressed) this._lastDirectionInputAt = null;
    if (handled) event?.preventDefault?.();
  }
}
