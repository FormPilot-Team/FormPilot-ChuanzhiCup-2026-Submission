import { BoxingPoseDetector } from './boxing-actions.js';
import { BoxingRound } from './boxing-round.js';
import { BoxingScene } from './boxing-scene.js';
import { BoxingMotionPredictor } from './motion-prediction.js';

const ACTION_KEYS = Object.freeze({
  a: 'dodge-left',
  d: 'dodge-right',
  j: 'jab-left',
  k: 'jab-right',
  ' ': 'guard',
});

const formatTime = (milliseconds) => {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};

const PREDICTION_LABELS = Object.freeze({
  'jab-left': '左直拳',
  'jab-right': '右直拳',
  guard: '格挡',
  'dodge-left': '左闪',
  'dodge-right': '右闪',
});

export class BoxingGameController {
  constructor({ root, pose, video, onExit }) {
    this.root = root;
    this.pose = pose;
    this.video = video;
    this.onExit = onExit;
    this.page = root.querySelector('[data-dashboard-page="boxing"]');
    this.canvas = this.page?.querySelector('[data-boxing-canvas]');
    this.poseCanvas = this.page?.querySelector('[data-boxing-pose-canvas]');
    this.scene = this.canvas ? new BoxingScene(this.canvas) : null;
    this.detector = new BoxingPoseDetector();
    this.predictor = new BoxingMotionPredictor();
    this.round = new BoxingRound();
    this.mode = 'demo';
    this.active = false;
    this.animationFrame = 0;
    this.manualEventId = 0;
    this.pendingManualAction = null;
    this.latestInput = this.detector.lastSnapshot;
    this._lastRenderedResultAt = -1;
    this._bind();
  }

  async enter() {
    if (!this.page || !this.scene) return;
    this.active = true;
    this.round.reset(0);
    this.detector.reset();
    this.predictor.reset();
    this.page.dataset.boxingState = 'loading';
    this._showOverlay('ready');
    try {
      await this.scene.init();
      if (!this.active) return;
      this.page.dataset.boxingState = 'ready';
      this._renderState(this.round.snapshot(0), this.detector.lastSnapshot);
      this._startLoop();
    } catch (error) {
      console.error('拳击场景加载失败', error);
      this.page.dataset.boxingState = 'error';
      this._showOverlay('error');
    }
  }

  async start(mode = 'camera') {
    this.mode = mode;
    const cameraMode = mode === 'camera';
    this.page.dataset.boxingMode = mode;
    if (cameraMode) {
      this._setLoading('正在启用本地姿态识别…');
      try {
        if (!this.pose.ready) await this.pose.init(this.video);
        else await this.pose.resume?.();
      } catch (error) {
        console.error('拳击摄像头启动失败', error);
        this._setLoading('摄像头不可用，可先使用键盘试玩');
        this._showOverlay('camera-error');
        return;
      }
    }
    this.detector.reset();
    this.predictor.reset();
    this.round.start(performance.now());
    this.page.dataset.boxingState = 'running';
    this._showOverlay(null);
    this.page.querySelector('[data-boxing-game]')?.focus({ preventScroll: true });
  }

  exit() {
    this.leave();
    this.onExit?.();
  }

  leave() {
    this.active = false;
    cancelAnimationFrame(this.animationFrame);
    this.animationFrame = 0;
    if (this.mode === 'camera') void Promise.resolve(this.pose.suspend?.()).catch(() => {});
  }

  _bind() {
    if (!this.page || this.page.dataset.boxingBound === 'true') return;
    this.page.dataset.boxingBound = 'true';
    this.page.addEventListener('click', (event) => {
      const start = event.target.closest('[data-boxing-start]');
      if (start) { void this.start(start.dataset.boxingStart); return; }
      if (event.target.closest('[data-boxing-pause]')) {
        if (this.round.status === 'paused') {
          this.round.resume(performance.now());
          this._showOverlay(null);
        } else if (this.round.status === 'running') {
          this.round.pause(performance.now());
          this._showOverlay('pause');
        }
        return;
      }
      if (event.target.closest('[data-boxing-restart]')) { void this.start(this.mode); return; }
      if (event.target.closest('[data-boxing-exit]')) this.exit();
    });
    this.page.addEventListener('keydown', (event) => {
      if (!this.active) return;
      if (event.key === 'Escape') {
        this.page.querySelector('[data-boxing-pause]')?.click();
        event.preventDefault();
        return;
      }
      if (this.mode !== 'demo' || this.round.status !== 'running' || event.repeat) return;
      const action = ACTION_KEYS[String(event.key || '').toLowerCase()];
      if (!action) return;
      this.manualEventId += 1;
      this.pendingManualAction = { eventId: this.manualEventId, eventType: action, quality: 0.88 };
      event.preventDefault();
    });
    window.addEventListener('resize', () => this.scene?.resize());
  }

  _startLoop() {
    cancelAnimationFrame(this.animationFrame);
    const frame = (now) => {
      if (!this.active) return;
      const landmarks = this.mode === 'camera' ? this.pose.getImage?.() : null;
      const prediction = this.mode === 'camera'
        ? this.predictor.update(this.pose.getWorldSample?.() || this.pose.getWorld?.(), now)
        : null;
      let input = this.mode === 'camera'
        ? { ...this.detector.update(landmarks, now), prediction }
        : { ...this.latestInput, tracking: true, warning: null, eventType: null, eventId: this.manualEventId };
      if (this.pendingManualAction) {
        input = { ...input, ...this.pendingManualAction, tracking: true };
        this.pendingManualAction = null;
      }
      this.latestInput = input;
      const state = this.round.update(input, now);
      this.scene.render(now, state, input);
      this._renderState(state, input);
      if (state.status === 'finished') this._showOverlay('result');
      this.animationFrame = requestAnimationFrame(frame);
    };
    this.animationFrame = requestAnimationFrame(frame);
  }

