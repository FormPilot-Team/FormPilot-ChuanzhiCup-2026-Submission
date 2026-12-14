const FIELD_NAMES = [
  'inputSource', 'tracking', 'steeringAvailable', 'steppingAvailable', 'boostAvailable',
  'confidence', 'mode', 'modeWarningCode', 'inputStrength', 'rawHorizontal', 'normalizedHorizontal',
  'rawHandHorizontal', 'smoothedHandHorizontal', 'enterThreshold', 'exitThreshold', 'neutralZone', 'holdProgress',
  'steer', 'laneIntent', 'stepRate', 'stepCount',
  'handsRaised', 'boostReady', 'boostEventId', 'warning', 'timestamp',
  'predictionStage', 'predictionConfidence', 'predictionSteer', 'predictionSteerConfidence',
  'predictionIntent', 'predictionExecution', 'predictionIntentConfidence',
  'predictionStepRate', 'predictionStepConfidence', 'predictionBrakeConfidence',
  'predictionBoostPrepared', 'predictionInferenceMs',
  'sharedAssistWeight', 'sharedCollisionRisk', 'sharedSafetyActive', 'sharedPlayerSkill',
  'cameraState', 'poseState',
  'glbLoadStatus', 'activeVehicleType', 'visibleVehicleMeshCount', 'vehicleRootWorldPosition',
  'glbLocalPosition', 'glbScale', 'boundingBoxMin', 'boundingBoxMax', 'cameraDistance', 'cameraNearFar',
];

export const COLLAPSED_STORAGE_KEY = 'poseValidationPanelCollapsed';

function getSessionStorage() {
  try {
    return globalThis.sessionStorage;
  } catch {
    return null;
  }
}

