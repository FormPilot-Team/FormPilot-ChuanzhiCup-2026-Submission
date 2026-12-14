const MODEL_NAME = 'MediaPipe Hand Landmarker Full';
const MODEL_ASSET_URL = new URL('../assets/models/hand_landmarker_full.task', import.meta.url).href;
const WASM_ROOT_URL = new URL('../assets/mediapipe/tasks-vision/wasm', import.meta.url).href;
const BUNDLE_URL = new URL('./vendor/mediapipe/tasks-vision/vision_bundle.mjs', import.meta.url).href;

const firstCategory = (results, handIndex) => (
  results?.handedness?.[handIndex]?.[0]
  || results?.handednesses?.[handIndex]?.[0]
  || null
);

const normalise = (results, timestampMs) => {
  const landmarks = Array.isArray(results?.landmarks) ? results.landmarks : [];
  const worldLandmarks = Array.isArray(results?.worldLandmarks) ? results.worldLandmarks : [];
  const hands = landmarks.map((points, index) => {
    const category = firstCategory(results, index);
    return {
      landmarks: points,
      worldLandmarks: worldLandmarks[index] || null,
      handedness: category?.categoryName || category?.displayName || null,
      handednessConfidence: Number(category?.score) || 0,
      // Hand Landmarker exposes handedness confidence, not its internal hand
      // presence score. Keep these concepts separate instead of inventing one.
      modelConfidence: 0,
    };
  });
  return {
    hands,
    landmarks,
    worldLandmarks,
    timestampMs,
    modelName: MODEL_NAME,
  };
};

export class HandLandmarkerModel {
  constructor({ moduleLoader = (url) => import(url) } = {}) {
    this.moduleLoader = moduleLoader;
    this.landmarker = null;
    this.initializationPromise = null;
    this.options = null;
  }

  initialize() {
    if (this.landmarker) return Promise.resolve(this);
    if (this.initializationPromise) return this.initializationPromise;
    this.initializationPromise = this._create().finally(() => {
      this.initializationPromise = null;
    });
    return this.initializationPromise;
  }

  async _create() {
    const { FilesetResolver, HandLandmarker } = await this.moduleLoader(BUNDLE_URL);
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT_URL);
    this.options = {
      baseOptions: { modelAssetPath: MODEL_ASSET_URL, delegate: 'CPU' },
      runningMode: 'VIDEO',
      // Detect a possible second hand, then keep the closest/stable hand in
      // control so result-order changes cannot become left/right jumps.
      numHands: 2,
      // Keep the detector active near the camera frame edges. Geometric
      // quality checks below still reject an actually missing palm, but a
      // fingertip leaving the frame should not drop the whole hand.
      minHandDetectionConfidence: 0.46,
      minHandPresenceConfidence: 0.46,
      minTrackingConfidence: 0.64,
    };
    this.landmarker = await HandLandmarker.createFromOptions(vision, this.options);
    return this;
  }

  async detectForVideo(videoFrame, timestampMs) {
    await this.initialize();
    const results = this.landmarker.detectForVideo(videoFrame, timestampMs);
    return normalise(results, timestampMs);
  }

  close() {
    this.landmarker?.close?.();
    this.landmarker = null;
  }

  get modelName() {
    return MODEL_NAME;
  }
}

export const handLandmarkerAssets = Object.freeze({
  modelName: MODEL_NAME,
  modelAssetUrl: MODEL_ASSET_URL,
  wasmRootUrl: WASM_ROOT_URL,
  bundleUrl: BUNDLE_URL,
});

export const handLandmarkerResult = { normalise };
