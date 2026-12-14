import { SIMLPE_MODEL_INFO, SIMLPE_WEIGHTS_BASE64 } from './simlpe-h36m-weights.js';

const MP = Object.freeze({
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
});

// Indices in the compact 22-joint order used by the official H36M checkpoint.
export const SIMLPE_JOINT = Object.freeze({
  RIGHT_KNEE: 0,
  RIGHT_ANKLE: 1,
  RIGHT_FOOT: 2,
  RIGHT_TOE: 3,
  LEFT_KNEE: 4,
  LEFT_ANKLE: 5,
  LEFT_FOOT: 6,
  LEFT_TOE: 7,
  SPINE: 8,
  NECK: 9,
  HEAD: 10,
  HEAD_TOP: 11,
  LEFT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  LEFT_WRIST: 14,
  LEFT_HAND: 15,
  LEFT_THUMB: 16,
  RIGHT_SHOULDER: 17,
  RIGHT_ELBOW: 18,
  RIGHT_WRIST: 19,
  RIGHT_HAND: 20,
  RIGHT_THUMB: 21,
});

const ACTIONS = Object.freeze(['jab-left', 'jab-right', 'guard', 'dodge-left', 'dodge-right']);
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now() : Date.now());
const distance3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const midpoint = (a, b) => ({
  x: (a.x + b.x) * 0.5,
  y: (a.y + b.y) * 0.5,
  z: (a.z + b.z) * 0.5,
  visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
});
const mixPoint = (a, b, ratio) => ({
  x: a.x + (b.x - a.x) * ratio,
  y: a.y + (b.y - a.y) * ratio,
  z: a.z + (b.z - a.z) * ratio,
  visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
});
const visible = (point, minimum = 0.45) => Boolean(point)
  && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z ?? 0)
  && (point.visibility ?? 1) >= minimum;

function decodeBase64(value) {
  if (typeof atob !== 'function') throw new Error('当前运行环境不支持内嵌模型解码');
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Float32Array(bytes.buffer);
}

function tensorMap(info, weights) {
  const tensors = new Map();
  for (const entry of info.tensors) {
    const end = entry.offset + entry.count;
    if (entry.offset < 0 || end > weights.length) throw new Error(`siMLPe 权重越界：${entry.name}`);
    tensors.set(entry.name, weights.subarray(entry.offset, end));
  }
  return tensors;
}

function linearRows(input, rows, inputSize, outputSize, weight, bias, output) {
  for (let row = 0; row < rows; row += 1) {
    const inputOffset = row * inputSize;
    const outputOffset = row * outputSize;
    for (let target = 0; target < outputSize; target += 1) {
      const weightOffset = target * inputSize;
      let sum = bias[target];
      for (let source = 0; source < inputSize; source += 1) {
        sum += input[inputOffset + source] * weight[weightOffset + source];
      }
      output[outputOffset + target] = sum;
    }
  }
}

export class SiMLPeRuntime {
  constructor({ info = SIMLPE_MODEL_INFO, encodedWeights = SIMLPE_WEIGHTS_BASE64 } = {}) {
    this.info = info;
    if (info.format !== 'poseverse-simlpe-f32-v1'
      || info.inputFrames !== 50 || info.dimensions !== 66 || info.layers !== 48) {
      throw new Error('不兼容的 siMLPe 模型格式');
    }
    this.weights = decodeBase64(encodedWeights);
    this.tensors = tensorMap(info, this.weights);
    this._features = new Float32Array(info.inputFrames * info.dimensions);
    this._transposed = new Float32Array(info.inputFrames * info.dimensions);
    this._work = new Float32Array(info.inputFrames * info.dimensions);
    this._modelOutput = new Float32Array(info.inputFrames * info.dimensions);
    this._prediction = new Float32Array(info.outputFrames * info.dimensions);
  }

