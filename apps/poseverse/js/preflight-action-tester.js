import { getRunnerArmCrossSignal } from './temple-runner-logic.js';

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
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
});

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
const visible = (point, threshold = 0.48) => Boolean(point) && (point.visibility ?? 0) >= threshold;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const includesAny = (value, words) => words.some((word) => value.includes(word));
const actionKey = (action) => String(action?.testId || action?.id || action?.title || action || '');
const UPPER_BODY_SHIFT_ENTER = 0.18;
const UPPER_BODY_NEUTRAL_MAX = 0.16;

function isControlCentered(controls = {}) {
  // 上身闯关的 inputStrength 是原始肩宽归一化位移；steer 已被 / 0.32 放大，
  // 不能再次直接套用 0.16，否则回中死区会被错误压缩到约 0.05 肩宽。
  if (controls.mode === 'upper-body' && Number.isFinite(controls.inputStrength)) {
    return Math.abs(controls.inputStrength) <= UPPER_BODY_NEUTRAL_MAX;
  }
  return Math.abs(controls.steer || 0) < 0.16;
}

function armFeatures(landmarks, side, shoulderWidth) {
  const shoulder = landmarks?.[LM[`${side}_SHOULDER`]];
  const elbow = landmarks?.[LM[`${side}_ELBOW`]];
  const wrist = landmarks?.[LM[`${side}_WRIST`]];
  if (![shoulder, elbow, wrist].every((point) => visible(point))) return { valid: false, straightness: 0, reach: 0 };
  const upper = distance(shoulder, elbow);
  const lower = distance(elbow, wrist);
  const span = distance(shoulder, wrist);
  return {
    valid: true,
    straightness: span / Math.max(0.001, upper + lower),
    reach: span / Math.max(0.001, shoulderWidth),
    forward: ((shoulder.z || 0) - (wrist.z || 0)) / Math.max(0.001, shoulderWidth),
  };
}

