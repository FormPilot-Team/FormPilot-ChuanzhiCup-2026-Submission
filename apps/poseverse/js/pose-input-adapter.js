// 将姿态识别服务转换为游戏可轮询的稳定控制快照。
// 本适配器不创建 Camera / MediaPipe 实例，也不包含游戏、UI 或音效逻辑。
import { RacingMotionPredictor } from './motion-prediction.js';


const finiteOrZero = (value) => (Number.isFinite(value) ? value : 0);
const nonNegativeInteger = (value) => {
  const safe = finiteOrZero(value);
  return Math.max(0, Math.trunc(safe));
};
const directionalIntent = (value) => {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? -1 : value > 0 ? 1 : 0;
};
const QUALITY_STATUSES = new Set(['ok', 'limited', 'insufficient_data']);
const QUALITY_KEYS = [
  'trackingQuality',
  'steeringStability',
  'movementAmplitude',
  'rhythmConsistency',
  'leftRightBalance',
  'controlResponsiveness',
];
const qualityMetric = (value = {}) => ({
  status: QUALITY_STATUSES.has(value?.status) ? value.status : 'insufficient_data',
  score: Number.isFinite(value?.score) ? Math.max(0, Math.min(1, value.score)) : null,
});
const safeQuality = (quality = {}) => Object.fromEntries(
  QUALITY_KEYS.map((key) => [key, qualityMetric(quality?.[key])]),
);

export class PoseInputAdapter {
  constructor(poseTracker, { motionPredictor = null } = {}) {
    if (!poseTracker || typeof poseTracker.getRacingControls !== 'function') {
      throw new TypeError('PoseInputAdapter 需要提供 getRacingControls() 的姿态服务');
    }
    this.poseTracker = poseTracker;
    this.motionPredictor = motionPredictor;
    this.lastRacingPrediction = this._safePrediction();
  }

  getSnapshot() {
    const raw = this.poseTracker.getRacingControls?.() || {};
    const tracking = raw.tracking === true;
    const timestamp = typeof performance !== 'undefined' && Number.isFinite(performance.now?.())
      ? performance.now() : Date.now();
    const worldSample = tracking ? this.poseTracker.getWorldSample?.() : null;
    if (worldSample && !this.motionPredictor) this.motionPredictor = new RacingMotionPredictor();
    if (this.motionPredictor) {
      this.lastRacingPrediction = this.motionPredictor.update(worldSample, timestamp);
    }
    const racingPrediction = tracking
      ? this._safePrediction(this.lastRacingPrediction) : this._safePrediction();
    const steer = Math.max(-1, Math.min(1, finiteOrZero(raw.steer)));
    const laneIntent = directionalIntent(raw.laneIntent);

    return {
      tracking,
      confidence: Math.max(0, Math.min(1, finiteOrZero(raw.confidence))),
      steer: tracking ? steer : 0,
      laneIntent: tracking ? laneIntent : 0,
      throttle: tracking && Number.isFinite(raw.throttle)
        ? Math.max(0, Math.min(1, raw.throttle)) : null,
      brake: tracking && Number.isFinite(raw.brake)
        ? Math.max(0, Math.min(1, raw.brake)) : 0,
      gesture: tracking && ['open', 'fist', 'transition'].includes(raw.gesture)
        ? raw.gesture : 'none',
      steeringDirection: tracking && ['left', 'right'].includes(raw.steeringDirection)
        ? raw.steeringDirection : 'neutral',
      steeringCalibrated: tracking && raw.steeringCalibrated === true,
      openPalm: tracking && raw.openPalm === true,
      fist: tracking && raw.fist === true,
      handFresh: tracking && raw.handFresh === true,
      handsAvailable: raw.handsAvailable === true,
      palmQuality: tracking ? Math.max(0, Math.min(1, finiteOrZero(raw.palmQuality))) : 0,
      palmFacing: tracking ? Math.max(0, Math.min(1, finiteOrZero(raw.palmFacing))) : 0,
      palmSpread: tracking ? Math.max(0, Math.min(1, finiteOrZero(raw.palmSpread))) : 0,
      palmFullyVisible: tracking && raw.palmFullyVisible === true,
      stepRate: tracking ? Math.max(0, finiteOrZero(raw.stepRate)) : 0,
      stepCount: nonNegativeInteger(raw.stepCount),
      handsRaised: tracking && raw.handsRaised === true,
      boostReady: tracking && raw.boostReady === true,
      // 即使追踪丢失也保留单调事件序号，消费者可同步已读位置，避免恢复后重放旧技能。
      boostEventId: nonNegativeInteger(raw.boostEventId),
      warning: typeof raw.warning === 'string' && raw.warning ? raw.warning : null,
      mode: typeof raw.mode === 'string' ? raw.mode : null,
      steeringAvailable: tracking && raw.steeringAvailable === true,
      steppingAvailable: tracking && raw.steppingAvailable === true,
      boostAvailable: tracking && raw.boostAvailable === true,
      upperBodyReady: tracking && raw.upperBodyReady === true,
      lowerBodyReady: tracking && raw.lowerBodyReady === true,
      fullBodyReady: tracking && raw.fullBodyReady === true,
      validLandmarkRatio: tracking ? Math.max(0, Math.min(1, finiteOrZero(raw.validLandmarkRatio))) : 0,
      averageVisibility: tracking ? Math.max(0, Math.min(1, finiteOrZero(raw.averageVisibility))) : 0,
      lastStepSide: tracking && ['left', 'right'].includes(raw.lastStepSide) ? raw.lastStepSide : null,
      lastStepAmplitude: tracking ? Math.max(0, finiteOrZero(raw.lastStepAmplitude)) : 0,
      quality: safeQuality(raw.quality),
      racingPrediction,
      rawHorizontal: tracking ? finiteOrZero(raw.rawHorizontal) : 0,
      normalizedHorizontal: tracking ? finiteOrZero(raw.normalizedHorizontal) : 0,
      modeWarningCode: typeof raw.modeWarningCode === 'string' ? raw.modeWarningCode : null,
      rawHandHorizontal: tracking ? finiteOrZero(raw.rawHandHorizontal) : 0,
      smoothedHandHorizontal: tracking ? finiteOrZero(raw.smoothedHandHorizontal) : 0,
      palmX: tracking && Number.isFinite(raw.palmX)
        ? Math.max(0, Math.min(1, raw.palmX)) : null,
      predictedHandHorizontal: tracking ? finiteOrZero(raw.predictedHandHorizontal) : 0,
      palmVelocityX: tracking ? finiteOrZero(raw.palmVelocityX) : 0,
      palmAccelerationX: tracking ? finiteOrZero(raw.palmAccelerationX) : 0,
      predictionConfidence: tracking
        ? Math.max(0, Math.min(1, finiteOrZero(raw.predictionConfidence))) : 0,
      predictionHorizonMs: tracking ? Math.max(0, finiteOrZero(raw.predictionHorizonMs)) : 0,
      steeringPhase: typeof raw.steeringPhase === 'string' ? raw.steeringPhase : 'calibrating',
      returnProgress: tracking
        ? Math.max(0, Math.min(1, finiteOrZero(raw.returnProgress))) : 0,
      handModel: typeof raw.handModel === 'string'
        ? raw.handModel : 'MediaPipe Hand Landmarker Full',
      handedness: tracking && typeof raw.handedness === 'string' ? raw.handedness : null,
      handednessConfidence: tracking
        ? Math.max(0, Math.min(1, finiteOrZero(raw.handednessConfidence))) : 0,
      enterThreshold: Math.max(0, finiteOrZero(raw.enterThreshold)),
      exitThreshold: Math.max(0, finiteOrZero(raw.exitThreshold)),
      neutralZone: Math.max(0, finiteOrZero(raw.neutralZone)),
      holdProgress: tracking ? Math.max(0, Math.min(1, finiteOrZero(raw.holdProgress))) : 0,
      inputStrength: tracking ? Math.max(0, Math.min(1, finiteOrZero(raw.inputStrength))) : 0,
      timestamp,
    };
  }