  predict(motion) {
    const { inputFrames: frames, outputFrames, dimensions: dimensions } = this.info;
    if (!(motion instanceof Float32Array) || motion.length !== frames * dimensions) {
      throw new TypeError(`siMLPe 输入必须是 ${frames}x${dimensions} 的 Float32Array`);
    }
    const startedAt = nowMs();
    const dct = this.tensors.get('preprocess.dct');
    for (let targetFrame = 0; targetFrame < frames; targetFrame += 1) {
      const targetOffset = targetFrame * dimensions;
      for (let dimension = 0; dimension < dimensions; dimension += 1) {
        let sum = 0;
        const matrixOffset = targetFrame * frames;
        for (let sourceFrame = 0; sourceFrame < frames; sourceFrame += 1) {
          sum += dct[matrixOffset + sourceFrame] * motion[sourceFrame * dimensions + dimension];
        }
        this._features[targetOffset + dimension] = sum;
      }
    }

    linearRows(
      this._features,
      frames,
      dimensions,
      dimensions,
      this.tensors.get('motion_fc_in.weight'),
      this.tensors.get('motion_fc_in.bias'),
      this._modelOutput,
    );
    for (let frame = 0; frame < frames; frame += 1) {
      for (let dimension = 0; dimension < dimensions; dimension += 1) {
        this._transposed[dimension * frames + frame] = this._modelOutput[frame * dimensions + dimension];
      }
    }

    for (let layer = 0; layer < this.info.layers; layer += 1) {
      linearRows(
        this._transposed,
        dimensions,
        frames,
        frames,
        this.tensors.get(`layer.${layer}.weight`),
        this.tensors.get(`layer.${layer}.bias`),
        this._work,
      );
      const alpha = this.tensors.get(`layer.${layer}.alpha`);
      const beta = this.tensors.get(`layer.${layer}.beta`);
      for (let frame = 0; frame < frames; frame += 1) {
        let mean = 0;
        for (let dimension = 0; dimension < dimensions; dimension += 1) {
          mean += this._work[dimension * frames + frame];
        }
        mean /= dimensions;
        let variance = 0;
        for (let dimension = 0; dimension < dimensions; dimension += 1) {
          const centered = this._work[dimension * frames + frame] - mean;
          variance += centered * centered;
        }
        const inverseStd = 1 / Math.sqrt(variance / dimensions + 1e-5);
        for (let dimension = 0; dimension < dimensions; dimension += 1) {
          const index = dimension * frames + frame;
          const normalized = (this._work[index] - mean) * inverseStd;
          this._transposed[index] += normalized * alpha[dimension] + beta[dimension];
        }
      }
    }

    for (let frame = 0; frame < frames; frame += 1) {
      for (let dimension = 0; dimension < dimensions; dimension += 1) {
        this._features[frame * dimensions + dimension] = this._transposed[dimension * frames + frame];
      }
    }
    linearRows(
      this._features,
      frames,
      dimensions,
      dimensions,
      this.tensors.get('motion_fc_out.weight'),
      this.tensors.get('motion_fc_out.bias'),
      this._modelOutput,
    );

    const inverse = this.tensors.get('postprocess.idct');
    const lastOffset = (frames - 1) * dimensions;
    for (let targetFrame = 0; targetFrame < outputFrames; targetFrame += 1) {
      const matrixOffset = targetFrame * frames;
      for (let dimension = 0; dimension < dimensions; dimension += 1) {
        let sum = 0;
        for (let sourceFrame = 0; sourceFrame < frames; sourceFrame += 1) {
          sum += inverse[matrixOffset + sourceFrame]
            * this._modelOutput[sourceFrame * dimensions + dimension];
        }
        this._prediction[targetFrame * dimensions + dimension] = sum + motion[lastOffset + dimension];
      }
    }
    if (!this._prediction.every(Number.isFinite)) throw new Error('siMLPe 推理产生了无效数值');
    return {
      motion: this._prediction.slice(),
      inferenceMs: nowMs() - startedAt,
      model: 'siMLPe-H36M-40000',
    };
  }
}

function extrapolate(origin, through, ratio) {
  return {
    x: origin.x + (through.x - origin.x) * ratio,
    y: origin.y + (through.y - origin.y) * ratio,
    z: origin.z + ((through.z || 0) - (origin.z || 0)) * ratio,
    visibility: Math.min(origin.visibility ?? 1, through.visibility ?? 1),
  };
}

