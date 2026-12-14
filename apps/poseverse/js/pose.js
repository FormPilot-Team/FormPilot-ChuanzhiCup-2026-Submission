// MediaPipe Pose 封装：统一输入驱动 + 关键点平滑 + 标准化动作输出
import { RacingControlDetector } from './actions.js';
import { LM, RACING_CONTROL } from './config.js';
import { PoseActionLogger } from './pose-action-log.js';
import { PoseQualitySession } from './pose-quality.js';
import { PoseInputError, classifyPoseInputError } from './pose-input-errors.js';
import { PosePerformanceTelemetry } from './pose-performance.js';
import { RacingControlModeDetector, RACING_CONTROL_MODES } from './racing-control-modes.js';
import { PalmRacerGestureRecognizer } from './palm-racer-gesture.js?v=20260813-basic-palm-lanes-1';
import { HandLandmarkerModel } from './hand-landmarker-model.js?v=20260814-resilient-init-1';
import { PrimaryHandSelector } from './primary-hand-selector.js?v=20260813-palm-racer-continuous-2';
import { BrowserCameraSource } from './browser-camera-source.js?v=20260813-full-frame-hand-1';

const VIS_THRESHOLD = 0.5;
const MODE_TRACKING_CONFIDENCE = 0.45;
const DEFAULT_HAND_INITIALIZATION_RETRY_DELAYS_MS = Object.freeze([120, 360]);
const POSE_RUNTIME_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/pose/pose.js';
let poseRuntimePromise = null;

const ensurePoseRuntime = () => {
  if (typeof globalThis.window?.Pose === 'function') return Promise.resolve(globalThis.window.Pose);
  if (poseRuntimePromise) return poseRuntimePromise;
  poseRuntimePromise = new Promise((resolve, reject) => {
    if (!globalThis.document?.head) {
      reject(new Error('MediaPipe Pose 未能加载'));
      return;
    }
    const existing = globalThis.document.querySelector('script[data-poseverse-pose-runtime]');
    const script = existing || globalThis.document.createElement('script');
    const loaded = () => {
      if (typeof globalThis.window?.Pose === 'function') resolve(globalThis.window.Pose);
      else reject(new Error('MediaPipe Pose 脚本已加载但未提供 Pose'));
    };
    const failed = () => reject(new Error('MediaPipe Pose 未能加载'));
    script.addEventListener('load', loaded, { once: true });
    script.addEventListener('error', failed, { once: true });
    if (!existing) {
      script.src = POSE_RUNTIME_URL;
      script.crossOrigin = 'anonymous';
      script.dataset.poseversePoseRuntime = 'true';
      globalThis.document.head.appendChild(script);
    }
  }).catch((error) => {
    poseRuntimePromise = null;
    throw error;
  });
  return poseRuntimePromise;
};

