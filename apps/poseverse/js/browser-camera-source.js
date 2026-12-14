/**
 * Camera frame source backed only by the browser's native MediaDevices API.
 * It deliberately has no dependency on MediaPipe camera_utils.
 */
export class BrowserCameraSource {
  constructor(video, { onFrame, width = 640, height = 480 } = {}) {
    this.video = video;
    this.onFrame = onFrame;
    this.width = width;
    this.height = height;
    this.stream = null;
    this.running = false;
    this.frameHandle = null;
    this.frameHandleType = null;
  }

  async start() {
    if (this.running) return;
    const mediaDevices = globalThis.navigator?.mediaDevices;
    if (!mediaDevices?.getUserMedia) throw new Error('当前环境不支持原生摄像头访问');
    const stream = await mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: this.width },
        height: { ideal: this.height },
        facingMode: 'user',
      },
    });
    this.stream = stream;
    this.video.srcObject = stream;
    this.running = true;
    try {
      await this.video.play?.();
      this._scheduleFrame();
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async stop() {
    this.running = false;
    this._cancelFrame();
    this.stream?.getTracks?.().forEach((track) => {
      try { track.stop(); } catch (_) {}
    });
    if (this.video?.srcObject === this.stream) this.video.srcObject = null;
    this.stream = null;
  }

  _scheduleFrame() {
    if (!this.running || this.frameHandle != null) return;
    const run = async () => {
      this.frameHandle = null;
      this.frameHandleType = null;
      if (!this.running) return;
      try { await this.onFrame?.(); } finally { this._scheduleFrame(); }
    };
    if (typeof this.video?.requestVideoFrameCallback === 'function') {
      this.frameHandleType = 'video';
      this.frameHandle = this.video.requestVideoFrameCallback(run);
    } else if (typeof globalThis.requestAnimationFrame === 'function') {
      this.frameHandleType = 'animation';
      this.frameHandle = globalThis.requestAnimationFrame(run);
    } else {
      this.frameHandleType = 'timeout';
      this.frameHandle = globalThis.setTimeout(run, 33);
    }
  }

  _cancelFrame() {
    if (this.frameHandle == null) return;
    if (this.frameHandleType === 'video'
      && typeof this.video?.cancelVideoFrameCallback === 'function') {
      this.video.cancelVideoFrameCallback(this.frameHandle);
    } else if (this.frameHandleType === 'animation'
      && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this.frameHandle);
    } else {
      globalThis.clearTimeout(this.frameHandle);
    }
    this.frameHandle = null;
    this.frameHandleType = null;
  }
}