/** Map MediaPipe's 33 world landmarks to siMLPe's compact H36M 22-joint order. */
export function mapMediaPipeWorldToSiMLPe(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 33) return null;
  const required = [MP.NOSE, MP.LEFT_SHOULDER, MP.RIGHT_SHOULDER, MP.LEFT_ELBOW,
    MP.RIGHT_ELBOW, MP.LEFT_WRIST, MP.RIGHT_WRIST, MP.LEFT_HIP, MP.RIGHT_HIP];
  if (required.some((index) => !visible(landmarks[index]))) return null;

  const leftHip = landmarks[MP.LEFT_HIP];
  const rightHip = landmarks[MP.RIGHT_HIP];
  const hipMid = midpoint(leftHip, rightHip);
  const shoulderMid = midpoint(landmarks[MP.LEFT_SHOULDER], landmarks[MP.RIGHT_SHOULDER]);
  const torso = Math.max(0.15, distance3(hipMid, shoulderMid));
  const fallbackLeg = (hip, side) => {
    const knee = { x: hip.x + side * torso * 0.05, y: hip.y + torso * 0.9, z: hip.z, visibility: 1 };
    const ankle = { x: knee.x, y: hip.y + torso * 1.8, z: hip.z, visibility: 1 };
    const foot = { x: ankle.x, y: ankle.y + torso * 0.06, z: ankle.z - torso * 0.22, visibility: 1 };
    return { knee, ankle, foot };
  };
  const leftFallback = fallbackLeg(leftHip, 1);
  const rightFallback = fallbackLeg(rightHip, -1);
  const pointOr = (index, fallback) => (visible(landmarks[index], 0.25) ? landmarks[index] : fallback);
  const handOr = (index, elbow, wrist) => pointOr(index, extrapolate(elbow, wrist, 1.12));
  const headTop = extrapolate(shoulderMid, landmarks[MP.NOSE], 1.35);

  const joints = [
    pointOr(MP.RIGHT_KNEE, rightFallback.knee),
    pointOr(MP.RIGHT_ANKLE, rightFallback.ankle),
    pointOr(MP.RIGHT_HEEL, rightFallback.foot),
    pointOr(MP.RIGHT_FOOT_INDEX, rightFallback.foot),
    pointOr(MP.LEFT_KNEE, leftFallback.knee),
    pointOr(MP.LEFT_ANKLE, leftFallback.ankle),
    pointOr(MP.LEFT_HEEL, leftFallback.foot),
    pointOr(MP.LEFT_FOOT_INDEX, leftFallback.foot),
    mixPoint(hipMid, shoulderMid, 0.55),
    shoulderMid,
    landmarks[MP.NOSE],
    headTop,
    landmarks[MP.LEFT_SHOULDER],
    landmarks[MP.LEFT_ELBOW],
    landmarks[MP.LEFT_WRIST],
    handOr(MP.LEFT_INDEX, landmarks[MP.LEFT_ELBOW], landmarks[MP.LEFT_WRIST]),
    handOr(MP.LEFT_THUMB, landmarks[MP.LEFT_ELBOW], landmarks[MP.LEFT_WRIST]),
    landmarks[MP.RIGHT_SHOULDER],
    landmarks[MP.RIGHT_ELBOW],
    landmarks[MP.RIGHT_WRIST],
    handOr(MP.RIGHT_INDEX, landmarks[MP.RIGHT_ELBOW], landmarks[MP.RIGHT_WRIST]),
    handOr(MP.RIGHT_THUMB, landmarks[MP.RIGHT_ELBOW], landmarks[MP.RIGHT_WRIST]),
  ];
  const output = new Float32Array(66);
  joints.forEach((point, joint) => {
    const offset = joint * 3;
    // H36M uses +Y upward.  +Z is kept as motion toward the camera so that
    // forward-punch intent has a stable sign after MediaPipe's negative Z.
    output[offset] = point.x - hipMid.x;
    output[offset + 1] = -(point.y - hipMid.y);
    output[offset + 2] = -((point.z || 0) - (hipMid.z || 0));
  });
  return output.every(Number.isFinite) ? output : null;
}

function framePoint(frame, joint) {
  const offset = joint * 3;
  return { x: frame[offset], y: frame[offset + 1], z: frame[offset + 2] };
}

function armStraightness(frame, shoulderJoint, elbowJoint, wristJoint) {
  const shoulder = framePoint(frame, shoulderJoint);
  const elbow = framePoint(frame, elbowJoint);
  const wrist = framePoint(frame, wristJoint);
  return distance3(shoulder, wrist)
    / Math.max(0.001, distance3(shoulder, elbow) + distance3(elbow, wrist));
}

function armReach(frame, shoulderJoint, wristJoint, shoulderWidth) {
  return distance3(framePoint(frame, shoulderJoint), framePoint(frame, wristJoint)) / shoulderWidth;
}

const ramp = (value, low, high) => clamp((value - low) / Math.max(1e-6, high - low));