export function analyzePreflightPose(landmarks, controls = {}, baselineHipY = null) {
  const gestureMode = controls.mode === 'gesture' || controls.handsAvailable === true;
  if (gestureMode) {
    const handTracking = controls.tracking === true && controls.handFresh !== false;
    return {
      tracking: handTracking,
      poseTracking: false,
      handTracking,
      handsAvailable: controls.handsAvailable === true,
      gestureMode: true,
      gesture: handTracking ? String(controls.gesture || 'transition') : 'none',
      steeringDirection: handTracking && ['left', 'right'].includes(controls.steeringDirection)
        ? controls.steeringDirection : 'neutral',
      steeringCalibrated: handTracking && controls.steeringCalibrated === true,
      steeringPhase: handTracking && typeof controls.steeringPhase === 'string'
        ? controls.steeringPhase : 'calibrating',
      returnProgress: handTracking ? clamp(controls.returnProgress || 0) : 0,
      openPalm: handTracking && controls.openPalm === true,
      fist: handTracking && (controls.fist === true || (controls.brake || 0) > 0.5),
      lateral: handTracking && Math.abs(controls.steer || 0) > 0.28,
      stable: handTracking && Math.abs(controls.steer || 0) < 0.16,
      confidence: clamp(handTracking ? (controls.palmQuality || controls.confidence || 0) : 0),
      warning: typeof controls.warning === 'string' ? controls.warning : '',
      warningCode: typeof controls.modeWarningCode === 'string' ? controls.modeWarningCode : '',
    };
  }
  const leftShoulder = landmarks?.[LM.LEFT_SHOULDER];
  const rightShoulder = landmarks?.[LM.RIGHT_SHOULDER];
  const leftElbow = landmarks?.[LM.LEFT_ELBOW];
  const rightElbow = landmarks?.[LM.RIGHT_ELBOW];
  const leftWrist = landmarks?.[LM.LEFT_WRIST];
  const rightWrist = landmarks?.[LM.RIGHT_WRIST];
  const nose = landmarks?.[LM.NOSE];
  const shouldersReady = [leftShoulder, rightShoulder].every((point) => visible(point));
  const headReady = visible(nose);
  const headShouldersReady = shouldersReady && headReady;
  const wristsReady = [leftWrist, rightWrist].every((point) => visible(point));
  const leftArmReady = [leftShoulder, leftElbow, leftWrist].every((point) => visible(point));
  const rightArmReady = [rightShoulder, rightElbow, rightWrist].every((point) => visible(point));
  const armsReady = leftArmReady && rightArmReady;
  // 上半身控制实际只依赖双肩；手腕、髋部按当前动作分别检查，不能作为全局开门条件。
  const poseTracking = shouldersReady;
  const tracking = poseTracking || controls.tracking === true;
  if (!poseTracking) {
    return {
      tracking,
      poseTracking: false,
      shouldersReady: false,
      headShouldersReady: false,
      wristsReady: false,
      leftArmReady: false,
      rightArmReady: false,
      armsReady: false,
      hipsReady: false,
      lowerBodyReady: false,
      fullBody: false,
      openPalm: controls.openPalm === true,
      fist: controls.fist === true || (controls.brake || 0) > 0.5,
      lateral: Math.abs(controls.steer || 0) > 0.28,
      controlLateral: controls.tracking === true && (
        Math.abs(controls.steer || 0) > 0.28 || Math.abs(controls.inputStrength || 0) > 0.32
      ),
      step: (controls.stepRate || 0) > 0.35,
      handsUp: controls.handsRaised === true,
      armsOpen: false,
      reachSide: false,
      stable: tracking && isControlCentered(controls),
      confidence: clamp(controls.confidence || controls.palmQuality || 0),
    };
  }

  const shoulderWidth = Math.max(0.001, distance(leftShoulder, rightShoulder));
  const shoulderMid = {
    x: (leftShoulder.x + rightShoulder.x) * 0.5,
    y: (leftShoulder.y + rightShoulder.y) * 0.5,
  };
  const leftArm = armFeatures(landmarks, 'LEFT', shoulderWidth);
  const rightArm = armFeatures(landmarks, 'RIGHT', shoulderWidth);
  const headLean = headReady ? (nose.x - shoulderMid.x) / shoulderWidth : 0;
  const bothHandsUp = wristsReady
    && leftWrist.y < shoulderMid.y - shoulderWidth * 0.08
    && rightWrist.y < shoulderMid.y - shoulderWidth * 0.08;
  const guard = bothHandsUp
    && Math.abs(leftWrist.x - shoulderMid.x) < shoulderWidth
    && Math.abs(rightWrist.x - shoulderMid.x) < shoulderWidth;
  const armSpan = wristsReady ? distance(leftWrist, rightWrist) / shoulderWidth : 0;
  const punch = [leftArm, rightArm].some((arm) => arm.valid && arm.straightness > 0.82 && arm.reach > 0.9);
  const leftHip = landmarks?.[LM.LEFT_HIP];
  const rightHip = landmarks?.[LM.RIGHT_HIP];
  const leftKnee = landmarks?.[LM.LEFT_KNEE];
  const rightKnee = landmarks?.[LM.RIGHT_KNEE];
  const leftAnkle = landmarks?.[LM.LEFT_ANKLE];
  const rightAnkle = landmarks?.[LM.RIGHT_ANKLE];
  const hipsVisible = visible(leftHip) && visible(rightHip);
  const lowerBodyReady = hipsVisible
    && visible(leftKnee) && visible(rightKnee);
  const fullBody = [leftHip, rightHip, leftKnee, rightKnee, leftAnkle, rightAnkle].every((point) => visible(point));
  const hipMid = hipsVisible ? {
    x: (leftHip.x + rightHip.x) * 0.5,
    y: (leftHip.y + rightHip.y) * 0.5,
  } : null;
  // 与游戏一致：赛车/忍者侧倾看肩线相对髋部的水平偏移，而不是只看头部。
  const torsoLean = hipMid ? (shoulderMid.x - hipMid.x) / shoulderWidth : headLean;
  const hipY = visible(leftHip) && visible(rightHip) ? (leftHip.y + rightHip.y) * 0.5 : null;
  const baselineDelta = Number.isFinite(hipY) && Number.isFinite(baselineHipY) ? hipY - baselineHipY : 0;
  const ankleLift = fullBody ? Math.abs(leftAnkle.y - rightAnkle.y) : 0;
  const kneeLift = fullBody ? Math.abs(leftKnee.y - rightKnee.y) : 0;
  const controlLateral = controls.tracking === true && (
    Math.abs(controls.steer || 0) > 0.28 || Math.abs(controls.inputStrength || 0) > 0.32
  );
  const armsOpen = wristsReady && armSpan > 1.5
    && (!hipMid || (leftWrist.y < hipMid.y && rightWrist.y < hipMid.y));
  const reachSide = [leftWrist, rightWrist].some((wrist) => (
    visible(wrist)
    && wrist.y < shoulderMid.y - shoulderWidth * 0.1
    && Math.abs(wrist.x - shoulderMid.x) > shoulderWidth * 0.6
  ));
  const armsCross = armsReady && getRunnerArmCrossSignal({
    detected: true,
    ls: leftShoulder,
    rs: rightShoulder,
    lw: leftWrist,
    rw: rightWrist,
    shoulderMid,
    hipMid,
    shoulderWidth,
  }).matched;
  return {
    tracking,
    poseTracking,
    shouldersReady,
    headShouldersReady,
    wristsReady,
    leftArmReady,
    rightArmReady,
    armsReady,
    hipsReady: hipsVisible,
    lowerBodyReady,
    fullBody,
    shoulderCenterX: shoulderMid.x,
    shoulderWidth,
    hipY,
    openPalm: controls.openPalm === true,
    fist: controls.fist === true || (controls.brake || 0) > 0.5,
    lateral: Math.abs(torsoLean) > 0.22 || controlLateral,
    controlLateral,
    step: (controls.stepRate || 0) > 0.35 || kneeLift > shoulderWidth * 0.32,
    handsUp: bothHandsUp || controls.handsRaised === true,
    handsDown: wristsReady
      && leftWrist.y > shoulderMid.y + shoulderWidth * 0.16
      && rightWrist.y > shoulderMid.y + shoulderWidth * 0.16,
    guard,
    punch,
    armSpan,
    armsOpen,
    armsCross,
    reachSide,
    stretch: armsOpen || (leftArm.reach > 0.95 && rightArm.reach > 0.95),
    crouch: baselineDelta > Math.max(0.025, shoulderWidth * 0.16),
    jump: baselineDelta < -Math.max(0.025, shoulderWidth * 0.14),
    kick: fullBody && (ankleLift > shoulderWidth * 0.38 || kneeLift > shoulderWidth * 0.42),
    stable: Math.abs(torsoLean) < 0.16 && isControlCentered(controls),
    confidence: clamp((controls.confidence || 0.75) * (tracking ? 1 : 0)),
  };
}