export class PoseTracker {
  constructor({
    handLandmarkerFactory = () => new HandLandmarkerModel(),
    handInitializationAttempts = 3,
    handInitializationRetryDelays = DEFAULT_HAND_INITIALIZATION_RETRY_DELAYS_MS,
    sleep = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs)),
  } = {}) {
    this.raw = null;          // 最新原始关键点
    this.smooth = null;       // 平滑后的归一化关键点
    this.prevSmooth = null;
    this.worldSmooth = null;  // 平滑后的 3D 世界关键点（米）
    this.ready = false;
    this.detected = false;
    this.speed = 0;           // 近期运动幅度（用于稳定/放松评估）
    this._lastTime = 0;
    this.onUpdate = null;     // 可选回调
    this.racingDetector = new RacingControlDetector();
    this.racingModeDetector = new RacingControlModeDetector();
    this.racingMode = RACING_CONTROL_MODES.upperBody;
    this.racingControls = this.racingDetector.snapshot();
    this.palmGestureRecognizer = new PalmRacerGestureRecognizer({ mirrorX: true });
    this.palmGesture = this.palmGestureRecognizer.snapshot();
    this.handLandmarkerFactory = handLandmarkerFactory;
    this.handInitializationAttempts = Math.max(1, Math.trunc(Number(handInitializationAttempts) || 1));
    this.handInitializationRetryDelays = Array.isArray(handInitializationRetryDelays)
      ? handInitializationRetryDelays.map((value) => Math.max(0, Number(value) || 0))
      : [...DEFAULT_HAND_INITIALIZATION_RETRY_DELAYS_MS];
    this.sleep = typeof sleep === 'function' ? sleep : (() => Promise.resolve());
    this.hands = null;
    this._handsPromise = null;
    this._posePromise = null;
    this.primaryHandSelector = new PrimaryHandSelector();
    this._lastHandTime = 0;
    this.actionLogger = new PoseActionLogger();
    this.qualitySession = new PoseQualitySession();
    this.performanceTelemetry = new PosePerformanceTelemetry();
    this.videoEl = null;
    this.inputSource = 'none';
    this.inputState = 'idle';
    this.camera = null;
    this.videoFileName = '';
    this._objectUrl = null;
    this._sourceGeneration = 0;
    this._videoFrameHandle = null;
    this._videoFrameHandleType = null;
    this._framePromise = null;
    this._cancelMetadataWait = null;
    this._boundVideoEl = null;
    this._videoEventHandlers = null;
    this._trackBindings = [];
    this._transitionTail = Promise.resolve();
    this._pendingTransitions = new Map();
    this._initPromise = null;
    this._resumeIntent = null;
    this._suspended = false;
    this._disposed = false;
    this.lastError = null;
    this._lastFrameProcessedAt = -Infinity;
    this._minimumFrameIntervalMs = 100;
    this._gestureMinimumFrameIntervalMs = 33;
  }

  init(videoEl, { startCamera = true } = {}) {
    if (this._initPromise) return this._initPromise;
    if (this._disposed) return Promise.reject(new Error('姿态识别器已关闭'));
    const task = (async () => {
      if (this.videoEl && this.videoEl !== videoEl) this._unbindVideoEvents();
      this.videoEl = videoEl;
      try {
        await this._ensureActiveRecognizer();
      } catch (error) {
        const context = this.racingMode === RACING_CONTROL_MODES.gesture ? 'hand-model' : 'model';
        throw this._setInputError(classifyPoseInputError(error, context));
      }
      this._bindVideoEvents();
      if (startCamera && (this.inputSource === 'none' || this.inputState === 'error')) {
        await this.switchToCamera();
      }
      return this;
    })();
    this._initPromise = task;
    task.then(() => { if (this._initPromise === task) this._initPromise = null; },
      () => { if (this._initPromise === task) this._initPromise = null; });
    return task;
  }

  _ensureHands() {
    if (this.hands) return Promise.resolve(this.hands);
    if (this._handsPromise) return this._handsPromise;
    this._handsPromise = this._createHandsWithRetry()
      .catch((error) => { throw classifyPoseInputError(error, 'hand-model'); })
      .finally(() => { this._handsPromise = null; });
    return this._handsPromise;
  }

  async _createHandsWithRetry() {
    let lastError = null;
    for (let attempt = 0; attempt < this.handInitializationAttempts; attempt += 1) {
      if (this._disposed) throw new Error('姿态识别器已关闭');
      let hands = null;
      try {
        hands = await this.handLandmarkerFactory();
        if (!hands || typeof hands.detectForVideo !== 'function') {
          throw new Error('MediaPipe Hand Landmarker Full 未能加载');
        }
        await hands.initialize?.();
        if (this._disposed) {
          await Promise.resolve(hands.close?.());
          throw new Error('姿态识别器已关闭');
        }
        this.hands = hands;
        return hands;
      } catch (error) {
        lastError = error;
        try { await Promise.resolve(hands?.close?.()); } catch (_) {}
        if (this._disposed || attempt + 1 >= this.handInitializationAttempts) break;
        const delayMs = this.handInitializationRetryDelays[
          Math.min(attempt, Math.max(0, this.handInitializationRetryDelays.length - 1))
        ] || 0;
        if (delayMs > 0) await this.sleep(delayMs);
      }
    }
    throw lastError || new Error('MediaPipe Hand Landmarker Full 未能加载');
  }

  _ensurePose() {
    if (this.pose) return Promise.resolve(this.pose);
    if (this._posePromise) return this._posePromise;
    this._posePromise = ensurePoseRuntime().then((PoseRuntime) => {
      const pose = new PoseRuntime({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
      });
      pose.setOptions({
        modelComplexity: 0,
        smoothLandmarks: true,
        enableSegmentation: false,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      pose.onResults((results) => this._onResults(results));
      this.pose = pose;
      return pose;
    }).finally(() => { this._posePromise = null; });
    return this._posePromise;
  }

  _ensureActiveRecognizer() {
    return this.racingMode === RACING_CONTROL_MODES.gesture
      ? this._ensureHands() : this._ensurePose();
  }

  switchToCamera() {
    if (this._pendingTransitions.has('camera')) return this._pendingTransitions.get('camera');
    this._preemptInputTransition();
    return this._queueTransition('camera', () => this._switchToCamera());
  }

  async _switchToCamera(preserveTelemetrySession = false) {
    if (!this.videoEl) throw new Error('姿态识别尚未初始化');
    await this._ensureActiveRecognizer();
    await this._stopCurrentInput();
    this.inputSource = 'camera';
    this.inputState = 'loading';
    this.performanceTelemetry.reset('camera', performance.now(), {
      preserveSession: preserveTelemetrySession,
    });
    this.actionLogger.reset({ inputSource: 'camera' });
    this.videoEl.controls = false;
    this.videoEl.classList?.remove('local-video');
    this.videoFileName = '';
    const generation = this._sourceGeneration;
    // Gesture mode always uses the browser-native camera source. Body-mode
    // tests may inject MediaPipe Camera, while production also safely falls
    // back to the native source when camera_utils is not present.
    const CameraSource = this.racingMode !== RACING_CONTROL_MODES.gesture
      && typeof globalThis.window?.Camera === 'function'
      ? globalThis.window.Camera : BrowserCameraSource;
    const camera = new CameraSource(this.videoEl, {
      onFrame: async () => {
        this.performanceTelemetry.recordCameraFrame(performance.now());
        await this._processFrame(generation);
      },
      width: 640,
      height: 480,
    });
    this.camera = camera;
    try {
      await camera.start();
      if (generation !== this._sourceGeneration || this._disposed) {
        await this._stopCamera(camera);
        return;
      }
      this._bindCameraTracks(this.videoEl.srcObject);
      this.inputState = 'playing';
      this.ready = true;
      this.lastError = null;
      this._emitUpdate();
    } catch (error) {
      await this._stopCamera(camera);
      this._stopMediaTracksSync();
      this.camera = null;
      this.inputSource = 'none';
      this.inputState = 'error';
      this.ready = false;
      const typed = this._setInputError(classifyPoseInputError(error, 'camera'));
      this._resetTracking(typed.message);
      throw typed;
    }
  }

  switchToVideoFile(file) {
    const hasVideoType = String(file?.type || '').startsWith('video/');
    const hasVideoExtension = /\.(mp4|m4v|mov|webm|ogv|ogg|avi|mkv)$/i.test(file?.name || '');
    if (!(file instanceof Blob) || (!hasVideoType && !hasVideoExtension)) {
      return Promise.reject(this._setInputError(
        classifyPoseInputError(new Error('请选择有效的本地视频文件'), 'video'),
      ));
    }
    const key = `video:${file?.name || ''}:${file?.size || 0}:${file?.lastModified || 0}`;
    if (this._pendingTransitions.has(key)) return this._pendingTransitions.get(key);
    this._preemptInputTransition();
    return this._queueTransition(key, () => this._switchToVideoFile(file));
  }

  async _switchToVideoFile(file) {
    if (!this.videoEl) throw new Error('姿态识别尚未初始化');
    await this._ensureActiveRecognizer();
    const hasVideoType = String(file?.type || '').startsWith('video/');
    const hasVideoExtension = /\.(mp4|m4v|mov|webm|ogv|ogg|avi|mkv)$/i.test(file?.name || '');
    if (!(file instanceof Blob) || (!hasVideoType && !hasVideoExtension)) {
      throw this._setInputError(classifyPoseInputError(new Error('请选择有效的本地视频文件'), 'video'));
    }
    await this._stopCurrentInput();
    this.inputSource = 'video';
    this.inputState = 'loading';
    this.performanceTelemetry.reset('video');
    this.videoEl.controls = true;
    this.videoEl.classList?.add('local-video');
    this.videoFileName = file.name || '本地视频';
    this.actionLogger.reset({ inputSource: 'video', videoFileName: this.videoFileName });
    this._objectUrl = URL.createObjectURL(file);
    this.videoEl.srcObject = null;
    this.videoEl.src = this._objectUrl;
    this.videoEl.load();
    try {
      await this._waitForVideoMetadata();
    } catch (error) {
      this.inputState = 'error';
      this.inputSource = 'none';
      this.ready = false;
      const typed = this._setInputError(classifyPoseInputError(error, 'video'));
      if (this._objectUrl) {
        URL.revokeObjectURL(this._objectUrl);
        this._objectUrl = null;
      }
      this.videoEl.removeAttribute('src');
      this.videoEl.load();
      this._resetTracking(typed.message);
      throw typed;
    }
    this.ready = true;
    this.inputState = 'paused';
    this.lastError = null;
    this._resetTracking('本地视频已载入，等待播放');
    await this.playVideo();
  }

  async playVideo() {
    if (this.inputSource !== 'video') return;
    if (this.videoEl.ended) {
      this.videoEl.currentTime = 0;
      this.actionLogger.reset({ inputSource: 'video', videoFileName: this.videoFileName });
      this._resetTracking('正在重新播放本地视频');
    }
    await this.videoEl.play();
  }

  pauseVideo() {
    if (this.inputSource === 'video') this.videoEl.pause();
  }

  async replayVideo() {
    if (this.inputSource !== 'video') return;
    this.videoEl.pause();
    this.videoEl.currentTime = 0;
    this.actionLogger.reset({ inputSource: 'video', videoFileName: this.videoFileName });
    this._resetTracking('正在重新播放本地视频');
    await this.videoEl.play();
  }

  async _processFrame(generation) {
    if (generation !== this._sourceGeneration || !this.videoEl) return;
    if (this._framePromise) {
      this.performanceTelemetry.recordDroppedFrame();
      return this._framePromise;
    }
    const startedAt = performance.now();
    const minimumFrameIntervalMs = this.racingMode === RACING_CONTROL_MODES.gesture
      ? this._gestureMinimumFrameIntervalMs : this._minimumFrameIntervalMs;
    if (startedAt - this._lastFrameProcessedAt < minimumFrameIntervalMs) return;
    if (!this.performanceTelemetry.shouldProcessFrame(startedAt)) return;
    this._lastFrameProcessedAt = startedAt;
    this._activeInferenceStartedAt = startedAt;
    const task = Promise.resolve().then(async () => {
      if (this.racingMode === RACING_CONTROL_MODES.gesture) {
        const hands = await this._ensureHands();
        const results = await hands.detectForVideo(this.videoEl, startedAt);
        return this._onHandResults(results, startedAt);
      }
      const pose = await this._ensurePose();
      return pose.send({ image: this.videoEl });
    });
    this._framePromise = task;
    try {
      await task;
    } catch (error) {
      if (generation === this._sourceGeneration) {
        const typed = this._setInputError(classifyPoseInputError(error, 'inference'));
        this.inputState = 'error';
        this.ready = false;
        this._cancelVideoLoop();
        this._resetTracking(typed.message);
      }
    } finally {
      this.performanceTelemetry.recordInference(performance.now() - startedAt, performance.now());
      if (this._activeInferenceStartedAt === startedAt) this._activeInferenceStartedAt = null;
      if (this._framePromise === task) this._framePromise = null;
    }
  }

  _bindVideoEvents() {
    if (this._boundVideoEl === this.videoEl) return;
    this._unbindVideoEvents();
    const handlers = {};
    handlers.play = () => {
      if (this.inputSource !== 'video') return;
      this.inputState = 'playing';
      this._startVideoLoop();
      this._emitUpdate();
    };
    handlers.pause = () => {
      if (this.inputSource !== 'video' || this.videoEl.ended) return;
      this.inputState = 'paused';
      this._cancelVideoLoop();
      this._resetTracking('本地视频已暂停');
    };
    handlers.ended = () => {
      if (this.inputSource !== 'video') return;
      this.inputState = 'ended';
      this._cancelVideoLoop();
      this._resetTracking('本地视频播放结束，动作已归零', true);
    };
    handlers.seeking = () => {
      if (this.inputSource !== 'video') return;
      this._resetTracking('本地视频正在定位');
    };
    handlers.seeked = () => {
      if (this.inputSource === 'video' && !this.videoEl.paused) this._startVideoLoop();
      this._emitUpdate();
    };
    handlers.error = () => {
      if (this.inputSource !== 'video') return;
      const typed = this._setInputError(classifyPoseInputError(new Error('视频元素读取失败'), 'video'));
      this.inputState = 'error';
      this.ready = false;
      this._cancelVideoLoop();
      this._resetTracking(typed.message);
    };
    Object.entries(handlers).forEach(([event, handler]) => this.videoEl.addEventListener(event, handler));
    this._boundVideoEl = this.videoEl;
    this._videoEventHandlers = handlers;
  }

  _unbindVideoEvents() {
    if (!this._boundVideoEl || !this._videoEventHandlers) return;
    Object.entries(this._videoEventHandlers).forEach(([event, handler]) => {
      this._boundVideoEl.removeEventListener(event, handler);
    });
    this._boundVideoEl = null;
    this._videoEventHandlers = null;
  }

  _startVideoLoop() {
    if (this._videoFrameHandle != null || this.inputSource !== 'video'
      || this.videoEl.paused || this.videoEl.ended) return;
    const generation = this._sourceGeneration;
    const next = async () => {
      this._videoFrameHandle = null;
      this._videoFrameHandleType = null;
      if (generation !== this._sourceGeneration || this.inputSource !== 'video'
        || this.videoEl.paused || this.videoEl.ended) return;
      await this._processFrame(generation);
      if (this.inputState === 'error') return;
      this._startVideoLoop();
    };
    if (typeof this.videoEl.requestVideoFrameCallback === 'function') {
      this._videoFrameHandleType = 'video';
      this._videoFrameHandle = this.videoEl.requestVideoFrameCallback(next);
    } else {
      this._videoFrameHandleType = 'animation';
      this._videoFrameHandle = requestAnimationFrame(next);
    }
  }

  _cancelVideoLoop() {
    if (this._videoFrameHandle == null) return;
    if (this._videoFrameHandleType === 'video'
      && typeof this.videoEl.cancelVideoFrameCallback === 'function') {
      this.videoEl.cancelVideoFrameCallback(this._videoFrameHandle);
    } else {
      cancelAnimationFrame(this._videoFrameHandle);
    }
    this._videoFrameHandle = null;
    this._videoFrameHandleType = null;
  }

  async _stopCurrentInput(warning = '正在切换姿态输入源', { preserveVideo = false } = {}) {
    this._sourceGeneration += 1;
    this._lastFrameProcessedAt = -Infinity;
    this._cancelMetadataWait?.();
    this._cancelVideoLoop();
    this._unbindCameraTracks();
    const camera = this.camera;
    this.camera = null;
    const wasVideo = this.inputSource === 'video';
    this.inputSource = 'none';
    this.inputState = 'stopping';
    this.ready = false;
    if (wasVideo) this.videoEl.pause();
    this._stopMediaTracksSync();
    await this._stopCamera(camera);
    if (this._framePromise) {
      try { await this._framePromise; } catch (_) {}
    }
    if (this._objectUrl && !preserveVideo) {
      URL.revokeObjectURL(this._objectUrl);
      this._objectUrl = null;
    }
    if (wasVideo && !preserveVideo) {
      this.videoEl.removeAttribute('src');
      this.videoEl.load();
    }
    this._resetTracking(warning);
  }

  _queueTransition(key, operation) {
    if (this._pendingTransitions.has(key)) return this._pendingTransitions.get(key);
    const task = this._transitionTail.catch(() => {}).then(() => {
      if (this._disposed) throw new Error('姿态识别器已关闭');
      return operation();
    });
    this._transitionTail = task.catch(() => {});
    this._pendingTransitions.set(key, task);
    task.then(() => this._pendingTransitions.delete(key), () => this._pendingTransitions.delete(key));
    return task;
  }

  _setInputError(error) {
    const typed = error instanceof PoseInputError ? error : classifyPoseInputError(error);
    this.lastError = typed;
    return typed;
  }

  _preemptInputTransition() {
    this._sourceGeneration += 1;
    this._cancelVideoLoop();
    this._cancelMetadataWait?.();
    this._unbindCameraTracks();
    this._stopMediaTracksSync();
  }

  _stopMediaTracksSync() {
    const stream = this.videoEl?.srcObject;
    if (stream?.getTracks) {
      stream.getTracks().forEach((track) => {
        try { track.stop(); } catch (_) {}
      });
    }
    if (this.videoEl) this.videoEl.srcObject = null;
  }

  async _stopCamera(camera) {
    if (!camera?.stop) return;
    try { await Promise.resolve(camera.stop()); } catch (_) {}
  }

  _bindCameraTracks(stream) {
    this._unbindCameraTracks();
    if (!stream?.getTracks) return;
    stream.getTracks().forEach((track) => {
      const ended = () => {
        if (this.inputSource !== 'camera' || this.inputState === 'stopping') return;
        void this._queueTransition('camera-disconnected', async () => {
          if (this.inputSource !== 'camera') return;
          await this._stopCurrentInput('摄像头连接中断');
          this.inputState = 'error';
          const typed = this._setInputError(classifyPoseInputError(new Error('摄像头连接中断'), 'disconnect'));
          this._resetTracking(typed.message);
        }).catch(() => {});
      };
      track.addEventListener?.('ended', ended);
      this._trackBindings.push({ track, ended });
    });
  }

  _unbindCameraTracks() {
    this._trackBindings.forEach(({ track, ended }) => track.removeEventListener?.('ended', ended));
    this._trackBindings = [];
  }

  shutdownInput() {
    this._resumeIntent = null;
    this._suspended = false;
    this._preemptInputTransition();
    return this._queueTransition('shutdown', async () => {
      await this._stopCurrentInput('动作识别已停止');
      this.resetRacingActionState();
      this.inputState = 'idle';
      this.lastError = null;
      this._emitUpdate();
    });
  }

  suspend() {
    if (this._pendingTransitions.has('suspend')) return this._pendingTransitions.get('suspend');
    this.performanceTelemetry.pause();
    if (this.inputSource === 'camera' || this._cancelMetadataWait) this._preemptInputTransition();
    return this._queueTransition('suspend', async () => {
      if (this._suspended || this.inputSource === 'none') return;
      const source = this.inputSource;
      this._resumeIntent = source === 'video'
        ? { source, wasPlaying: !this.videoEl.paused && !this.videoEl.ended }
        : { source };
      this._suspended = true;
      if (source === 'video') {
        this._sourceGeneration += 1;
        this._cancelVideoLoop();
        this.videoEl.pause();
        this.inputState = 'suspended';
        this.ready = false;
        this._resetTracking('页面已进入后台，动作识别已暂停');
      } else {
        await this._stopCurrentInput('页面已进入后台，摄像头已关闭');
        this.inputState = 'suspended';
      }
      this._emitUpdate();
    });
  }

  resume() {
    return this._queueTransition('resume', async () => {
      if (!this._suspended) return;
      const intent = this._resumeIntent;
      this._suspended = false;
      this._resumeIntent = null;
      if (intent?.source === 'camera') {
        await this._switchToCamera(true);
        this.performanceTelemetry.resume();
      }
      else if (intent?.source === 'video') {
        this.inputSource = 'video';
        this.ready = true;
        this.inputState = intent.wasPlaying ? 'playing' : 'paused';
        if (intent.wasPlaying) await this.playVideo();
        this.performanceTelemetry.resume();
        this._emitUpdate();
      }
    });
  }

  restartRecognition() {
    return this._queueTransition('restart', async () => {
      const source = this.inputSource;
      if (source === 'video' && this._objectUrl) {
        this._sourceGeneration += 1;
        this._cancelVideoLoop();
        this.resetRacingActionState();
        if (this.videoEl.ended) this.videoEl.currentTime = 0;
        await this.playVideo();
      } else {
        await this._switchToCamera();
        this.resetRacingActionState();
      }
    });
  }

  resetRacingActionState() {
    const now = performance.now();
    this.raw = null;
    this.smooth = null;
    this.prevSmooth = null;
    this.worldSmooth = null;
    this.detected = false;
    this.speed = 0;
    this._lastTime = 0;
    const base = this.racingDetector.resetActionState(now);
    this.racingModeDetector.reset();
    this.palmGesture = this.palmGestureRecognizer.reset();
    this.primaryHandSelector.reset();
    this._lastHandTime = 0;
    this.racingControls = this._composeRacingControls(base, this.racingModeDetector.snapshot(), now);
    this.qualitySession.reset();
    this.performanceTelemetry.reset(this.inputSource);
    this.actionLogger.reset({
      inputSource: this.inputSource,
      videoFileName: this.videoFileName || null,
    });
    this.lastError = null;
    this._emitUpdate();
    return { ...this.racingControls };
  }

  async dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._sourceGeneration += 1;
    this._cancelVideoLoop();
    this._cancelMetadataWait?.();
    this._unbindCameraTracks();
    this._stopMediaTracksSync();
    const camera = this.camera;
    this.camera = null;
    this.inputSource = 'none';
    this.ready = false;
    await this._stopCamera(camera);
    if (this._framePromise) {
      try { await this._framePromise; } catch (_) {}
    }
    this._unbindVideoEvents();
    if (this._objectUrl) {
      URL.revokeObjectURL(this._objectUrl);
      this._objectUrl = null;
    }
    if (this.videoEl) {
      try { this.videoEl.pause(); } catch (_) {}
      this.videoEl.removeAttribute?.('src');
      this.videoEl.load?.();
    }
    try { await Promise.resolve(this.pose?.close?.()); } catch (_) {}
    try { await Promise.resolve(this.hands?.close?.()); } catch (_) {}
    this.hands = null;
    this.primaryHandSelector.reset();
    this.inputState = 'disposed';
    this.performanceTelemetry.pause();
    this._resetTracking('动作识别已关闭');
  }

  _waitForVideoMetadata() {
    if (this.videoEl.readyState >= 1) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        this.videoEl.removeEventListener('loadedmetadata', loaded);
        this.videoEl.removeEventListener('error', failed);
        if (this._cancelMetadataWait === cancel) this._cancelMetadataWait = null;
      };
      const loaded = () => { cleanup(); resolve(); };
      const failed = () => { cleanup(); reject(new Error('无法读取所选视频文件')); };
      const cancel = () => { cleanup(); reject(new Error('视频载入已取消')); };
      this._cancelMetadataWait = cancel;
      this.videoEl.addEventListener('loadedmetadata', loaded, { once: true });
      this.videoEl.addEventListener('error', failed, { once: true });
    });
  }

  _resetTracking(warning, failCalibration = false) {
    const now = performance.now();
    this.raw = null;
    this.smooth = null;
    this.prevSmooth = null;
    this.worldSmooth = null;
    this.detected = false;
    this.speed = 0;
    this._lastTime = 0;
    const base = this.racingDetector.stopTracking(warning, now, failCalibration);
    this.racingModeDetector.reset();
    this.palmGesture = this.palmGestureRecognizer.reset();
    this.primaryHandSelector.reset();
    this._lastHandTime = 0;
    this.racingControls = this._composeRacingControls(base, this.racingModeDetector.snapshot(), now);
    this.qualitySession.update(this.racingControls, now);
    this._recordActionLog(now);
    this._emitUpdate();
  }

  _emitUpdate() {
    if (this.onUpdate) this.onUpdate();
  }

  _onHandResults(results, inferenceTimestampMs = null) {
    const now = Number.isFinite(inferenceTimestampMs)
      ? inferenceTimestampMs : Number.isFinite(results?.timestampMs)
        ? results.timestampMs : performance.now();
    const normalisedHands = Array.isArray(results?.hands) ? results.hands : [];
    const legacyHands = normalisedHands.length ? normalisedHands : (
      Array.isArray(results?.landmarks)
        ? results.landmarks.map((landmarks, index) => {
          const resultCategory = results?.handedness?.[index]?.[0]
            || results?.handednesses?.[index]?.[0] || null;
          return {
            landmarks,
            worldLandmarks: results?.worldLandmarks?.[index] || null,
            handedness: resultCategory?.categoryName || resultCategory?.displayName || null,
            handednessConfidence: resultCategory?.score || 0,
            modelConfidence: 0,
          };
        }) : []
    );
    const hand = this.primaryHandSelector.select(legacyHands, now);
    const landmarks = hand?.landmarks || results?.landmarks?.[0]
      || results?.multiHandLandmarks?.[0] || null;
    const category = results?.handedness?.[0]?.[0]
      || results?.handednesses?.[0]?.[0] || null;
    this.palmGesture = this.palmGestureRecognizer.update(landmarks, {
      timestampMs: now,
      worldLandmarks: hand?.worldLandmarks || results?.worldLandmarks?.[0] || null,
      handedness: hand?.handedness || category?.categoryName || category?.displayName || null,
      handednessConfidence: hand?.handednessConfidence || category?.score || 0,
      modelConfidence: hand?.modelConfidence || 0,
      modelName: results?.modelName || this.hands?.modelName,
    });
    this._lastHandTime = now;
    const base = this.racingDetector.snapshot(now);
    const mode = this.racingModeDetector.snapshot();
    this.racingControls = this._composeRacingControls(base, mode, now);
    this.performanceTelemetry.recordControlUpdate({
      tracking: this.racingControls.tracking,
      inputStartedAt: this._activeInferenceStartedAt,
    }, now);
    this.qualitySession.update(this.racingControls, now);
    this._emitUpdate();
  }

  _onResults(results) {
    const now = performance.now();
    const lms = results.poseLandmarks;
    if (!lms) {
      this.detected = false;
      const base = this.racingDetector.update(null, now);
      const mode = this.racingModeDetector.update(null, now);
      this.racingControls = this._composeRacingControls(base, mode, now);
      this.performanceTelemetry.recordControlUpdate({
        tracking: this.racingControls.tracking,
        inputStartedAt: this._activeInferenceStartedAt,
      }, now);
      this.qualitySession.update(this.racingControls, now);
      this._recordActionLog(now);
      this._emitUpdate();
      return;
    }
    this.detected = true;
    this.raw = lms;

    // EMA 平滑
    if (!this.smooth) {
      this.smooth = lms.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility }));
    } else {
      const dt = this._lastTime ? Math.max(1, Math.min(100, performance.now() - this._lastTime)) : 33;
      const baseAlpha = 1 - Math.exp(-dt / 42);
      for (let i = 0; i < lms.length; i++) {
        const s = this.smooth[i];
        const movement = Math.hypot(lms[i].x - s.x, lms[i].y - s.y);
        const a = Math.min(0.88, baseAlpha + Math.min(0.28, movement * 5));
        s.x = s.x * (1 - a) + lms[i].x * a;
        s.y = s.y * (1 - a) + lms[i].y * a;
        s.z = s.z * (1 - a) + lms[i].z * a;
        s.visibility = lms[i].visibility;
      }
    }

    // 计算运动幅度（手腕 + 鼻子位移）
    if (this.prevSmooth) {
      const keyIdx = [LM.LEFT_WRIST, LM.RIGHT_WRIST, LM.NOSE];
      let d = 0;
      for (const i of keyIdx) {
        const dx = this.smooth[i].x - this.prevSmooth[i].x;
        const dy = this.smooth[i].y - this.prevSmooth[i].y;
        d += Math.hypot(dx, dy);
      }
      d /= keyIdx.length;
      this.speed = this.speed * 0.8 + d * 0.2;
    }
    this.prevSmooth = this.smooth.map((p) => ({ x: p.x, y: p.y }));
    this._lastTime = now;
    // 赛车动作的计算、阈值、状态机和平滑都在识别层完成。
    const baseControl = this.racingDetector.update(this.smooth, now);
    const modeControl = this.racingModeDetector.update(this.smooth, now);
    this.racingControls = this._composeRacingControls(baseControl, modeControl, now);
    this.performanceTelemetry.recordControlUpdate({
      tracking: this.racingControls.tracking,
      inputStartedAt: this._activeInferenceStartedAt,
    }, now);
    this.qualitySession.update(this.racingControls, now);
    this._recordActionLog(now);

    // 3D 世界关键点（米，原点在髋部中心）EMA 平滑
    const wl = results.poseWorldLandmarks;
    if (wl) {
      if (!this.worldSmooth) {
        this.worldSmooth = wl.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility }));
      } else {
        const aw = 0.45;
        for (let i = 0; i < wl.length; i++) {
          const s = this.worldSmooth[i];
          s.x = s.x * (1 - aw) + wl[i].x * aw;
          s.y = s.y * (1 - aw) + wl[i].y * aw;
          s.z = s.z * (1 - aw) + wl[i].z * aw;
          s.visibility = wl[i].visibility;
        }
      }
    }

    this._emitUpdate();
  }

  _expireStale(now = performance.now()) {
    if (this.inputState !== 'playing') return;
    if (this._lastTime && now - this._lastTime < RACING_CONTROL.staleAfterMs) return;
    this.detected = false;
    const base = this.racingDetector.update(null, now);
    const mode = this.racingModeDetector.update(null, now);
    this.racingControls = this._composeRacingControls(base, mode, now);
    this.qualitySession.update(this.racingControls, now);
  }

  _composeRacingControls(base, mode, now = performance.now()) {
    const inputActive = this.ready
      && this.inputState === 'playing'
      && (this.inputSource === 'camera' || this.inputSource === 'video');
    const poseFresh = inputActive
      && this.detected
      && Array.isArray(this.smooth)
      && this._lastTime > 0
      && now - this._lastTime < RACING_CONTROL.staleAfterMs;
    if (this.racingMode === RACING_CONTROL_MODES.gesture && this.hands) {
      const palm = this.palmGesture || this.palmGestureRecognizer.snapshot();
      const steeringCenterX = Number.isFinite(palm.steeringCenterX)
        ? palm.steeringCenterX : 0.5;
      const handFresh = inputActive
        && palm.tracking === true
        && this._lastHandTime > 0
        && now - this._lastHandTime < RACING_CONTROL.staleAfterMs;
      const steer = handFresh && Number.isFinite(palm.steer)
        ? Math.max(-1, Math.min(1, palm.steer)) : 0;
      return {
        ...base,
        poseFresh,
        handFresh,
        handsAvailable: true,
        modeTracking: handFresh,
        steeringAvailable: handFresh,
        steppingAvailable: false,
        boostAvailable: false,
        upperBodyReady: false,
        lowerBodyReady: false,
        fullBodyReady: false,
        tracking: handFresh,
        confidence: handFresh ? Math.max(0, Math.min(1, Number(palm.confidence) || 0)) : 0,
        mode: RACING_CONTROL_MODES.gesture,
        rawHorizontal: handFresh
          ? (Number(palm.rawPalmX) || 0.5) - steeringCenterX : 0,
        normalizedHorizontal: steer,
        rawHandHorizontal: handFresh
          ? (Number(palm.rawPalmX) || 0.5) - steeringCenterX : 0,
        palmX: handFresh && Number.isFinite(palm.palmX)
          ? Math.max(0, Math.min(1, palm.palmX)) : null,
        smoothedHandHorizontal: handFresh
          ? (Number(palm.smoothedPalmX) || 0.5) - steeringCenterX : 0,
        predictedHandHorizontal: handFresh && Number.isFinite(palm.predictedDisplacement)
          ? palm.predictedDisplacement : 0,
        palmVelocityX: handFresh && Number.isFinite(palm.palmVelocityX)
          ? palm.palmVelocityX : 0,
        palmAccelerationX: handFresh && Number.isFinite(palm.palmAccelerationX)
          ? palm.palmAccelerationX : 0,
        predictionConfidence: handFresh
          ? Math.max(0, Math.min(1, Number(palm.predictionConfidence) || 0)) : 0,
        predictionHorizonMs: handFresh && Number.isFinite(palm.predictionHorizonMs)
          ? Math.max(0, palm.predictionHorizonMs) : 0,
        enterThreshold: handFresh && Number.isFinite(palm.steeringEnterThreshold)
          ? palm.steeringEnterThreshold : 0,
        exitThreshold: handFresh && Number.isFinite(palm.steeringExitThreshold)
          ? palm.steeringExitThreshold : 0,
        neutralZone: handFresh && Number.isFinite(palm.steeringExitThreshold)
          ? palm.steeringExitThreshold : 0,
        holdProgress: 0,
        inputStrength: handFresh ? Math.abs(steer) : 0,
        steer,
        laneIntent: handFresh && Number.isInteger(palm.laneIntent)
          ? Math.max(-1, Math.min(1, palm.laneIntent)) : 0,
        throttle: handFresh ? Math.max(0, Math.min(1, Number(palm.throttle) || 0)) : 0,
        brake: handFresh ? Math.max(0, Math.min(1, Number(palm.brake) || 0)) : 0,
        gesture: handFresh ? palm.gesture : 'none',
        steeringDirection: handFresh && ['left', 'right'].includes(palm.steeringDirection)
          ? palm.steeringDirection : 'neutral',
        steeringCalibrated: handFresh && palm.steeringCalibrated === true,
        steeringPhase: handFresh && typeof palm.steeringPhase === 'string'
          ? palm.steeringPhase : 'calibrating',
        returnProgress: handFresh
          ? Math.max(0, Math.min(1, Number(palm.returnProgress) || 0)) : 0,
        handModel: typeof palm.modelName === 'string'
          ? palm.modelName : 'MediaPipe Hand Landmarker Full',
        handedness: handFresh && typeof palm.handedness === 'string' ? palm.handedness : null,
        handednessConfidence: handFresh
          ? Math.max(0, Math.min(1, Number(palm.handednessConfidence) || 0)) : 0,
        openPalm: handFresh && palm.openPalm === true,
        fist: handFresh && palm.fist === true,
        palmQuality: handFresh ? Math.max(0, Math.min(1, Number(palm.palmQuality) || 0)) : 0,
        palmFacing: handFresh ? Math.max(0, Math.min(1, Number(palm.palmFacing) || 0)) : 0,
        palmSpread: handFresh ? Math.max(0, Math.min(1, Number(palm.palmSpread) || 0)) : 0,
        palmFullyVisible: handFresh && palm.palmFullyVisible === true,
        stepRate: 0,
        handsRaised: false,
        boostReady: false,
        boostEventId: Number.isFinite(base?.boostEventId)
          ? Math.max(0, Math.trunc(base.boostEventId)) : 0,
        modeWarningCode: handFresh ? (palm.warningCode || null)
          : (inputActive ? (palm.warningCode || 'hand-not-visible') : 'input-inactive'),
        warning: handFresh ? (palm.warning || null)
          : (inputActive ? (palm.warning || '请将一只手掌完整放入画面') : (base?.warning || '摄像头未就绪')),
      };
    }
    const modeTracking = poseFresh
      && mode?.available === true
      && Number.isFinite(mode.confidence)
      && mode.confidence >= MODE_TRACKING_CONFIDENCE;
    const steeringAvailable = modeTracking;
    const steppingAvailable = poseFresh
      && base?.lowerBodyReady === true
      && Number.isFinite(base.steppingConfidence)
      && base.steppingConfidence >= RACING_CONTROL.minConfidence;
    const boostAvailable = poseFresh
      && base?.upperBodyReady === true
      && Number.isFinite(base.boostConfidence)
      && base.boostConfidence >= RACING_CONTROL.minConfidence;
    const tracking = steeringAvailable || steppingAvailable || boostAvailable;
    const lane = Number.isInteger(mode?.lane) ? Math.max(0, Math.min(2, mode.lane)) : 1;
    const confidence = tracking ? Math.max(
      steeringAvailable ? mode.confidence : 0,
      steppingAvailable ? base.steppingConfidence : 0,
      boostAvailable ? base.boostConfidence : 0,
    ) : 0;

    return {
      ...base,
      poseFresh,
      modeTracking,
      steeringAvailable,
      steppingAvailable,
      boostAvailable,
      tracking,
      confidence,
      mode: mode?.mode || this.racingMode,
      rawHorizontal: steeringAvailable && Number.isFinite(mode?.rawHorizontal)
        ? mode.rawHorizontal : 0,
      normalizedHorizontal: steeringAvailable && Number.isFinite(mode?.normalizedHorizontal)
        ? mode.normalizedHorizontal : 0,
      modeWarningCode: !poseFresh ? 'stale-pose'
        : (!modeTracking ? (mode?.warningCode || 'low-confidence') : (mode?.warningCode || null)),
      rawHandHorizontal: Number.isFinite(mode?.rawHandHorizontal) ? mode.rawHandHorizontal : 0,
      smoothedHandHorizontal: Number.isFinite(mode?.smoothedHandHorizontal) ? mode.smoothedHandHorizontal : 0,
      enterThreshold: Number.isFinite(mode?.enterThreshold) ? mode.enterThreshold : 0,
      exitThreshold: Number.isFinite(mode?.exitThreshold) ? mode.exitThreshold : 0,
      neutralZone: Number.isFinite(mode?.neutralZone) ? mode.neutralZone : 0,
      holdProgress: Number.isFinite(mode?.holdProgress) ? mode.holdProgress : 0,
      inputStrength: steeringAvailable && Number.isFinite(mode?.inputStrength)
        ? Math.max(0, Math.min(1, mode.inputStrength)) : 0,
      steer: steeringAvailable && Number.isFinite(mode?.steer)
        ? Math.max(-1, Math.min(1, mode.steer)) : 0,
      laneIntent: steeringAvailable ? lane - 1 : 0,
      stepRate: steppingAvailable && Number.isFinite(base?.stepRate)
        ? Math.max(0, base.stepRate) : 0,
      handsRaised: boostAvailable && base?.handsRaised === true,
      boostReady: boostAvailable && base?.boostReady === true,
      // 事件序号只同步、不回退；不可用时不会制造新事件。
      boostEventId: Number.isFinite(base?.boostEventId)
        ? Math.max(0, Math.trunc(base.boostEventId)) : 0,
      warning: modeTracking ? (base?.warning || null) : (mode?.warning || base?.warning || null),
    };
  }

  setRacingControlMode(mode) {
    const changed = mode !== this.racingMode;
    this.racingMode = mode;
    this.racingModeDetector.setMode(mode);
    if (changed) {
      this.palmGesture = this.palmGestureRecognizer.reset();
      this.primaryHandSelector.reset();
      this._lastHandTime = 0;
    }
    if (this.videoEl) {
      this._ensureActiveRecognizer()
        .catch((error) => this._setInputError(classifyPoseInputError(
          error,
          mode === RACING_CONTROL_MODES.gesture ? 'hand-model' : 'model',
        )));
    }
    this.racingControls = changed
      ? { ...this.racingControls, mode }
      : this._composeRacingControls(
        this.racingDetector.snapshot(),
        this.racingModeDetector.snapshot(),
        performance.now(),
      );
    return this.getRacingControls();
  }

  async ensureRacingControlModeReady() {
    await this._ensureActiveRecognizer();
    return this.getRacingControls();
  }

  // 赛车模块的唯一控制接口，不暴露 MediaPipe 关键点。
  getRacingControls() {
    const now = performance.now();
    this._expireStale(now);
    const base = this.racingDetector.snapshot(now);
    const mode = this.racingModeDetector.snapshot();
    this.racingControls = this._composeRacingControls(base, mode, now);
    return { ...this.racingControls, quality: this.qualitySession.snapshot() };
  }

  getDebugState() {
    return {
      ...this.getRacingControls(),
      inputSource: this.inputSource,
      inputState: this.inputState,
      videoTime: this.inputSource === 'video' ? Number(this.videoEl?.currentTime || 0) : null,
      videoDuration: this.inputSource === 'video' && Number.isFinite(this.videoEl?.duration)
        ? this.videoEl.duration : null,
      videoFileName: this.videoFileName,
      inputError: this.lastError?.toJSON?.() || null,
      poseLogEnabled: this.actionLogger.enabled,
      poseLogEntries: this.actionLogger.entries.length,
      performance: this.performanceTelemetry.detailEnabled
        ? this.performanceTelemetry.snapshot() : null,
    };
  }

  startRacingQualitySession(options = {}) {
    return this.qualitySession.start(performance.now(), options);
  }

  finishRacingQualitySession() {
    return this.qualitySession.finish(performance.now());
  }

  resetRacingQualitySession() {
    this.qualitySession.reset();
    return this.qualitySession.snapshot();
  }

  configurePerformanceTelemetry(enabled, detailEnabled = false) {
    return this.performanceTelemetry.configure(enabled, detailEnabled);
  }

  setPerformanceDetailEnabled(enabled) {
    this.performanceTelemetry.setDetailEnabled(enabled);
  }

  recordRenderFrame(now = performance.now()) {
    this.performanceTelemetry.recordRenderFrame(now);
  }

  startPosePerformanceSession() {
    return this.performanceTelemetry.startSession(performance.now());
  }

  finishPosePerformanceSession() {
    return this.performanceTelemetry.finishSession(performance.now());
  }

  configurePoseTestLogging(enabled) {
    this.actionLogger.configure({ enabled });
    this.actionLogger.reset({
      inputSource: this.inputSource,
      videoFileName: this.videoFileName || null,
    });
    return this.actionLogger.enabled;
  }

  clearPoseActionLog() {
    this.actionLogger.reset({
      inputSource: this.inputSource,
      videoFileName: this.videoFileName || null,
    });
  }

  getPoseActionLog() {
    return this.actionLogger.snapshot();
  }

  exportPoseActionLog(format = 'json') {
    if (format === 'csv') return this.actionLogger.toCSV();
    if (format === 'json') return this.actionLogger.toJSON();
    throw new Error(`不支持的动作日志格式：${format}`);
  }

  downloadPoseActionLog(format = 'json') {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      throw new Error('动作日志下载仅支持浏览器或 Electron 界面');
    }
    const content = this.exportPoseActionLog(format);
    const extension = format === 'csv' ? 'csv' : 'json';
    const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
    const base = (this.videoFileName || 'pose-session').replace(/\.[^.]+$/, '')
      .replace(/[^a-z0-9_-]+/gi, '-');
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${base || 'pose-session'}.pose-log.${extension}`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  _recordActionLog(now) {
    this.actionLogger.record(this.racingControls, {
      nowMs: now,
      inputSource: this.inputSource,
      videoTime: this.inputSource === 'video' ? Number(this.videoEl?.currentTime) : null,
    });
  }

  startRacingCalibration() {
    this.racingControls = this.racingDetector.startCalibration(performance.now());
    return { ...this.racingControls };
  }

  retryRacingCalibrationStage() {
    this.racingControls = this.racingDetector.retryCalibrationStage(performance.now());
    this._emitUpdate();
    return { ...this.racingControls };
  }

  skipRacingCalibrationStage() {
    this.racingControls = this.racingDetector.skipCalibrationStage(performance.now());
    this._emitUpdate();
    return { ...this.racingControls };
  }

  restoreDefaultRacingCalibration() {
    this.racingControls = this.racingDetector.restoreDefaultCalibration(performance.now());
    this._emitUpdate();
    return { ...this.racingControls };
  }

  resetRacingCalibrationForNewUser() {
    this.racingControls = this.racingDetector.resetCalibrationForNewUser(performance.now());
    this._emitUpdate();
    return { ...this.racingControls };
  }

  // 返回平滑后的 3D 世界关键点数组（原始 MediaPipe 坐标系：x 右、y 下、z 朝向摄像头为负）
  getWorld() {
    if (!this.worldSmooth || !this.detected) return null;
    return this.worldSmooth;
  }

  // 为时序模型提供关键点及其真实推理时间戳，避免渲染循环重复采样同一帧。
  getWorldSample() {
    if (!this.worldSmooth || !this.detected || !this._lastTime) return null;
    return { landmarks: this.worldSmooth, timestamp: this._lastTime };
  }

  // 返回平滑后的归一化图像关键点（含 z），供 Kalidokit 使用
  getImage() {
    if (!this.smooth || !this.detected) return null;
    return this.smooth;
  }

  // 生成画布坐标系下的一帧姿态（供现有奇幻、忍者模式使用）
  getFrame(W, H) {
    this._expireStale();
    if (!this.smooth || !this.detected) return { detected: false, timestamp: this._lastTime };
    const lms = this.smooth;
    const pt = (idx) => {
      const p = lms[idx];
      if (!p || p.visibility < VIS_THRESHOLD) return null;
      return { x: (1 - p.x) * W, y: p.y * H, vis: p.visibility };
    };

    const nose = pt(LM.NOSE);
    const ls = pt(LM.LEFT_SHOULDER);
    const rs = pt(LM.RIGHT_SHOULDER);
    const lw = pt(LM.LEFT_WRIST);
    const rw = pt(LM.RIGHT_WRIST);
    const lh = pt(LM.LEFT_HIP);
    const rh = pt(LM.RIGHT_HIP);
    const le = pt(LM.LEFT_ELBOW);
    const re = pt(LM.RIGHT_ELBOW);
    const lk = pt(LM.LEFT_KNEE);
    const rk = pt(LM.RIGHT_KNEE);

    const mid = (a, b) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null);
    const shoulderMid = mid(ls, rs);
    const hipMid = mid(lh, rh);
    const shoulderWidth = ls && rs ? Math.hypot(ls.x - rs.x, ls.y - rs.y) : H * 0.18;

    return {
      detected: true,
      timestamp: this._lastTime,
      frameHeight: H,
      pt: (idx) => pt(idx),
      raw: lms,
      nose, ls, rs, lw, rw, lh, rh, le, re, lk, rk,
      shoulderMid, hipMid, shoulderWidth,
      speed: this.speed,
    };
  }
}