/** Convert forecast geometry into PoseVerse's five boxing-action probabilities. */
export function scoreBoxingIntents(history, predictedMotion) {
  if (!Array.isArray(history) || history.length < 4
    || !(predictedMotion instanceof Float32Array) || predictedMotion.length < 66) {
    return Object.fromEntries(ACTIONS.map((action) => [action, 0]));
  }
  const current = history.at(-1);
  const recent = history.at(-4);
  const futureIndex = Math.min(4, Math.floor(predictedMotion.length / 66) - 1);
  const future = predictedMotion.subarray(futureIndex * 66, (futureIndex + 1) * 66);
  const farFuture = predictedMotion.subarray(predictedMotion.length - 66);
  const shoulderWidth = Math.max(0.08, distance3(
    framePoint(current, SIMLPE_JOINT.LEFT_SHOULDER),
    framePoint(current, SIMLPE_JOINT.RIGHT_SHOULDER),
  ));

  const armScore = (side) => {
    const shoulder = SIMLPE_JOINT[`${side}_SHOULDER`];
    const elbow = SIMLPE_JOINT[`${side}_ELBOW`];
    const wrist = SIMLPE_JOINT[`${side}_WRIST`];
    const currentWrist = framePoint(current, wrist);
    const recentWrist = framePoint(recent, wrist);
    const futureWrist = framePoint(future, wrist);
    const observedForward = (currentWrist.z - recentWrist.z) / shoulderWidth;
    const forecastForward = (futureWrist.z - currentWrist.z) / shoulderWidth;
    const observedReach = armReach(current, shoulder, wrist, shoulderWidth)
      - armReach(recent, shoulder, wrist, shoulderWidth);
    const forecastReach = armReach(future, shoulder, wrist, shoulderWidth)
      - armReach(current, shoulder, wrist, shoulderWidth);
    const forwardEvidence = Math.max(
      ramp(observedForward, 0.012, 0.11),
      ramp(forecastForward, 0.025, 0.16),
    );
    const reachEvidence = Math.max(
      ramp(observedReach, 0.018, 0.14),
      ramp(forecastReach, 0.035, 0.2),
    );
    const straightEvidence = ramp(armStraightness(future, shoulder, elbow, wrist), 0.76, 0.96);
    return clamp(forwardEvidence * 0.54 + reachEvidence * 0.31 + straightEvidence * 0.15);
  };

  const lean = (frame) => (
    framePoint(frame, SIMLPE_JOINT.HEAD).x - framePoint(frame, SIMLPE_JOINT.NECK).x
  ) / shoulderWidth;
  const currentLean = lean(current);
  const recentLean = lean(recent);
  const futureLean = lean(farFuture);
  const dodgeScore = (direction) => {
    const signedCurrent = currentLean * direction;
    const signedFuture = futureLean * direction;
    const signedVelocity = (currentLean - recentLean) * direction;
    const signedForecast = (futureLean - currentLean) * direction;
    const position = ramp(Math.max(signedCurrent, signedFuture), 0.055, 0.2);
    const motion = Math.max(ramp(signedVelocity, 0.015, 0.09), ramp(signedForecast, 0.025, 0.15));
    return clamp(position * 0.62 + motion * 0.38);
  };

  const guardHeight = (frame) => {
    const shoulderY = (framePoint(frame, SIMLPE_JOINT.LEFT_SHOULDER).y
      + framePoint(frame, SIMLPE_JOINT.RIGHT_SHOULDER).y) * 0.5;
    const wristY = Math.min(
      framePoint(frame, SIMLPE_JOINT.LEFT_WRIST).y,
      framePoint(frame, SIMLPE_JOINT.RIGHT_WRIST).y,
    );
    return (wristY - shoulderY) / shoulderWidth;
  };
  const guard = clamp(
    ramp(guardHeight(current), 0.015, 0.22) * 0.58
      + ramp(guardHeight(future), 0.035, 0.24) * 0.42,
  );

  return {
    'jab-left': armScore('LEFT'),
    'jab-right': armScore('RIGHT'),
    guard,
    'dodge-left': dodgeScore(-1),
    'dodge-right': dodgeScore(1),
  };
}

function racingTorsoSteer(frame) {
  const leftShoulder = framePoint(frame, SIMLPE_JOINT.LEFT_SHOULDER);
  const rightShoulder = framePoint(frame, SIMLPE_JOINT.RIGHT_SHOULDER);
  const neck = framePoint(frame, SIMLPE_JOINT.NECK);
  const spine = framePoint(frame, SIMLPE_JOINT.SPINE);
  const shoulderWidth = Math.max(0.08, distance3(leftShoulder, rightShoulder));
  // The camera preview is mirrored once at the detector boundary. Positive
  // MediaPipe/world X therefore becomes negative gameplay steering.
  return clamp(-(neck.x - spine.x) / (shoulderWidth * 0.18), -1, 1);
}

export const RACING_INTENTS = Object.freeze(['left', 'right', 'brake', 'boost', 'neutral']);

function normalizeIntentScores(scores = {}) {
  const safe = Object.fromEntries(RACING_INTENTS.map((intent) => [intent, clamp(scores[intent])]));
  const total = Object.values(safe).reduce((sum, value) => sum + value, 0);
  if (total <= 0) return { left: 0, right: 0, brake: 0, boost: 0, neutral: 1 };
  return Object.fromEntries(RACING_INTENTS.map((intent) => [intent, safe[intent] / total]));
}

