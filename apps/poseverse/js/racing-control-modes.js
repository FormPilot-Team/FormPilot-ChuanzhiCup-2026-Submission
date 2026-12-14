import { GESTURE_STEERING, LM, POSE_HORIZONTAL_DIRECTION } from './config.js';

export const RACING_CONTROL_MODES = Object.freeze({
  upperBody: 'upper-body',
  fullBody: 'full-body',
  gesture: 'gesture',
});

const clamp = (v, min = -1, max = 1) => Math.max(min, Math.min(max, v));
const visible = (p, threshold = 0.45) => !!p && (p.visibility ?? 0) >= threshold;
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function normalizePoseHorizontalDirection(rawValue, options = POSE_HORIZONTAL_DIRECTION) {
  if (!Number.isFinite(rawValue)) return 0;
  if (rawValue === 0) return 0;
  return options?.mirroredPreview ? -rawValue : rawValue;
}

export class RacingControlModeDetector {
  constructor(mode = RACING_CONTROL_MODES.upperBody) {
    this.setMode(mode);
    this.reset();
  }

  setMode(mode) {
    this.mode = Object.values(RACING_CONTROL_MODES).includes(mode)
      ? mode : RACING_CONTROL_MODES.upperBody;
    this.reset?.();
  }

  reset() {
    this.baselineX = null;
    this.baselineAngle = null;
    this.smoothedAngle = 0;
    this.lastAngleAt = null;
    this.lane = 1;
    this.candidateLane = null;
    this.candidateSince = 0;
    this.lastAt = 0;
    this.steer = 0;
    this.confidence = 0;
    this.inputStrength = 0;
    this.warning = null;
    this.warningCode = null;
    this.available = false;
    this.rawHorizontal = 0;
    this.normalizedHorizontal = 0;
    this.rawHandHorizontal = 0;
    this.smoothedHandHorizontal = 0;
    this.handRaiseSmooth = { left: 0, right: 0 };
    this.handRaisedState = { left: false, right: false };
    this.holdProgress = 0;
  }