  activate() {}

  deactivate() {
    this.motionPredictor?.reset?.();
    this.lastRacingPrediction = this._safePrediction();
    return this.poseTracker.resetRacingActionState?.();
  }

  async suspend() {
    return this.poseTracker.suspend?.();
  }

  async resume() {
    return this.poseTracker.resume?.();
  }

  async stop() {
    this.motionPredictor?.reset?.();
    this.lastRacingPrediction = this._safePrediction();
    if (typeof this.poseTracker.shutdownInput === 'function') {
      return this.poseTracker.shutdownInput();
    }
    return this.poseTracker.dispose?.();
  }

  _safePrediction(value = {}) {
    const ready = value?.ready === true;
    const stage = ['warming', 'observing', 'prepare', 'effect'].includes(value?.stage)
      ? value.stage : 'warming';
    const safeSteer = ready ? Math.max(-1, Math.min(1, finiteOrZero(value?.steer))) : 0;
    const intent = ['left', 'right', 'brake', 'boost', 'neutral'].includes(value?.intent)
      ? value.intent : safeSteer < 0 ? 'left' : safeSteer > 0 ? 'right' : 'neutral';
    const intentConfidence = ready
      ? Math.max(0, Math.min(1, Number.isFinite(value?.intentConfidence)
        ? value.intentConfidence : finiteOrZero(value?.steerConfidence)))
      : 0;
    const execution = ['ignore', 'prepare', 'weak', 'strong'].includes(value?.execution)
      ? value.execution
      : intent === 'neutral' || intentConfidence < 0.45 ? 'ignore'
        : intentConfidence < 0.6 ? 'prepare'
          : intentConfidence < 0.8 ? 'weak' : 'strong';
    const intentProbabilities = Object.fromEntries(
      ['left', 'right', 'brake', 'boost', 'neutral'].map((name) => [
        name,
        ready ? Math.max(0, Math.min(1, finiteOrZero(value?.intentProbabilities?.[name]))) : 0,
      ]),
    );
    if (!ready) intentProbabilities.neutral = 1;
    return {
      ready,
      stage,
      model: typeof value?.model === 'string' ? value.model : 'siMLPe-H36M-40000',
      confidence: ready ? Math.max(0, Math.min(1, finiteOrZero(value?.confidence))) : 0,
      steer: safeSteer,
      steerConfidence: ready ? Math.max(0, Math.min(1, finiteOrZero(value?.steerConfidence))) : 0,
      stepRate: ready ? Math.max(0, Math.min(3, finiteOrZero(value?.stepRate))) : 0,
      stepConfidence: ready ? Math.max(0, Math.min(1, finiteOrZero(value?.stepConfidence))) : 0,
      boostPrepared: ready && value?.boostPrepared === true,
      boostConfidence: ready ? Math.max(0, Math.min(1, finiteOrZero(value?.boostConfidence))) : 0,
      brakePrepared: ready && value?.brakePrepared === true,
      brakeConfidence: ready ? Math.max(0, Math.min(1, finiteOrZero(value?.brakeConfidence))) : 0,
      intent,
      intentConfidence,
      intentProbabilities,
      execution,
      warmupProgress: Math.max(0, Math.min(1, finiteOrZero(value?.warmupProgress))),
      inferenceMs: Math.max(0, finiteOrZero(value?.inferenceMs)),
      horizonMs: Math.max(0, finiteOrZero(value?.horizonMs)),
    };
  }
}
