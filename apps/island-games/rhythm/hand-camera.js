import { HandControls } from './hand-controls.js';
import { HandTracker } from './hand-tracking.js';
import { loadVision } from './vision-runtime.js';
const control = new HandControls({ maxFrameGap: 1500 });
const tracker = new HandTracker();
const toggle = document.createElement('button');
toggle.type = 'button';
toggle.textContent = '开启手势识别';
const status = document.createElement('p');
status.setAttribute('role', 'status');
document.querySelector('aside').append(toggle, status);
let enabled = false,
  model = null,
  busy = false,
  lastVideo = -1,
  lastRun = 0,
  attempts = 0,
  loading = null;

function report(message) {
  status.textContent = message;
  document.dispatchEvent?.(
    new CustomEvent('rhythm-hand-status', { detail: message }),
  );
}
function resetHandModel() {
  loading?.abort();
  loading = null;
  enabled = false;
  resetTracking();
  lastVideo = -1;
  toggle.setAttribute('aria-pressed', 'false');
  toggle.textContent = '开启手势识别';
}
async function enableHands() {
  if (enabled) return;
  enabled = true;
  toggle.setAttribute('aria-pressed', 'true');
  toggle.textContent = '关闭手势识别';
  if (model) {
    report('手部识别已就绪，请让双手完整入镜');
    return;
  }
  const request = new AbortController();
  loading = request;
  report('正在加载手部识别，请稍候');
  try {
    const loaded = await loadVision('hand', {
      signal: request.signal,
      retry: attempts++,
      onFallback: () => report('正在联网加载手部识别，请稍候'),
    });
    if (loading !== request) {
      loaded.close?.();
      return;
    }
    model = loaded;
    loading = null;
    report('手部识别已就绪，请让双手完整入镜');
  } catch {
    if (loading !== request) return;
    resetHandModel();
    toggle.textContent = '重试手势识别';
    report('手部模型加载失败，请检查网络或游戏文件，点击“重新取景”');
  }
}
toggle.onclick = () => {
  if (!enabled) return enableHands();
  resetHandModel();
  report('手势识别已关闭');
};
function frame(now) {
  requestAnimationFrame(frame);
  const video = document.getElementById('cameraPreview');
  if (
    document.body.dataset.inputMode !== 'hand' ||
    !enabled ||
    !model ||
    busy ||
    document.hidden ||
    (document.body.dataset.v2Stage !== 'calibration' &&
      !['setup', 'play'].includes(document.body.dataset.flowScreen)) ||
    video.readyState < 2 ||
    video.currentTime === lastVideo ||
    now - lastRun < 40
  )
    return;
  lastVideo = video.currentTime;
  lastRun = now;
  busy = true;
  try {
    const result = model.detectForVideo(video, now);
    if (document.body.dataset.inputMode === 'hand') {
      const hands = tracker.update(
        result,
        now,
        document.body.dataset.activeMode !== 'handmove',
      );
      drawHands(video, hands);
      document.dispatchEvent(
        new CustomEvent('rhythm-hands', { detail: { hands, at: now } }),
      );
      if (
        document.body.dataset.v2Stage === 'calibration' ||
        document.body.dataset.helpOpen
      )
        return;
      if (
        document.body.dataset.flowScreen === 'play' &&
        document.body.dataset.handPaused !== 'true'
      )
        return;
    }
    if (
      document.body.dataset.flowScreen !== 'setup' &&
      document.body.dataset.handPaused !== 'true'
    )
      return;
    const navigationIndex = Math.max(
      0,
      (result.handedness || []).findIndex(
        (labels) => labels?.[0]?.categoryName?.toLowerCase() === 'left',
      ),
    );
    const navigationHand = result.handedness?.[navigationIndex]?.[0];
    const action = control.update(
      (navigationHand?.score ?? 0) >= 0.6
        ? result.landmarks?.[navigationIndex]
        : null,
      now,
      { identity: navigationHand?.categoryName || null },
    );
    if (!result.landmarks?.length) {
      status.textContent = '请让一只手完整入镜';
      return;
    }
    status.textContent =
      document.body.dataset.inputMode === 'hand'
        ? result.landmarks.length === 2
          ? '双手已识别 · 握拳保持确认开始'
          : '请让双手完整入镜，再握拳确认'
        : '手部已识别 · 握拳保持确认，张掌挥动选关';
    if (action === 'confirm') {
      document.dispatchEvent(new Event('rhythm-hand-confirm'));
      status.textContent = '已确认 · 请按取景提示完成校准';
    } else if (action && document.body.dataset.flowScreen === 'setup') {
      const select = document.getElementById('level');
      if (select.options.length > 1) {
        select.value = String(
          (Number(select.value) +
            (action === 'next' ? 1 : -1) +
            select.options.length) %
            select.options.length,
        );
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  } catch (error) {
    resetHandModel();
    const failed = model;
    model = null;
    failed?.close?.();
    report('手势识别中断，请点击“重新取景”');
    console.warn('Hand frame failed', error);
  } finally {
    busy = false;
  }
}
requestAnimationFrame(frame);
function resetTracking() {
  control.reset();
  tracker.reset();
}
document.addEventListener('visibilitychange', resetTracking);

for (const name of [
  'rhythm-flow-navigate',
  'rhythm-flow-play',
  'rhythm-result',
  'rhythm-feedback-clear',
])
  document.addEventListener(name, resetTracking);

const handEdges = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [0, 17],
];
function drawHands(video, hands) {
  const canvas = document.getElementById('poseCanvas');
  if (!canvas) return;
  if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
  if (canvas.height !== video.videoHeight)
    canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const [side, points] of Object.entries(hands)) {
    ctx.strokeStyle = side === 'left' ? '#65f5da' : '#d2a6ff';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = Math.max(2, canvas.width / 240);
    for (const chain of handEdges) {
      ctx.beginPath();
      chain.forEach((index, i) => {
        const p = points[index];
        ctx[i ? 'lineTo' : 'moveTo'](
          p.x * canvas.width,
          p.y * canvas.height,
        );
      });
      ctx.stroke();
    }
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(
        p.x * canvas.width,
        p.y * canvas.height,
        Math.max(3, canvas.width / 160),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  status.textContent =
    (hands.left ? '左手已识别' : '左手未识别') +
    ' · ' +
    (hands.right ? '右手已识别' : '右手未识别');
}

// Camera readiness starts the independent hand model; no second
// enable action is required.
const sharedVideo = document.getElementById('cameraPreview');
function enableForCamera() {
  toggle.hidden = status.hidden =
    document.body.dataset.inputMode !== 'hand';
  if (
    document.body.dataset.inputMode === 'hand' &&
    sharedVideo.srcObject &&
    !enabled
  )
    void enableHands();
}
sharedVideo.addEventListener('playing', enableForCamera);
document.addEventListener('rhythm-guide-reset', () => {
  if (document.body.dataset.inputMode !== 'hand') return;
  if (loading) resetHandModel();
  resetTracking();
  lastVideo = -1;
  enableForCamera();
});


new MutationObserver(enableForCamera).observe(document.body, {
  attributes: true,
  attributeFilter: ['data-input-mode'],
});

enableForCamera();
