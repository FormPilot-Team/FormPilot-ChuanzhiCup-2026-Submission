const LM = Object.freeze({
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
});

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const visible = (point, minimum = 0.55) => Boolean(point) && (point.visibility ?? 0) >= minimum;

function armMeasurement(landmarks, side, shoulderWidth) {
  const shoulder = landmarks[LM[`${side}_SHOULDER`]];
  const elbow = landmarks[LM[`${side}_ELBOW`]];
  const wrist = landmarks[LM[`${side}_WRIST`]];
  if (![shoulder, elbow, wrist].every((point) => visible(point))) return { valid: false };
  const upper = distance(shoulder, elbow);
  const lower = distance(elbow, wrist);
  const span = distance(shoulder, wrist);
  const straightness = span / Math.max(0.001, upper + lower);
  const reach = span / Math.max(0.001, shoulderWidth);
  const forward = ((shoulder.z || 0) - (wrist.z || 0)) / Math.max(0.001, shoulderWidth);
  return {
    valid: true,
    shoulder,
    elbow,
    wrist,
    straightness,
    reach,
    forward,
    extended: straightness >= 0.84 && reach >= 0.92 && forward >= 0.08,
  };
}

export class BoxingPoseDetector {
  constructor({ cooldownMs = 260 } = {}) {
    this.cooldownMs = cooldownMs;
    this.eventId = 0;
    this.lastEventAt = -Infinity;
    this.latched = new Set();
    this.lastSnapshot = this._safeSnapshot();
  }

  reset() {
    this.eventId = 0;
    this.lastEventAt = -Infinity;
    this.latched.clear();
    this.lastSnapshot = this._safeSnapshot();
    return this.lastSnapshot;
  }

  update(landmarks, now = performance.now()) {
    const required = [LM.NOSE, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_ELBOW, LM.RIGHT_ELBOW, LM.LEFT_WRIST, LM.RIGHT_WRIST];
    if (!Array.isArray(landmarks) || required.some((index) => !visible(landmarks[index]))) {
      this.latched.clear();
      this.lastSnapshot = this._safeSnapshot('请确保头部、肩部、肘部和手腕进入画面');
      return this.lastSnapshot;
    }

    const nose = landmarks[LM.NOSE];
    const leftShoulder = landmarks[LM.LEFT_SHOULDER];
    const rightShoulder = landmarks[LM.RIGHT_SHOULDER];
    const leftWrist = landmarks[LM.LEFT_WRIST];
    const rightWrist = landmarks[LM.RIGHT_WRIST];
    const shoulderWidth = distance(leftShoulder, rightShoulder);
    if (shoulderWidth < 0.035) {
      this.latched.clear();
      this.lastSnapshot = this._safeSnapshot('请正对摄像头并保持肩部清晰可见');
      return this.lastSnapshot;
    }

    const shoulderMidX = (leftShoulder.x + rightShoulder.x) * 0.5;
    const shoulderMidY = (leftShoulder.y + rightShoulder.y) * 0.5;
    const leftArm = armMeasurement(landmarks, 'LEFT', shoulderWidth);
    const rightArm = armMeasurement(landmarks, 'RIGHT', shoulderWidth);
    const guard = leftWrist.y < shoulderMidY - shoulderWidth * 0.08
      && rightWrist.y < shoulderMidY - shoulderWidth * 0.08
      && Math.abs(leftWrist.x - shoulderMidX) < shoulderWidth * 0.9
      && Math.abs(rightWrist.x - shoulderMidX) < shoulderWidth * 0.9;
    const lean = (nose.x - shoulderMidX) / shoulderWidth;
    const dodgeLeft = lean < -0.22;
    const dodgeRight = lean > 0.22;
    const candidates = [
      ['jab-left', leftArm.extended],
      ['jab-right', rightArm.extended],
      ['guard', guard],
      ['dodge-left', dodgeLeft],
      ['dodge-right', dodgeRight],
    ];

    let eventType = null;
    let quality = 0;
    for (const [type, active] of candidates) {
      if (!active) {
        this.latched.delete(type);
        continue;
      }
      if (this.latched.has(type) || now - this.lastEventAt < this.cooldownMs) continue;
      this.latched.add(type);
      this.lastEventAt = now;
      this.eventId += 1;
      eventType = type;
      if (type.startsWith('jab')) {
        const arm = type === 'jab-left' ? leftArm : rightArm;
        quality = clamp((arm.straightness - 0.78) * 3.4 + arm.forward * 0.25, 0.55, 1);
      } else if (type === 'guard') {
        quality = clamp(1 - Math.abs(leftWrist.y - rightWrist.y) / shoulderWidth, 0.55, 1);
      } else {
        quality = clamp((Math.abs(lean) - 0.18) * 2.8, 0.55, 1);
      }
      break;
    }

    const guardHeight = clamp((shoulderMidY - Math.max(leftWrist.y, rightWrist.y)) / Math.max(0.001, shoulderWidth) + 0.45);
    const accuracy = Math.round(clamp((leftArm.straightness + rightArm.straightness) * 0.25 + guardHeight * 0.5) * 100);
    this.lastSnapshot = {
      tracking: true,
      eventId: this.eventId,
      eventType,
      quality,
      guard,
      guardHeight,
      lean: clamp(lean, -1, 1),
      leftExtension: leftArm.valid ? clamp(leftArm.reach / 1.3) : 0,
      rightExtension: rightArm.valid ? clamp(rightArm.reach / 1.3) : 0,
      accuracy,
      warning: null,
    };
    return { ...this.lastSnapshot };
  }

  _safeSnapshot(warning = '等待动作识别') {
    return {
      tracking: false,
      eventId: this.eventId,
      eventType: null,
      quality: 0,
      guard: false,
      guardHeight: 0,
      lean: 0,
      leftExtension: 0,
      rightExtension: 0,
      accuracy: 0,
      warning,
    };
  }
}

export const BOXING_LANDMARKS = LM;