  update(landmarks, now = performance.now()) {
    const measured = this._measure(landmarks);
    this.confidence = measured.confidence;
    this.warning = measured.warning;
    this.warningCode = measured.warningCode || null;
    this.available = measured.valid === true;
    this.inputStrength = measured.inputStrength ?? 0;
    if (!measured.valid) {
      this.steer = 0;
      this.rawHorizontal = 0;
      this.normalizedHorizontal = 0;
      this.candidateLane = null;
      this.rawHandHorizontal = 0;
      this.smoothedHandHorizontal = 0;
      this.holdProgress = 0;
      if (this.mode === RACING_CONTROL_MODES.gesture) {
        this.handRaiseSmooth = { left: 0, right: 0 };
        this.handRaisedState = { left: false, right: false };
      }
      return this.snapshot();
    }
    if (this.baselineX == null && measured.centerX != null) this.baselineX = measured.centerX;
    if (this.mode === RACING_CONTROL_MODES.upperBody) {
      const normalizedDelta = (measured.centerX - this.baselineX) / measured.shoulderWidth;
      if (Math.abs(normalizedDelta) < 0.06) this.baselineX += (measured.centerX - this.baselineX) * 0.012;
      this.inputStrength = Math.abs(normalizedDelta);
      this.rawHorizontal = normalizedDelta;
      this.normalizedHorizontal = normalizePoseHorizontalDirection(this.rawHorizontal);
      this.steer = clamp(this.normalizedHorizontal / 0.32);
      this._intent(Math.abs(this.normalizedHorizontal) > 0.16 ? (this.normalizedHorizontal < 0 ? 0 : 2) : 1, now);
    } else if (this.mode === RACING_CONTROL_MODES.fullBody) {
      if (this.baselineAngle == null) {
        this.baselineAngle = measured.rawHorizontal;
        this.smoothedAngle = measured.rawHorizontal;
        this.lastAngleAt = now;
      }
      const dt = Math.max(1, Math.min(100, now - (this.lastAngleAt ?? now)));
      this.lastAngleAt = now;
      const rawDelta = measured.rawHorizontal - this.baselineAngle;
      const response = Math.abs(rawDelta) >= 4 ? 0.78 : 0.58;
      this.smoothedAngle += (measured.rawHorizontal - this.smoothedAngle) * response;
      const delta = this.smoothedAngle - this.baselineAngle;
      if (Math.abs(rawDelta) < 1.25 && Math.abs(delta) < 1.5) {
        this.baselineAngle += (measured.rawHorizontal - this.baselineAngle) * Math.min(0.018, dt * 0.00045);
      }
      this.inputStrength = clamp(Math.abs(delta) / 7);
      this.rawHorizontal = delta;
      this.normalizedHorizontal = normalizePoseHorizontalDirection(this.rawHorizontal);
      const sign = Math.sign(this.normalizedHorizontal);
      const magnitude = Math.abs(this.normalizedHorizontal);
      this.steer = magnitude <= 1.35 ? 0 : sign * clamp((magnitude - 1.35) / 5.65);
      this._intent(this.normalizedHorizontal < -2.7 ? 0 : this.normalizedHorizontal > 2.7 ? 2 : 1, now, 64, 130);
    } else {
      const left = measured.leftGesture;
      const right = measured.rightGesture;
      const both = measured.bothGesture;
      this.inputStrength = left || right ? 1 : 0;
      // MediaPipe 的 LEFT/RIGHT 是人体解剖侧：面向摄像头时左手位于原始图像右侧。
      this.rawHandHorizontal = left ? 1 : right ? -1 : 0;
      this.smoothedHandHorizontal = this.rawHandHorizontal === 0 ? 0
        : this.smoothedHandHorizontal * (1 - GESTURE_STEERING.smoothing)
          + this.rawHandHorizontal * GESTURE_STEERING.smoothing;
      this.rawHorizontal = this.smoothedHandHorizontal;
      this.normalizedHorizontal = normalizePoseHorizontalDirection(this.rawHorizontal);
      this.steer = this.normalizedHorizontal;
      // 双手举起保留给 boost，不应覆盖当前连续转向输入。
      if (!both) this._intent(
        this.normalizedHorizontal < 0 ? 0 : this.normalizedHorizontal > 0 ? 2 : 1,
        now,
        GESTURE_STEERING.confirmMs,
        GESTURE_STEERING.cooldownMs,
      );
      this.holdProgress = this.candidateLane == null ? (this.lane === 1 ? 0 : 1)
        : clamp((now - this.candidateSince) / GESTURE_STEERING.confirmMs, 0, 1);
      if (this.candidateLane != null) this.warningCode = 'waiting-hold';
    }
    if (this.steer === 0 && !this.warningCode) this.warningCode = 'neutral-zone';
    return this.snapshot();
  }

  _intent(lane, now, confirmMs = 80, cooldownMs = 160) {
    if (lane === this.lane) { this.candidateLane = null; return; }
    if (this.candidateLane !== lane) {
      this.candidateLane = lane;
      this.candidateSince = now;
      return;
    }
    if (now - this.candidateSince >= confirmMs && now - this.lastAt >= cooldownMs) {
      this.lane = lane;
      this.lastAt = now;
      this.candidateLane = null;
    }
  }