export function evaluatePreflightAction(action, features = {}) {
  const value = actionKey(action);
  switch (value) {
    case 'palm-open': return { matched: features.openPalm === true, hint: '请将五指完整展开并保持手掌入镜' };
    case 'palm-steer': return { matched: features.openPalm === true && features.lateral === true, hint: '保持张手，将整只手掌水平移动到一侧' };
    case 'palm-fist': return { matched: features.fist === true, hint: '请完整握拳并短暂停留' };
    case 'march': return { matched: features.step === true, hint: '请完成一次左右交替踏步' };
    case 'torso-lean': return { matched: features.lateral === true, hint: '请让肩线相对髋部向一侧清晰倾斜' };
    case 'upper-shift': return { matched: features.upperShift === true, hint: '保持肩线水平，将头肩整体横移到一侧' };
    case 'hands-up': return { matched: features.handsUp === true, hint: '请将双手同时抬过肩线并保持' };
    case 'neutral-center': return { matched: features.stable === true, hint: '请回到画面中线并稳定保持' };
    case 'crouch': return { matched: features.crouch === true, hint: '请屈膝或降低肩部高度，缓慢下沉重心' };
    case 'arms-cross': return { matched: features.armsCross === true, hint: '请将双臂在胸前交叉成 X，并短暂保持' };
    case 'arms-open': return { matched: features.armsOpen === true, hint: '请将双臂向身体两侧展开，手腕保持在髋部以上' };
    case 'reach-side': return { matched: features.reachSide === true, hint: '请将一侧手臂清晰伸向左上或右上目标' };
    case 'guard': return { matched: features.guard === true, hint: '请将双拳抬到面部两侧形成护架' };
    case 'punch': return { matched: features.punch === true, hint: '请向前完成一次清晰直拳并立即收回' };
    case 'dodge': return { matched: features.lateral === true, hint: '请让头肩向一侧倾斜并及时回中' };
    default: break;
  }
  // 兼容旧配置与已有外部调用；新预检配置统一走上面的显式动作 ID。
  if (includesAny(value, ['张手'])) return { matched: features.openPalm === true, hint: '请将五指完整展开并保持手掌入镜' };
  if (includesAny(value, ['握拳', '刹车'])) return { matched: features.fist === true, hint: '请完整握拳并短暂停留' };
  if (includesAny(value, ['水平移动', '转向', '侧移', '换道', '闪避', '侧步'])) return { matched: features.lateral === true, hint: '请向左或向右完成一次清晰移动' };
  if (includesAny(value, ['踏步', '跟拍'])) return { matched: features.step === true, hint: '请完成一次左右交替踏步' };
  if (includesAny(value, ['轻跳', '越障'])) return { matched: features.jump === true || features.handsUp === true, hint: '请在舒适范围内完成一次轻跳或替代举手动作' };
  if (includesAny(value, ['下压'])) return { matched: features.handsDown === true, hint: '请将双手平稳下压到胸口以下' };
  if (includesAny(value, ['下沉', '滑行'])) return { matched: features.crouch === true, hint: '请缓慢降低重心并保持膝盖方向稳定' };
  if (includesAny(value, ['格挡', '护架'])) return { matched: features.guard === true, hint: '请将双手抬到面部两侧形成护架' };
  if (includesAny(value, ['出拳', '直拳', '攻击'])) return { matched: features.punch === true, hint: '请向前完成一次清晰出拳并立即收回' };
  if (includesAny(value, ['踢球'])) return { matched: features.kick === true, hint: '请稳定支撑脚并小幅抬起另一侧小腿' };
  if (includesAny(value, ['投掷', '引臂'])) return { matched: features.punch === true || features.stretch === true, hint: '请完成引臂并向前送臂' };
  if (includesAny(value, ['举起', '上举', '抬起'])) return { matched: features.handsUp === true, hint: '请将双手抬过肩线并保持' };
  if (includesAny(value, ['伸展'])) return { matched: features.stretch === true || features.handsUp === true, hint: '请跟随虚拟人物完成舒适伸展' };
  if (includesAny(value, ['平衡', '站姿', '站立', '坐姿', '瞄准', '回中'])) return { matched: features.stable === true, hint: '请回到画面中心并稳定保持' };
  return { matched: features.tracking === true, hint: '请跟随虚拟人物完成当前动作' };
}