export function getRacingPredictionExecution(confidence = 0, intent = 'neutral') {
  const safeConfidence = clamp(confidence);
  if (intent === 'neutral' || safeConfidence < 0.45) return 'ignore';
  if (safeConfidence < 0.6) return 'prepare';
  if (safeConfidence < 0.8) return 'weak';
  return 'strong';
}

/** Hysteresis layer between model probabilities and shared vehicle control. */
export class RacingIntentStateMachine {
  constructor({ stableMs = 60 } = {}) {
    this.stableMs = stableMs;
    this.reset();
  }

  reset() {
    this.candidate = null;
    this.candidateSince = 0;
    this.snapshot = {
      intent: 'neutral',
      intentConfidence: 1,
      intentProbabilities: { left: 0, right: 0, brake: 0, boost: 0, neutral: 1 },
      execution: 'ignore',
      stage: 'observing',
    };
    return this.snapshot;
  }

  update(scores = {}, now = nowMs()) {
    const raw = Object.fromEntries(RACING_INTENTS.map((intent) => [intent, clamp(scores[intent])]));
    const intent = RACING_INTENTS.reduce((best, candidate) => (
      raw[candidate] > raw[best] ? candidate : best
    ), 'neutral');
    const intentConfidence = raw[intent];
    if (intent !== this.candidate) {
      this.candidate = intent;
      this.candidateSince = now;
    }
    const proposedExecution = getRacingPredictionExecution(intentConfidence, intent);
    const stable = now - this.candidateSince >= this.stableMs;
    // The first confident frame may prepare a route, but it never takes
    // control. A second stable observation unlocks bounded weak/strong input.
    const execution = !stable && ['weak', 'strong'].includes(proposedExecution)
      ? 'prepare' : proposedExecution;
    const stage = execution === 'strong' ? 'effect'
      : ['prepare', 'weak'].includes(execution) ? 'prepare' : 'observing';
    this.snapshot = {
      intent,
      intentConfidence,
      intentProbabilities: normalizeIntentScores(raw),
      execution,
      stage,
    };
    return this.snapshot;
  }
}

