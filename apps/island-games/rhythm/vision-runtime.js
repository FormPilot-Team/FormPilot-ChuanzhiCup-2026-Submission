// Prefer the matching SDK, WASM and model shipped beside the game.
// Source checkouts without the optional vision/ folder use the pinned CDN.
const cdn = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35';
const models = 'https://storage.googleapis.com/mediapipe-models/';
const paths = {
  hand: 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  pose:
    'pose_landmarker/pose_landmarker_lite/float16/1/' +
    'pose_landmarker_lite.task',
};

async function openModel(kind, remote, signal, suffix) {
  const dir = new URL('./vision/', document.baseURI).href;
  const moduleUrl = remote ? cdn + '/vision_bundle.mjs' : dir + 'vision_bundle.js';
  const sdk = await import(moduleUrl + suffix);
  signal.throwIfAborted();
  const files = await sdk.FilesetResolver.forVisionTasks(
    remote ? cdn + '/wasm' : dir.slice(0, -1),
  );
  const response = await fetch(
    remote ? models + paths[kind] : dir + kind + '.bin',
    { signal },
  );
  if (!response.ok) throw Error('模型 HTTP ' + response.status);
  const modelAssetBuffer = new Uint8Array(await response.arrayBuffer());
  if (modelAssetBuffer[0] === 60) throw Error('模型路径返回网页');
  signal.throwIfAborted();
  const options = {
    runningMode: 'VIDEO',
    baseOptions: { modelAssetBuffer, delegate: 'CPU' },
  };
  if (kind === 'hand') {
    return sdk.HandLandmarker.createFromOptions(files, {
      ...options,
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }
  options.numPoses = 3;
  try {
    return await sdk.PoseLandmarker.createFromOptions(files, {
      ...options,
      baseOptions: { modelAssetBuffer, delegate: 'GPU' },
    });
  } catch {
    signal.throwIfAborted();
    return sdk.PoseLandmarker.createFromOptions(files, options);
  }
}

// Import and WASM initialization can stall even while video keeps playing.
// A late result belongs to the expired attempt, never to a new calibration.
export async function loadVision(kind, { signal, onFallback, retry } = {}) {
  for (const remote of [false, true]) {
    const attempt = new AbortController();
    const stop = () => attempt.abort();
    const timer = setTimeout(stop, 15000);
    signal?.addEventListener('abort', stop, { once: true });
    try {
      signal?.throwIfAborted();
      const suffix = retry ? '?retry=' + retry : '';
      const pending = openModel(kind, remote, attempt.signal, suffix);
      const expired = new Promise((_, reject) => {
        attempt.signal.addEventListener('abort', () => {
          pending.then((late) => late.close?.(), () => {});
          reject(Error('识别加载已取消或超时'));
        }, { once: true });
      });
      return await Promise.race([pending, expired]);
    } catch (error) {
      if (signal?.aborted || remote) throw error;
      onFallback?.();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  }
}