const BOTH_ARM_ACTIONS = new Set(['hands-up', 'arms-cross', 'arms-open', 'guard']);
const ANY_ARM_ACTIONS = new Set(['reach-side', 'punch']);
const LOWER_BODY_ACTIONS = new Set(['march']);
const FULL_BODY_ACTIONS = new Set(['kick']);

function getActionReadiness(action, features = {}, controlMode = null) {
  const key = actionKey(action);
  if (features.gestureMode || key.startsWith('palm-')) {
    if (features.tracking === true) return { ready: true, hint: '' };
    return {
      ready: false,
      hint: !features.handsAvailable
        ? '手势识别模块未就绪，请重新进入本页后重试'
        : (features.warning || '请将一只完整手掌放入画面中央，手腕和五指都要可见'),
    };
  }

  const shoulderHint = features.tracking
    ? '请让双肩清晰进入画面'
    : '请进入摄像头画面，让头部和双肩清晰可见';
  if (!features.shouldersReady) return { ready: false, hint: shoulderHint };

  if (BOTH_ARM_ACTIONS.has(key)) {
    return features.armsReady
      ? { ready: true, hint: '' }
      : { ready: false, hint: '请稍微向后移动，确保双肩、手肘和双手腕完整入镜' };
  }
  if (ANY_ARM_ACTIONS.has(key)) {
    return features.leftArmReady || features.rightArmReady
      ? { ready: true, hint: '' }
      : { ready: false, hint: '请稍微向后移动，确保至少一侧手肘和手腕完整入镜' };
  }
  if (key === 'torso-lean') {
    if (controlMode === 'full-body') {
      return features.hipsReady
        ? { ready: true, hint: '' }
        : { ready: false, hint: '请向后移动，确保双肩和髋部清晰入镜' };
    }
    return features.headShouldersReady || features.hipsReady
      ? { ready: true, hint: '' }
      : { ready: false, hint: '请让头部和双肩同时清晰入镜' };
  }
  if (key === 'crouch' || key === 'jump') {
    return features.hipsReady
      ? { ready: true, hint: '' }
      : { ready: false, hint: '请向后移动，确保双肩和髋部清晰入镜' };
  }
  if (LOWER_BODY_ACTIONS.has(key)) {
    return features.lowerBodyReady
      ? { ready: true, hint: '' }
      : { ready: false, hint: '请向后移动，确保髋部和双膝完整入镜' };
  }
  if (FULL_BODY_ACTIONS.has(key)) {
    return features.fullBody
      ? { ready: true, hint: '' }
      : { ready: false, hint: '请向后移动，确保从双肩到双脚完整入镜' };
  }
  return { ready: true, hint: '' };
}

