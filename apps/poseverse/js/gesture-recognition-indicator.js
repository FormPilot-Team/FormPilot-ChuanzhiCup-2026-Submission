const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));

export function shouldSuppressGestureTrackingTakeover({
  type,
  controlMode,
  snapshotMode,
} = {}) {
  return type === 'tracking-lost'
    && (controlMode === 'gesture' || snapshotMode === 'gesture');
}

export function createGestureRecognitionIndicator(snapshot = {}) {
  if (snapshot.tracking !== true) {
    return {
      percent: 0,
      tone: 'lost',
      label: '未识别到手掌',
      detail: '将一只完整手掌放回画面中央',
    };
  }

  const confidence = clamp01(snapshot.confidence);
  const palmQuality = clamp01(snapshot.palmQuality);
  const palmFacing = clamp01(snapshot.palmFacing);
  let recognition = confidence * 0.42 + palmQuality * 0.38 + palmFacing * 0.2;
  if (snapshot.palmFullyVisible !== true) recognition *= 0.78;
  const percent = Math.round(clamp01(recognition) * 100);
  const tone = percent >= 75 ? 'good' : percent >= 45 ? 'partial' : 'weak';

  if (snapshot.palmFullyVisible !== true) {
    return { percent, tone, label: '手掌未完整入镜', detail: '露出手腕、掌心和五根手指' };
  }
  if (snapshot.steeringCalibrated !== true) {
    return { percent, tone, label: '正在自动对准方向中心', detail: '保持手掌可见即可，约 0.2 秒完成' };
  }
  if (snapshot.gesture === 'fist') {
    return { percent, tone, label: '握拳 · 刹车', detail: '刹车指令已确认' };
  }
  if (snapshot.gesture !== 'open') {
    return { percent, tone, label: '手型判断中', detail: '请明确张手或完整握拳' };
  }

  const steerStrength = Math.round(clamp01(Math.abs(snapshot.steer)) * 100);
  if (snapshot.steeringDirection === 'left') {
    return { percent, tone, label: '张手 · 左转', detail: `左转判断 ${steerStrength}%` };
  }
  if (snapshot.steeringDirection === 'right') {
    return { percent, tone, label: '张手 · 右转', detail: `右转判断 ${steerStrength}%` };
  }
  return { percent, tone, label: '张手 · 中间车道', detail: '手掌位于画面中间区域' };
}