/** Convert the same future skeleton into bounded racing control intentions. */
export function scoreRacingIntents(history, predictedMotion) {
  const safe = {
    steer: 0,
    steerConfidence: 0,
    stepRate: 0,
    stepConfidence: 0,
    boostPrepared: false,
    boostConfidence: 0,
    brakePrepared: false,
    brakeConfidence: 0,
    intentScores: { left: 0, right: 0, brake: 0, boost: 0, neutral: 1 },
    intentProbabilities: { left: 0, right: 0, brake: 0, boost: 0, neutral: 1 },
  };
  if (!Array.isArray(history) || history.length < 4
    || !(predictedMotion instanceof Float32Array) || predictedMotion.length < 66) return safe;

  const current = history.at(-1);
  const recent = history.at(-4);
  const futureFrames = [];
  for (let offset = 0; offset + 66 <= predictedMotion.length; offset += 66) {
    futureFrames.push(predictedMotion.subarray(offset, offset + 66));
  }
  const farFuture = futureFrames.at(-1);
  const currentSteer = racingTorsoSteer(current);
  const recentSteer = racingTorsoSteer(recent);
  const futureSteers = futureFrames.map(racingTorsoSteer);
  const strongestFutureSteer = futureSteers.reduce((strongest, value) => (
    Math.abs(value) > Math.abs(strongest) ? value : strongest
  ), 0);
  const steerChange = Math.max(
    Math.abs(currentSteer - recentSteer),
    Math.abs(strongestFutureSteer - currentSteer),
  );
  const steerConfidence = clamp(
    ramp(Math.abs(strongestFutureSteer), 0.08, 0.72) * 0.68
      + ramp(steerChange, 0.05, 0.52) * 0.32,
  );

  const shoulderWidth = Math.max(0.08, distance3(
    framePoint(current, SIMLPE_JOINT.LEFT_SHOULDER),
    framePoint(current, SIMLPE_JOINT.RIGHT_SHOULDER),
  ));
  const kneeLift = (frame, joint) => (
    framePoint(frame, joint).y - framePoint(frame, SIMLPE_JOINT.SPINE).y
  ) / shoulderWidth;
  const currentLeft = kneeLift(current, SIMLPE_JOINT.LEFT_KNEE);
  const currentRight = kneeLift(current, SIMLPE_JOINT.RIGHT_KNEE);
  let liftAmplitude = 0;
  let alternatingEvidence = 0;
  let previousDifference = currentLeft - currentRight;
  for (const frame of futureFrames) {
    const left = kneeLift(frame, SIMLPE_JOINT.LEFT_KNEE);
    const right = kneeLift(frame, SIMLPE_JOINT.RIGHT_KNEE);
    liftAmplitude = Math.max(liftAmplitude, Math.abs(left - currentLeft), Math.abs(right - currentRight));
    const difference = left - right;
    if (Math.sign(difference) !== Math.sign(previousDifference)
      && Math.max(Math.abs(difference), Math.abs(previousDifference)) > 0.035) alternatingEvidence = 1;
    previousDifference = difference;
  }
  const stepConfidence = clamp(
    ramp(liftAmplitude, 0.025, 0.2) * 0.78 + alternatingEvidence * 0.22,
  );

  const guardHeight = (frame) => {
    const shoulderY = (framePoint(frame, SIMLPE_JOINT.LEFT_SHOULDER).y
      + framePoint(frame, SIMLPE_JOINT.RIGHT_SHOULDER).y) * 0.5;
    const wristY = Math.min(
      framePoint(frame, SIMLPE_JOINT.LEFT_WRIST).y,
      framePoint(frame, SIMLPE_JOINT.RIGHT_WRIST).y,
    );
    return (wristY - shoulderY) / shoulderWidth;
  };
  const futureHandHeight = Math.max(...futureFrames.map(guardHeight));
  const minimumFutureHandHeight = Math.min(...futureFrames.map(guardHeight));
  const currentHandHeight = guardHeight(current);
  const boostConfidence = clamp(
    ramp(Math.max(currentHandHeight, futureHandHeight), 0.04, 0.32) * 0.76
      + ramp(futureHandHeight - currentHandHeight, 0.025, 0.22) * 0.24,
  );
  const brakeConfidence = clamp(
    ramp(currentHandHeight - minimumFutureHandHeight, 0.045, 0.26),
  );
  const directionalConfidence = steerConfidence * ramp(Math.abs(strongestFutureSteer), 0.08, 0.5);
  const intentScores = {
    left: strongestFutureSteer < 0 ? directionalConfidence : 0,
    right: strongestFutureSteer > 0 ? directionalConfidence : 0,
    brake: brakeConfidence,
    boost: boostConfidence,
    neutral: clamp(1 - Math.max(directionalConfidence, brakeConfidence, boostConfidence)),
  };

  return {
    steer: strongestFutureSteer,
    steerConfidence,
    stepRate: stepConfidence * 3,
    stepConfidence,
    boostPrepared: boostConfidence >= 0.7,
    boostConfidence,
    brakePrepared: brakeConfidence >= 0.7,
    brakeConfidence,
    intentScores,
    intentProbabilities: normalizeIntentScores(intentScores),
    currentSteer,
    horizonSteer: racingTorsoSteer(farFuture),
  };
}

export class BoxingIntentStateMachine {
  constructor({ prepareThreshold = 0.7, effectThreshold = 0.85, stableMs = 70, smoothing = 0.52 } = {}) {
    this.prepareThreshold = prepareThreshold;
    this.effectThreshold = effectThreshold;
    this.stableMs = stableMs;
    this.smoothing = smoothing;
    this.reset();
  }

  reset() {
    this.probabilities = Object.fromEntries(ACTIONS.map((action) => [action, 0]));
    this.candidate = null;
    this.candidateSince = 0;
    this.snapshot = { ready: false, stage: 'warming', action: null, confidence: 0, probabilities: { ...this.probabilities } };
    return this.snapshot;
  }

  update(probabilities, now = nowMs()) {
    for (const action of ACTIONS) {
      const value = clamp(probabilities?.[action]);
      this.probabilities[action] = this.probabilities[action] * this.smoothing + value * (1 - this.smoothing);
    }
    const action = ACTIONS.reduce((best, candidate) => (
      this.probabilities[candidate] > this.probabilities[best] ? candidate : best
    ), ACTIONS[0]);
    const confidence = this.probabilities[action];
    if (action !== this.candidate) {
      this.candidate = action;
      this.candidateSince = now;
    }
    const stable = now - this.candidateSince >= this.stableMs;
    const stage = stable && confidence >= this.effectThreshold ? 'effect'
      : stable && confidence >= this.prepareThreshold ? 'prepare' : 'observing';
    this.snapshot = {
      ready: true,
      stage,
      action: stage === 'observing' ? null : action,
      topAction: action,
      confidence,
      probabilities: { ...this.probabilities },
    };
    return this.snapshot;
  }
}