const DISCRETE_ACTIONS = new Set(['palm-steer', 'march', 'torso-lean', 'upper-shift', 'reach-side', 'punch', 'dodge']);
const isDiscreteAction = (action) => DISCRETE_ACTIONS.has(actionKey(action)) || includesAny(actionKey(action), [
  '转向', '侧移', '换道', '闪避', '侧步', '踏步', '轻跳', '越障', '出拳', '直拳', '攻击', '踢球', '投掷', '引臂',
]);

export class PreflightActionTestSession {
  constructor(actions = [], options = {}) {
    this.actions = [];
    this.controlMode = options.controlMode || null;
    this.reset(actions, options);
  }

  reset(actions = this.actions, options = {}) {
    this.actions = [...actions];
    this.controlMode = options.controlMode || this.controlMode || null;
    this.currentIndex = 0;
    this.passed = new Set();
    this.holdStartedAt = null;
    this.lastMatchedAt = -Infinity;
    this.baselineHipY = null;
    this.baselineShoulderX = null;
    this.palmSteerMoved = false;
    this.completed = this.actions.length === 0;
    return this.snapshot();
  }

  select(index) {
    const safe = Math.max(0, Math.min(this.actions.length - 1, Number(index) || 0));
    if (this.passed.has(safe)) return this.snapshot();
    this.currentIndex = safe;
    this.holdStartedAt = null;
    this.lastMatchedAt = -Infinity;
    this.palmSteerMoved = false;
    return this.snapshot();
  }

