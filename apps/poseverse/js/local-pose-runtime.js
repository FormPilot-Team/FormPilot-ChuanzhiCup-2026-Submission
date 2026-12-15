// Map Tasks Vision's single-person output to PoseTracker's existing input contract.
export class LocalPoseRuntime {
  setOptions(options) { this.options = options; }
  onResults(handler) { this.handler = handler; }

  async initialize() {
    const { FilesetResolver, PoseLandmarker } = await import('../assets/mediapipe/body/vision_bundle.mjs');
    const wasm = new URL('../assets/mediapipe/body/wasm', import.meta.url);
    const model = new URL('../assets/models/pose_landmarker_lite.task', import.meta.url);
    const vision = await FilesetResolver.forVisionTasks(wasm.href);
    this.detector = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: model.href, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: this.options.minDetectionConfidence,
      minTrackingConfidence: this.options.minTrackingConfidence,
      outputSegmentationMasks: false,
    });
  }

  send({ image }) {
    const result = this.detector.detectForVideo(image, performance.now());
    this.handler({
      poseLandmarks: result.landmarks[0] ?? null,
      poseWorldLandmarks: result.worldLandmarks[0] ?? null,
    });
  }

  close() {
    this.detector?.close();
    this.detector = null;
  }
}