  _measure(lms) {
    const ls = lms?.[LM.LEFT_SHOULDER];
    const rs = lms?.[LM.RIGHT_SHOULDER];
    if (!visible(ls) || !visible(rs)) return {
      valid: false, confidence: 0, warning: '需要清晰看到双肩', warningCode: 'shoulders-not-visible',
    };
    const shoulder = midpoint(ls, rs);
    const shoulderWidth = Math.max(0.001, Math.hypot(ls.x - rs.x, ls.y - rs.y));
    const base = {
      valid: true,
      confidence: Math.min(ls.visibility ?? 0, rs.visibility ?? 0),
      centerX: shoulder.x,
      rawHorizontal: 0,
      shoulderWidth,
    };
    if (this.mode === RACING_CONTROL_MODES.fullBody) {
      const lh = lms?.[LM.LEFT_HIP]; const rh = lms?.[LM.RIGHT_HIP];
      if (!visible(lh) || !visible(rh)) return {
        valid: false, confidence: base.confidence, warning: '全身模式需要双髋进入画面', warningCode: 'hips-not-visible',
      };
      const hip = midpoint(lh, rh);
      // 正值始终表示原始图像向右，随后由唯一归一化函数转换为镜像预览/游戏方向。
      base.rawHorizontal = Math.atan2(shoulder.x - hip.x, hip.y - shoulder.y) * 180 / Math.PI;
    }
    if (this.mode === RACING_CONTROL_MODES.gesture) {
      const lw = lms?.[LM.LEFT_WRIST]; const rw = lms?.[LM.RIGHT_WRIST];
      const le = lms?.[LM.LEFT_ELBOW]; const re = lms?.[LM.RIGHT_ELBOW];
      const leftVisible = visible(lw);
      const rightVisible = visible(rw);
      if (!leftVisible && !rightVisible) return {
        valid: false,
        confidence: base.confidence,
        warning: '手势模式需要至少一只手腕进入画面',
        warningCode: (lw?.visibility > 0.1 || rw?.visibility > 0.1) ? 'low-confidence' : 'wrists-not-visible',
      };
      if (shoulderWidth < GESTURE_STEERING.minShoulderWidth) return {
        valid: false, confidence: base.confidence, warning: '请正对摄像头并露出双肩', warningCode: 'shoulder-width-invalid',
      };
      const torsoScale = Math.max(
        shoulderWidth,
        visible(le, 0.3) && visible(re, 0.3)
          ? (Math.hypot(ls.x - le.x, ls.y - le.y) + Math.hypot(rs.x - re.x, rs.y - re.y)) / 2
          : 0,
        0.04,
      );
      const leftRaise = leftVisible ? (ls.y - lw.y) / torsoScale : Number.NEGATIVE_INFINITY;
      const rightRaise = rightVisible ? (rs.y - rw.y) / torsoScale : Number.NEGATIVE_INFINITY;
      const smoothRaise = (side, value, isVisible) => {
        if (!isVisible || !Number.isFinite(value)) {
          this.handRaiseSmooth[side] = 0;
          this.handRaisedState[side] = false;
          return false;
        }
        const raisedAmount = Math.max(0, value);
        if (raisedAmount === 0) {
          this.handRaiseSmooth[side] = 0;
          this.handRaisedState[side] = false;
          return false;
        }
        this.handRaiseSmooth[side] = this.handRaiseSmooth[side] * (1 - GESTURE_STEERING.smoothing)
          + raisedAmount * GESTURE_STEERING.smoothing;
        const threshold = this.handRaisedState[side]
          ? GESTURE_STEERING.exitThreshold : GESTURE_STEERING.enterThreshold;
        this.handRaisedState[side] = this.handRaiseSmooth[side] >= threshold;
        return this.handRaisedState[side];
      };
      const leftRaised = smoothRaise('left', leftRaise, leftVisible);
      const rightRaised = smoothRaise('right', rightRaise, rightVisible);
      base.bothGesture = leftRaised && rightRaised;
      // 非活动手只需没有达到“举起”阈值；不再要求其必须明显低于肩部。
      base.leftGesture = leftRaised && !rightRaised;
      base.rightGesture = rightRaised && !leftRaised;
    }
    return base;
  }

  snapshot() {
    return {
      mode: this.mode,
      lane: this.lane,
      steer: this.steer,
      inputStrength: this.inputStrength,
      confidence: this.confidence,
      warning: this.warning,
      warningCode: this.warningCode,
      available: this.available,
      rawHorizontal: this.rawHorizontal,
      normalizedHorizontal: this.normalizedHorizontal,
      rawHandHorizontal: this.rawHandHorizontal,
      smoothedHandHorizontal: this.smoothedHandHorizontal,
      enterThreshold: GESTURE_STEERING.enterThreshold,
      exitThreshold: GESTURE_STEERING.exitThreshold,
      neutralZone: GESTURE_STEERING.exitThreshold,
      holdProgress: this.holdProgress,
    };
  }
}