  _renderState(state, input) {
    const setText = (selector, value) => {
      const element = this.page.querySelector(selector);
      if (element) element.textContent = String(value);
    };
    setText('[data-boxing-round]', `${state.round}/${state.rounds}`);
    setText('[data-boxing-time]', formatTime(state.remainingMs));
    setText('[data-boxing-score]', state.score.toLocaleString('zh-CN'));
    setText('[data-boxing-combo]', `x${state.combo}`);
    setText('[data-boxing-cue]', state.cue.label);
    setText('[data-boxing-hint]', state.cue.hint);
    setText('[data-boxing-accuracy]', `${this.mode === 'camera' ? input.accuracy : state.accuracy}%`);
    setText('[data-boxing-tracking]', this.mode === 'camera' ? (input.tracking ? '追踪就绪' : '等待入镜') : '键盘试玩');
    const prediction = input.prediction;
    const predictionText = this.mode !== 'camera' ? '预测仅用于摄像头模式'
      : !prediction?.ready ? `未来姿态预热 ${Math.round((prediction?.warmupProgress || 0) * 100)}%`
        : prediction.stage === 'observing' ? `未来姿态就绪 · ${prediction.inferenceMs.toFixed(1)} ms`
          : `预判 ${PREDICTION_LABELS[prediction.action] || prediction.action} ${Math.round(prediction.confidence * 100)}%`;
    setText('[data-boxing-prediction]', predictionText);
    setText('[data-boxing-result-score]', state.score);
    setText('[data-boxing-result-accuracy]', `${state.accuracy}%`);
    setText('[data-boxing-result-combo]', `x${state.bestCombo}`);
    this.page.style.setProperty('--boxing-stamina', `${state.stamina}%`);
    this.page.style.setProperty('--boxing-guard', `${state.opponentGuard}%`);
    this.page.style.setProperty('--boxing-cue-progress', `${Math.round((1 - state.cueProgress) * 100)}%`);
    const stamina = this.page.querySelector('.boxing-performance progress');
    const guard = this.page.querySelector('.boxing-guard-block progress');
    const cueTimer = this.page.querySelector('.boxing-cue progress');
    if (stamina) stamina.value = state.stamina;
    if (guard) guard.value = state.opponentGuard;
    if (cueTimer) cueTimer.value = Math.round((1 - state.cueProgress) * 100);
    this.page.dataset.boxingCue = state.cue.id;
    this.page.dataset.boxingPrediction = prediction?.stage || 'warming';
    const tracking = this.page.querySelector('[data-boxing-tracking-state]');
    tracking?.classList.toggle('is-ready', input.tracking === true);
    if (state.lastResult?.at !== this._lastRenderedResultAt) {
      this._lastRenderedResultAt = state.lastResult?.at ?? -1;
      this.page.dataset.boxingFeedback = state.lastResult?.type || '';
      clearTimeout(this._feedbackTimer);
      this._feedbackTimer = setTimeout(() => { this.page.dataset.boxingFeedback = ''; }, 340);
    }
    this._drawPose(input);
  }

  _drawPose(input) {
    const canvas = this.poseCanvas;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    const width = canvas.width = Math.max(1, canvas.clientWidth * (window.devicePixelRatio || 1));
    const height = canvas.height = Math.max(1, canvas.clientHeight * (window.devicePixelRatio || 1));
    context.clearRect(0, 0, width, height);
    context.lineWidth = Math.max(2, width * 0.018);
    context.lineCap = 'round';
    context.strokeStyle = input.tracking ? '#68dcff' : '#526189';
    context.fillStyle = input.tracking ? '#9f7dff' : '#526189';
    const cx = width * (0.5 - (input.lean || 0) * 0.08);
    const headY = height * 0.22;
    const shoulderY = height * 0.40;
    const hipY = height * 0.72;
    context.beginPath();
    context.arc(cx, headY, width * 0.085, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(cx, headY + width * 0.09);
    context.lineTo(cx, hipY);
    context.moveTo(cx - width * 0.2, shoulderY);
    context.lineTo(cx + width * 0.2, shoulderY);
    context.moveTo(cx - width * 0.18, shoulderY);
    context.lineTo(cx - width * (0.3 + (input.leftExtension || 0) * 0.13), height * 0.56);
    context.moveTo(cx + width * 0.18, shoulderY);
    context.lineTo(cx + width * (0.3 + (input.rightExtension || 0) * 0.13), height * 0.56);
    context.moveTo(cx, hipY);
    context.lineTo(cx - width * 0.16, height * 0.94);
    context.moveTo(cx, hipY);
    context.lineTo(cx + width * 0.16, height * 0.94);
    context.stroke();
    for (const x of [cx - width * 0.2, cx + width * 0.2]) {
      context.beginPath(); context.arc(x, shoulderY, width * 0.035, 0, Math.PI * 2); context.fill();
    }
  }

  _showOverlay(name) {
    this.page.querySelectorAll('[data-boxing-overlay]').forEach((overlay) => {
      overlay.hidden = overlay.dataset.boxingOverlay !== name;
    });
  }

  _setLoading(message) {
    const element = this.page.querySelector('[data-boxing-loading-copy]');
    if (element) element.textContent = message;
  }
}