function flattenFrames(frames, dimensions) {
  const output = new Float32Array(frames.length * dimensions);
  frames.forEach((frame, index) => output.set(frame, index * dimensions));
  return output;
}

/**
 * Resamples MediaPipe world poses to 25 Hz, runs siMLPe, then applies the safe
 * prepare/effect state machine.  It never emits a gameplay action event.
 */
export class BoxingMotionPredictor {
  constructor({ runtime = null, inferenceIntervalMs = 100, trackingLostMs = 500 } = {}) {
    this.runtime = runtime || new SiMLPeRuntime();
    this.inferenceIntervalMs = inferenceIntervalMs;
    this.trackingLostMs = trackingLostMs;
    this.sampleIntervalMs = 1000 / this.runtime.info.sampleRateHz;
    this.stateMachine = new BoxingIntentStateMachine();
    this.reset();
  }

  reset() {
    this.history = [];
    this.previousRaw = null;
    this.previousRawAt = 0;
    this.nextSampleAt = 0;
    this.lastInferenceAt = -Infinity;
    this.lastValidAt = 0;
    this.inferenceMs = 0;
    this.lastSnapshot = {
      ...this.stateMachine.reset(),
      model: 'siMLPe-H36M-40000',
      warmupProgress: 0,
      inferenceMs: 0,
    };
    return this.lastSnapshot;
  }

  update(sample, fallbackNow = nowMs()) {
    const landmarks = Array.isArray(sample) ? sample : sample?.landmarks;
    const timestamp = Number.isFinite(sample?.timestamp) ? sample.timestamp : fallbackNow;
    const mapped = mapMediaPipeWorldToSiMLPe(landmarks);
    if (!mapped) {
      if (this.lastValidAt && fallbackNow - this.lastValidAt > this.trackingLostMs) this.reset();
      return { ...this.lastSnapshot };
    }
    this.lastValidAt = fallbackNow;
    if (timestamp <= this.previousRawAt) return { ...this.lastSnapshot };

    if (!this.previousRaw || timestamp - this.previousRawAt > this.trackingLostMs) {
      this.history = [mapped];
      this.previousRaw = mapped;
      this.previousRawAt = timestamp;
      this.nextSampleAt = timestamp + this.sampleIntervalMs;
      return this._warmingSnapshot();
    }

    let inserted = 0;
    while (this.nextSampleAt <= timestamp && inserted < 6) {
      const ratio = clamp((this.nextSampleAt - this.previousRawAt) / Math.max(1, timestamp - this.previousRawAt));
      const interpolated = new Float32Array(this.runtime.info.dimensions);
      for (let index = 0; index < interpolated.length; index += 1) {
        interpolated[index] = this.previousRaw[index] + (mapped[index] - this.previousRaw[index]) * ratio;
      }
      this.history.push(interpolated);
      if (this.history.length > this.runtime.info.inputFrames) this.history.shift();
      this.nextSampleAt += this.sampleIntervalMs;
      inserted += 1;
    }
    this.previousRaw = mapped;
    this.previousRawAt = timestamp;

    if (this.history.length < this.runtime.info.inputFrames) return this._warmingSnapshot();
    if (fallbackNow - this.lastInferenceAt < this.inferenceIntervalMs) return { ...this.lastSnapshot };
    this.lastInferenceAt = fallbackNow;
    const result = this.runtime.predict(flattenFrames(this.history, this.runtime.info.dimensions));
    this.inferenceMs = result.inferenceMs;
    const probabilities = scoreBoxingIntents(this.history, result.motion);
    const intent = this.stateMachine.update(probabilities, fallbackNow);
    this.lastSnapshot = {
      ...intent,
      model: result.model,
      warmupProgress: 1,
      inferenceMs: result.inferenceMs,
      horizonMs: this.runtime.info.outputFrames / this.runtime.info.sampleRateHz * 1000,
    };
    return { ...this.lastSnapshot, probabilities: { ...this.lastSnapshot.probabilities } };
  }

  _warmingSnapshot() {
    this.lastSnapshot = {
      ...this.stateMachine.snapshot,
      ready: false,
      stage: 'warming',
      action: null,
      model: 'siMLPe-H36M-40000',
      warmupProgress: clamp(this.history.length / this.runtime.info.inputFrames),
      inferenceMs: this.inferenceMs,
    };
    return { ...this.lastSnapshot, probabilities: { ...this.lastSnapshot.probabilities } };
  }
}

/**
 * siMLPe prediction for the racing input path.  Outputs continuous hints only:
 * it deliberately has no event counter and cannot trigger a Boost by itself.
 */