  update(frame = {}, now = performance.now()) {
    if (this.completed) return this.snapshot();
    const action = this.actions[this.currentIndex];
    let features = frame.simulated === true
      ? { tracking: true, poseTracking: true, stable: true, confidence: 0.96 }
      : analyzePreflightPose(frame.landmarks, frame.controls, this.baselineHipY);
    if (frame.simulated !== true
      && Number.isFinite(features.shoulderCenterX)
      && Number.isFinite(features.shoulderWidth)) {
      if (!Number.isFinite(this.baselineShoulderX)) this.baselineShoulderX = features.shoulderCenterX;
      const shoulderShift = (features.shoulderCenterX - this.baselineShoulderX)
        / Math.max(0.001, features.shoulderWidth);
      const shoulderShiftMagnitude = Math.abs(shoulderShift);
      features = {
        ...features,
        shoulderShift,
        upperShift: shoulderShiftMagnitude > UPPER_BODY_SHIFT_ENTER || features.controlLateral === true,
        stable: features.stable === true && shoulderShiftMagnitude <= UPPER_BODY_NEUTRAL_MAX,
      };
      if (shoulderShiftMagnitude < 0.06) {
        this.baselineShoulderX += (features.shoulderCenterX - this.baselineShoulderX) * 0.012;
      }
    }
    if (Number.isFinite(features.hipY) && !features.crouch && !features.jump) {
      this.baselineHipY = Number.isFinite(this.baselineHipY)
        ? this.baselineHipY * 0.96 + features.hipY * 0.04
        : features.hipY;
    }
    let evaluation = frame.simulated === true
      ? { matched: true, hint: '演示测试进行中' }
      : evaluatePreflightAction(action, features);
    if (frame.simulated !== true && actionKey(action) === 'palm-steer') {
      evaluation = {
        matched: features.openPalm === true && features.lateral === true,
        hint: '保持张手，移动到左侧、中间或右侧即可选择对应车道',
      };
    }
    const readiness = frame.simulated === true
      ? { ready: true, hint: '' }
      : getActionReadiness(action, features, this.controlMode);
    if (!readiness.ready) {
      this.holdStartedAt = null;
      return this.snapshot({
        tracking: false,
        progress: 0,
        hint: readiness.hint,
        gestureSignal: features.gesture || 'none',
        steeringDirection: features.steeringDirection || 'neutral',
        warningCode: features.warningCode || '',
      });
    }
    if (evaluation.matched) {
      if (this.holdStartedAt === null) this.holdStartedAt = now;
      this.lastMatchedAt = now;
    } else if (now - this.lastMatchedAt > 140) {
      this.holdStartedAt = null;
    }
    const requiredMs = frame.simulated === true ? 360 : isDiscreteAction(action) ? 220 : 520;
    const progress = this.holdStartedAt === null ? 0 : clamp((now - this.holdStartedAt) / requiredMs);
    if (progress >= 1) {
      this.passed.add(this.currentIndex);
      let next = this.actions.findIndex((_item, index) => index > this.currentIndex && !this.passed.has(index));
      if (next === -1) next = this.actions.findIndex((_item, index) => !this.passed.has(index));
      if (next === -1) {
        this.completed = true;
      } else {
        this.currentIndex = next;
        this.holdStartedAt = null;
        this.lastMatchedAt = -Infinity;
        this.palmSteerMoved = false;
      }
    }
    return this.snapshot({
      tracking: true,
      progress: this.completed ? 1 : progress,
      hint: this.completed ? '全部动作测试通过' : evaluation.hint,
      confidence: features.confidence,
      gestureSignal: features.gesture || 'none',
      steeringDirection: features.steeringDirection || 'neutral',
      warningCode: features.warningCode || '',
    });
  }

  snapshot(extra = {}) {
    return {
      actions: this.actions,
      currentIndex: this.currentIndex,
      passed: [...this.passed],
      passedCount: this.passed.size,
      completed: this.completed,
      ...extra,
    };
  }
}