export function readCollapsedState(storage) {
  try {
    return storage?.getItem(COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeCollapsedState(storage, collapsed) {
  try {
    storage?.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // sessionStorage may be unavailable in restricted browser contexts.
  }
}

export function trackingStatusClass(snapshot = {}) {
  if (snapshot.warning) return 'tracking-warning';
  return snapshot.tracking ? 'tracking-active' : 'tracking-inactive';
}

function formatValue(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3);
  if (value == null || value === '') return '—';
  return String(value);
}

export class PoseValidationPanel {
  constructor({
    poseTracker,
    racingInput,
    videoElement,
    sceneProvider = null,
    documentRef = document,
    storageRef,
    refreshMs = 100,
  }) {
    this.poseTracker = poseTracker;
    this.racingInput = racingInput;
    this.videoElement = videoElement;
    this.sceneProvider = sceneProvider;
    this.document = documentRef;
    this.storage = storageRef === undefined ? getSessionStorage() : storageRef;
    this.refreshMs = Math.max(100, refreshMs);
    this.cleanups = [];
    this.root = this._build();
    this.restoreControl = this._buildRestoreControl();
    this.document.body.append(this.root, this.restoreControl);
    this._bindCollapseControls();
    this._setCollapsed(readCollapsedState(this.storage), { persist: false });
    this.timer = setInterval(() => this.refresh(), this.refreshMs);
    this.refresh();
  }

  refresh() {
    const snapshot = this.racingInput.getSnapshot();
    this._updateTrackingIndicator(snapshot);
    if (this.collapsed) return;

    const debug = this.poseTracker.getDebugState?.() || {};
    const scene = this.sceneProvider?.();
    const vehicle = scene?.getVehicleDebugState?.() || {};
    const racingWorld = scene?.getRacingWorldDebugState?.() || {};
    const values = {
      inputSource: `${this.racingInput.getSource()} / ${debug.inputSource || 'none'}`,
      tracking: snapshot.tracking,
      confidence: snapshot.confidence,
      mode: snapshot.mode,
      steeringAvailable: snapshot.steeringAvailable,
      steppingAvailable: snapshot.steppingAvailable,
      boostAvailable: snapshot.boostAvailable,
      modeWarningCode: snapshot.modeWarningCode,
      inputStrength: snapshot.inputStrength,
      rawHorizontal: snapshot.rawHorizontal,
      normalizedHorizontal: snapshot.normalizedHorizontal,
      rawHandHorizontal: snapshot.rawHandHorizontal,
      smoothedHandHorizontal: snapshot.smoothedHandHorizontal,
      enterThreshold: snapshot.enterThreshold,
      exitThreshold: snapshot.exitThreshold,
      neutralZone: snapshot.neutralZone,
      holdProgress: snapshot.holdProgress,
      steer: snapshot.steer,
      laneIntent: snapshot.laneIntent,
      stepRate: snapshot.stepRate,
      stepCount: snapshot.stepCount,
      handsRaised: snapshot.handsRaised,
      boostReady: snapshot.boostReady,
      boostEventId: snapshot.boostEventId,
      warning: snapshot.warning,
      timestamp: snapshot.timestamp,
      predictionStage: snapshot.racingPrediction?.stage,
      predictionConfidence: snapshot.racingPrediction?.confidence,
      predictionIntent: snapshot.racingPrediction?.intent,
      predictionExecution: snapshot.racingPrediction?.execution,
      predictionIntentConfidence: snapshot.racingPrediction?.intentConfidence,
      predictionSteer: snapshot.racingPrediction?.steer,
      predictionSteerConfidence: snapshot.racingPrediction?.steerConfidence,
      predictionStepRate: snapshot.racingPrediction?.stepRate,
      predictionStepConfidence: snapshot.racingPrediction?.stepConfidence,
      predictionBrakeConfidence: snapshot.racingPrediction?.brakeConfidence,
      predictionBoostPrepared: snapshot.racingPrediction?.boostPrepared,
      predictionInferenceMs: snapshot.racingPrediction?.inferenceMs,
      sharedAssistWeight: racingWorld.sharedAssistWeight,
      sharedCollisionRisk: racingWorld.sharedCollisionRisk,
      sharedSafetyActive: racingWorld.sharedSafetyActive,
      sharedPlayerSkill: racingWorld.sharedPlayerSkill,
      cameraState: `${debug.inputSource || 'none'}:${debug.inputState || 'idle'}`,
      poseState: this.poseTracker.pose ? (this.poseTracker.ready ? 'ready' : 'initialized') : 'not initialized',
      glbLoadStatus: vehicle.glbLoadStatus,
      activeVehicleType: vehicle.activeVehicleType,
      visibleVehicleMeshCount: vehicle.visibleVehicleMeshCount,
      vehicleRootWorldPosition: vehicle.vehicleRootWorldPosition,
      glbLocalPosition: vehicle.glbLocalPosition,
      glbScale: vehicle.glbScale,
      boundingBoxMin: vehicle.boundingBoxMin,
      boundingBoxMax: vehicle.boundingBoxMax,
      cameraDistance: vehicle.cameraDistance,
      cameraNearFar: vehicle.cameraNear == null ? null : `${vehicle.cameraNear} / ${vehicle.cameraFar}`,
    };
    FIELD_NAMES.forEach((name) => {
      const element = this.root.querySelector(`[data-pose-field="${name}"]`);
      if (element) element.textContent = formatValue(values[name]);
    });
    const sourceSelect = this.root.querySelector('[data-pose-control="racing-source"]');
    if (sourceSelect && sourceSelect.value !== this.racingInput.getSource()) {
      sourceSelect.value = this.racingInput.getSource();
    }
  }

  async destroy() {
    clearInterval(this.timer);
    this.cleanups.splice(0).forEach((cleanup) => cleanup());
    this.root.remove();
    this.restoreControl.remove();
    await this.racingInput.stop?.();
  }

  _build() {
    const root = this.document.createElement('aside');
    root.id = 'pose-validation-panel';
    root.className = 'pose-validation-panel';
    root.setAttribute('aria-label', '姿态验收面板');
    root.innerHTML = `
      <header>
        <strong>Pose Validation</strong>
        <div class="pose-validation-title-actions">
          <span>10 Hz</span>
          <button type="button" class="pose-validation-collapse" data-pose-action="collapse"
            title="最小化姿态验收面板" aria-label="最小化姿态验收面板">−</button>
        </div>
      </header>
      <label>赛车输入
        <select data-pose-control="racing-source">
          <option value="pose">Pose</option>
          <option value="keyboard">Keyboard</option>
        </select>
      </label>
      <section class="pose-validation-video">
        <input data-pose-control="video-file" type="file" accept="video/*" />
        <div>
          <button type="button" data-pose-action="start-video">开始视频识别</button>
          <button type="button" data-pose-action="pause-video">暂停</button>
          <button type="button" data-pose-action="resume-video">继续</button>
          <button type="button" data-pose-action="replay-video">从头重放</button>
          <button type="button" data-pose-action="camera">切回摄像头</button>
        </div>
        <p data-pose-message role="status">视频仅在本机处理，不会上传。</p>
      </section>
      <dl>${FIELD_NAMES.map((name) => `<div><dt>${name}</dt><dd data-pose-field="${name}">—</dd></div>`).join('')}</dl>
      <footer>A/← 左转 · D/→ 右转 · W 踏步 · Space 技能 · R 归零</footer>`;

    this._listen(root.querySelector('[data-pose-control="racing-source"]'), 'change', (event) => {
      this.racingInput.select(event.target.value);
      this.refresh();
    });
    const fileInput = root.querySelector('[data-pose-control="video-file"]');
    const run = async (operation, success) => {
      const message = root.querySelector('[data-pose-message]');
      try {
        await operation();
        message.textContent = success;
      } catch (error) {
        message.textContent = error?.message || String(error);
      }
      this.refresh();
    };
    this._listen(root.querySelector('[data-pose-action="start-video"]'), 'click', () => {
      const file = fileInput.files?.[0];
      if (!file) return run(() => Promise.reject(new Error('请先选择本地视频文件')), '');
      return run(async () => {
        if (!this.poseTracker.pose) {
          await this.poseTracker.init(this.videoElement, { startCamera: false });
        }
        await this.poseTracker.switchToVideoFile(file);
      }, `正在识别：${file.name}`);
    });
    this._listen(root.querySelector('[data-pose-action="pause-video"]'), 'click', () =>
      run(() => this.poseTracker.pauseVideo(), '本地视频已暂停'));
    this._listen(root.querySelector('[data-pose-action="resume-video"]'), 'click', () =>
      run(() => this.poseTracker.playVideo(), '继续识别本地视频'));
    this._listen(root.querySelector('[data-pose-action="replay-video"]'), 'click', () =>
      run(() => this.poseTracker.replayVideo(), '已从头重放'));
    this._listen(root.querySelector('[data-pose-action="camera"]'), 'click', () =>
      run(async () => {
        if (!this.poseTracker.pose) {
          await this.poseTracker.init(this.videoElement, { startCamera: false });
        }
        await this.poseTracker.switchToCamera();
      }, '已切回实时摄像头'));
    return root;
  }

  _buildRestoreControl() {
    const control = this.document.createElement('button');
    control.type = 'button';
    control.className = 'pose-validation-restore';
    control.hidden = true;
    control.title = '展开姿态验收面板';
    control.setAttribute('aria-label', '展开姿态验收面板');
    control.innerHTML = `
      <span class="pose-validation-tracking-dot tracking-inactive" data-pose-tracking-dot aria-hidden="true"></span>
      <span>姿态</span>
      <span aria-hidden="true">‹</span>`;
    return control;
  }

  _bindCollapseControls() {
    this._listen(this.root.querySelector('[data-pose-action="collapse"]'), 'click', () => {
      this._setCollapsed(true);
    });
    this._listen(this.restoreControl, 'click', () => {
      this._setCollapsed(false);
    });
  }

  _setCollapsed(collapsed, { persist = true } = {}) {
    this.collapsed = Boolean(collapsed);
    this.root.hidden = this.collapsed;
    this.restoreControl.hidden = !this.collapsed;
    if (persist) writeCollapsedState(this.storage, this.collapsed);
    if (!this.collapsed) this.refresh();
  }

  _updateTrackingIndicator(snapshot) {
    const dot = this.restoreControl?.querySelector('[data-pose-tracking-dot]');
    if (!dot) return;
    dot.classList.remove('tracking-active', 'tracking-inactive', 'tracking-warning');
    dot.classList.add(trackingStatusClass(snapshot));
  }

  _listen(target, type, listener) {
    target?.addEventListener(type, listener);
    this.cleanups.push(() => target?.removeEventListener(type, listener));
  }
}