export class RacingMotionPredictor {
  constructor({ runtime = null, inferenceIntervalMs = 100, trackingLostMs = 500 } = {}) {
    this.runtime = runtime || new SiMLPeRuntime();
    this.inferenceIntervalMs = inferenceIntervalMs;
    this.trackingLostMs = trackingLostMs;
    this.sampleIntervalMs = 1000 / this.runtime.info.sampleRateHz;
    this.intentStateMachine = new RacingIntentStateMachine();
    this.reset();
  }

  reset() {
    this.history = [];
    this.previousRaw = null;
    this.previousRawAt = 0;
    this.nextSampleAt = 0;
    this.lastInferenceAt = -Infinity;
    this.lastValidAt = 0;
    this.intentStateMachine.reset();
    this.lastSnapshot = this._snapshot({ stage: 'warming', warmupProgress: 0 });
    return this.lastSnapshot;
  }

  update(sample, fallbackNow = nowMs()) {
    const landmarks = Array.isArray(sample) ? sample : sample?.landmarks;
    const timestamp = Number.isFinite(sample?.timestamp) ? sample.timestamp : fallbackNow;
    const mapped = mapMediaPipeWorldToSiMLPe(landmarks);
    if (!mapped) {
      if (this.lastValidAt && fallbackNow - this.lastValidAt > this.trackingLostMs) this.reset();
      return { ...this.lastSnapshot };
    }
    this.lastValidAt = fallbackNow;
    if (timestamp <= this.previousRawAt) return { ...this.lastSnapshot };
    if (!this.previousRaw || timestamp - this.previousRawAt > this.trackingLostMs) {
      this.history = [mapped];
      this.previousRaw = mapped;
      this.previousRawAt = timestamp;
      this.nextSampleAt = timestamp + this.sampleIntervalMs;
      this.lastSnapshot = this._snapshot({
        stage: 'warming',
        warmupProgress: this.history.length / this.runtime.info.inputFrames,
      });
      return { ...this.lastSnapshot };
    }

    let inserted = 0;
    while (this.nextSampleAt <= timestamp && inserted < 6) {
      const ratio = clamp((this.nextSampleAt - this.previousRawAt) / Math.max(1, timestamp - this.previousRawAt));
      const interpolated = new Float32Array(this.runtime.info.dimensions);
      for (let index = 0; index < interpolated.length; index += 1) {
        interpolated[index] = this.previousRaw[index] + (mapped[index] - this.previousRaw[index]) * ratio;
      }
      this.history.push(interpolated);
      if (this.history.length > this.runtime.info.inputFrames) this.history.shift();
      this.nextSampleAt += this.sampleIntervalMs;
      inserted += 1;
    }
    this.previousRaw = mapped;
    this.previousRawAt = timestamp;
    if (this.history.length < this.runtime.info.inputFrames) {
      this.lastSnapshot = this._snapshot({
        stage: 'warming',
        warmupProgress: this.history.length / this.runtime.info.inputFrames,
      });
      return { ...this.lastSnapshot };
    }
    if (fallbackNow - this.lastInferenceAt < this.inferenceIntervalMs) return { ...this.lastSnapshot };

    this.lastInferenceAt = fallbackNow;
    const result = this.runtime.predict(flattenFrames(this.history, this.runtime.info.dimensions));
    const intent = scoreRacingIntents(this.history, result.motion);
    const intentState = this.intentStateMachine.update(intent.intentScores, fallbackNow);
    const confidence = Math.max(
      intent.steerConfidence,
      intent.stepConfidence,
      intent.boostConfidence,
      intent.brakeConfidence,
    );
    this.lastSnapshot = this._snapshot({
      ...intent,
      ...intentState,
      ready: true,
      confidence,
      warmupProgress: 1,
      inferenceMs: result.inferenceMs,
    });
    return { ...this.lastSnapshot };
  }

  _snapshot(values = {}) {
    return {
      ready: false,
      stage: 'warming',
      confidence: 0,
      steer: 0,
      steerConfidence: 0,
      stepRate: 0,
      stepConfidence: 0,
      boostPrepared: false,
      boostConfidence: 0,
      brakePrepared: false,
      brakeConfidence: 0,
      intent: 'neutral',
      intentConfidence: 0,
      intentProbabilities: { left: 0, right: 0, brake: 0, boost: 0, neutral: 1 },
      execution: 'ignore',
      warmupProgress: 0,
      inferenceMs: 0,
      horizonMs: this.runtime.info.outputFrames / this.runtime.info.sampleRateHz * 1000,
      model: 'siMLPe-H36M-40000',
      ...values,
    };
  }
}

export { SIMLPE_MODEL_INFO };
