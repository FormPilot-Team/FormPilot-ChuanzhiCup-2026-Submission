import { updateRunnerArmCross, updateRunnerCrouch } from './temple-runner-logic.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const visible = (point, threshold = 0.45) => Boolean(point)
  && Number.isFinite(point.x)
  && Number.isFinite(point.y)
  && (point.vis ?? point.visibility ?? 1) >= threshold;

/**
 * Adapts the racing pose detector's stable control snapshot to runner actions.
 * Lane and jump decisions stay in the inference-time racing pipeline. Runner-only
 * slide gestures are also advanced only when a new pose sample arrives, never on
 * every render frame.
 */
export class FantasyRunnerPoseInput {
  constructor({
    controlMode = 'upper-body',
    initialHandsRaised = false,
    lostHoldMs = 250,
    jumpEnterHoldMs = 160,
    jumpExitHoldMs = 80,
    crouchEnterHoldMs = 140,
    crouchExitHoldMs = 110,
  } = {}) {
    this.controlMode = controlMode === 'full-body' ? 'full-body' : 'upper-body';
    this.lostHoldMs = Math.max(0, lostHoldMs);
    this.jumpEnterHoldMs = Math.max(0, jumpEnterHoldMs);
    this.jumpExitHoldMs = Math.max(0, jumpExitHoldMs);
    this.crouchEnterHoldMs = Math.max(0, crouchEnterHoldMs);
    this.crouchExitHoldMs = Math.max(0, crouchExitHoldMs);
    this.jumpArmed = initialHandsRaised !== true;
    this.jumpCandidateSince = null;
    this.jumpReleaseSince = null;
    this.lastPoseTimestamp = null;
    this.lastValidSlideAt = null;
    this.armCrossState = null;
    this.shoulderBaseline = null;
    this.crouch = false;
    this.crouchCandidateSince = null;
    this.crouchReleaseSince = null;
    this.lastOutput = this._snapshot();
  }

  update({ frame = null, controls = {}, now = performance.now() } = {}) {
    const clock = Number.isFinite(now) ? now : performance.now();
    let jump = false;

    const steeringReady = controls?.steeringAvailable === true;
    const lean = steeringReady
      ? clamp(Number.isFinite(controls?.laneIntent) ? controls.laneIntent : controls?.steer || 0, -1, 1)
      : 0;

    const sampleTimestamp = Number.isFinite(frame?.timestamp) ? frame.timestamp : null;
    const newSample = sampleTimestamp != null && sampleTimestamp !== this.lastPoseTimestamp;
    if (newSample) {
      const dt = this.lastPoseTimestamp == null
        ? 0 : clamp((sampleTimestamp - this.lastPoseTimestamp) / 1000, 0, 0.25);
      this.lastPoseTimestamp = sampleTimestamp;
      jump = this._updateJump(controls, sampleTimestamp);
      if (this.controlMode === 'upper-body') this._updateArmCross(frame, dt, sampleTimestamp);
      else this._updateCrouch(frame, sampleTimestamp);
    }

    if (this.lastValidSlideAt != null && clock - this.lastValidSlideAt > this.lostHoldMs) {
      this._clearSlideState();
    }

    const slide = this.controlMode === 'upper-body'
      ? this.armCrossState?.active === true : this.crouch;
    const slideTracking = this.controlMode === 'upper-body'
      ? this._upperBodyReady(frame) : this._fullBodyReady(frame);
    this.lastOutput = {
      lean,
      jump,
      slide: !jump && slide,
      tracking: steeringReady || slideTracking,
      steeringAvailable: steeringReady,
      slideAvailable: slideTracking,
      sampleTimestamp: this.lastPoseTimestamp,
    };
    return { ...this.lastOutput };
  }

  _updateJump(controls, sampleTimestamp) {
    // The racing detector owns landmark confidence and enter/exit hysteresis.
    // Runner adds only a short, inference-time hold and physical re-arm so its
    // action is reliable without inheriting the racing boost's 2 s cooldown.
    if (controls?.boostAvailable !== true) {
      this.jumpCandidateSince = null;
      return false;
    }
    if (controls.handsRaised === true) {
      this.jumpReleaseSince = null;
      if (!this.jumpArmed) return false;
      if (this.jumpCandidateSince == null) this.jumpCandidateSince = sampleTimestamp;
      if (sampleTimestamp - this.jumpCandidateSince < this.jumpEnterHoldMs) return false;
      this.jumpArmed = false;
      this.jumpCandidateSince = null;
      return true;
    }

    this.jumpCandidateSince = null;
    if (this.jumpArmed) {
      this.jumpReleaseSince = null;
      return false;
    }
    if (this.jumpReleaseSince == null) this.jumpReleaseSince = sampleTimestamp;
    if (sampleTimestamp - this.jumpReleaseSince >= this.jumpExitHoldMs) {
      this.jumpArmed = true;
      this.jumpReleaseSince = null;
    }
    return false;
  }

  _updateArmCross(frame, dt, sampleTimestamp) {
    const ready = this._upperBodyReady(frame);
    if (!ready) return;
    this.lastValidSlideAt = sampleTimestamp;
    this.armCrossState = updateRunnerArmCross({
      frame,
      state: this.armCrossState,
      dt,
      valid: true,
    });
    this.shoulderBaseline = null;
    this.crouch = false;
  }

  _updateCrouch(frame, sampleTimestamp) {
    if (!this._fullBodyReady(frame)) return;
    this.lastValidSlideAt = sampleTimestamp;
    const raw = updateRunnerCrouch({
      baseline: this.shoulderBaseline,
      shoulderY: frame.shoulderMid.y,
      height: frame.frameHeight || 720,
      wasCrouching: this.crouch,
      valid: true,
    });
    this.shoulderBaseline = raw.baseline;

    if (raw.crouch) {
      this.crouchReleaseSince = null;
      if (this.crouch) return;
      if (this.crouchCandidateSince == null) this.crouchCandidateSince = sampleTimestamp;
      if (sampleTimestamp - this.crouchCandidateSince >= this.crouchEnterHoldMs) {
        this.crouch = true;
        this.crouchCandidateSince = null;
      }
      return;
    }

    this.crouchCandidateSince = null;
    if (!this.crouch) {
      this.crouchReleaseSince = null;
      return;
    }
    if (this.crouchReleaseSince == null) this.crouchReleaseSince = sampleTimestamp;
    if (sampleTimestamp - this.crouchReleaseSince >= this.crouchExitHoldMs) {
      this.crouch = false;
      this.crouchReleaseSince = null;
    }
  }

  _upperBodyReady(frame) {
    return frame?.detected === true && [frame.ls, frame.rs, frame.lw, frame.rw]
      .every((point) => visible(point));
  }

  _fullBodyReady(frame) {
    return frame?.detected === true
      && visible(frame.shoulderMid)
      && visible(frame.hipMid);
  }

  _clearSlideState() {
    this.lastValidSlideAt = null;
    this.armCrossState = null;
    this.crouch = false;
    this.crouchCandidateSince = null;
    this.crouchReleaseSince = null;
  }

  _snapshot() {
    return {
      lean: 0,
      jump: false,
      slide: false,
      tracking: false,
      steeringAvailable: false,
      slideAvailable: false,
      sampleTimestamp: null,
    };
  }
}
