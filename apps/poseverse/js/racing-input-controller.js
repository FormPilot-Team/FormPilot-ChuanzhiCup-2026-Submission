// 赛车模式对标准姿态快照的纯消费逻辑；不依赖摄像头、MediaPipe、场景或 UI。
import { RACING_GAMEPLAY } from './config.js';

export function applyRacingControls(city, controls, now = performance.now(), config = RACING_GAMEPLAY) {
  const tracking = controls?.tracking === true;
  const keyboardInput = controls?.inputSource === 'keyboard'
    || controls?.routedInputSource === 'keyboard'
    || controls?.mode === 'keyboard'
    || (Number.isFinite(controls?.throttle)
      && controls?.mode !== 'gesture'
      && controls?.routedInputSource !== 'pose');
  const boostEventId = Number.isFinite(controls?.boostEventId)
    ? Math.max(0, Math.trunc(controls.boostEventId)) : city.lastBoostEventId;
  const hasNewBoostEvent = tracking && boostEventId > city.lastBoostEventId;
  const resetEventId = Number.isFinite(controls?.resetEventId)
    ? Math.max(0, Math.trunc(controls.resetEventId)) : (city.lastResetEventId || 0);
  const hasNewResetEvent = tracking && resetEventId > (city.lastResetEventId || 0);
  // 无追踪时也同步已观察到的序号，避免恢复追踪后重放旧技能。
  city.lastBoostEventId = Math.max(city.lastBoostEventId, boostEventId);
  city.lastResetEventId = Math.max(city.lastResetEventId || 0, resetEventId);

  if (tracking) {
    city.lastRacingTrackingAt = now;
    const rawSteer = Number.isFinite(controls.steer)
      ? Math.max(-1, Math.min(1, controls.steer)) : 0;
    const prediction = controls?.racingPrediction || {};
    const predictionIntent = ['left', 'right', 'brake', 'boost', 'neutral'].includes(prediction.intent)
      ? prediction.intent
      : Number(prediction.steer) < 0 ? 'left' : Number(prediction.steer) > 0 ? 'right' : 'neutral';
    const predictionConfidence = Number.isFinite(prediction.intentConfidence)
      ? Math.max(0, Math.min(1, prediction.intentConfidence))
      : Math.max(0, Math.min(1, Number(prediction.steerConfidence) || 0));
    const predictionExecution = ['ignore', 'prepare', 'weak', 'strong'].includes(prediction.execution)
      ? prediction.execution
      : predictionConfidence >= 0.8 ? 'strong'
        : predictionConfidence >= 0.6 ? 'weak'
          : predictionConfidence >= 0.45 ? 'prepare' : 'ignore';
    // Gesture steering is defined by hand position rather than torso motion,
    // so torso prediction must not override that accessibility mode.
    const predictionReady = !keyboardInput
      && controls?.mode !== 'gesture'
      && prediction.ready === true
      && ['weak', 'strong'].includes(predictionExecution)
      && ['left', 'right'].includes(predictionIntent);
    const predictedSteer = predictionReady ? (predictionIntent === 'left' ? -1 : 1) : 0;
    const predictionAgrees = rawSteer === 0 || predictedSteer === 0
      || Math.sign(rawSteer) === Math.sign(predictedSteer) || Math.abs(rawSteer) < 0.12;
    const predictiveAuthority = predictionExecution === 'strong'
      ? config.predictiveStrongAuthority : config.predictiveWeakAuthority;
    const predictiveSteerAssist = predictionReady && predictionAgrees
      ? predictedSteer * predictionConfidence * predictiveAuthority : 0;
    const assistedRawSteer = Math.max(-1, Math.min(1, rawSteer + predictiveSteerAssist));
    const directionalIntent = Number.isInteger(controls?.laneIntent)
      ? Math.max(-1, Math.min(1, controls.laneIntent)) : 0;
    const requestedSteer = Math.abs(assistedRawSteer) >= config.laneCenterSteer
      ? assistedRawSteer
      : directionalIntent * (keyboardInput ? 1 : 0.58);
    // Body input expresses a desired trajectory, not a raw steering-wheel
    // angle. A small rate limiter removes skeleton jitter while preserving a
    // clearly intentional lean. Keyboard remains immediate at this layer and
    // is softened by the path controller.
    if (keyboardInput) {
      city.intentSteer = requestedSteer;
    } else {
      const previous = Number.isFinite(city.intentSteer) ? city.intentSteer : 0;
      const response = Math.abs(requestedSteer) > Math.abs(previous) ? 0.34 : 0.22;
      city.intentSteer = previous + (requestedSteer - previous) * response;
      if (Math.abs(city.intentSteer) < 0.018 && requestedSteer === 0) city.intentSteer = 0;
    }
    city.steer = city.intentSteer;

    const liveStepRate = Number.isFinite(controls.stepRate) ? Math.max(0, controls.stepRate) : 0;
    const predictedStepRate = !keyboardInput
      && controls?.mode !== 'gesture'
      && prediction.ready === true
      && Number.isFinite(prediction.stepConfidence)
      && prediction.stepConfidence >= config.predictiveMinimumConfidence
      && Number.isFinite(prediction.stepRate)
      ? Math.max(0, prediction.stepRate) * Math.min(1, prediction.stepConfidence) * config.predictiveStepAssist
      : 0;
    const stepRate = Math.max(liveStepRate, predictedStepRate);
    city.stepCount = Number.isFinite(controls.stepCount)
      ? Math.max(0, Math.trunc(controls.stepCount)) : city.stepCount;
    const explicitThrottle = Number.isFinite(controls.throttle)
      ? Math.max(0, Math.min(1, controls.throttle)) : null;
    const liveBrake = Number.isFinite(controls.brake) ? Math.max(0, Math.min(1, controls.brake)) : 0;
    const predictiveBrakeAssist = !keyboardInput
      && controls?.mode !== 'gesture'
      && prediction.ready === true
      && predictionIntent === 'brake'
      && ['weak', 'strong'].includes(predictionExecution)
      ? predictionConfidence * config.predictiveBrakeAuthority
      : 0;
    const brake = Math.max(liveBrake, predictiveBrakeAssist);
    const stepIntensity = Math.min(1, stepRate / config.fullStepRate);
    if (explicitThrottle !== null) {
      // Keyboard and Palm Racer gestures both provide a real throttle axis.
      // Drive toward a target so input stays responsive at uneven frame rates.
      city.kneeMotion = explicitThrottle;
      const targetSpeed = 0.12 + explicitThrottle * 2.15;
      const response = explicitThrottle > 0 ? (keyboardInput ? 0.48 : 0.34) : 0.16;
      city.speed += (targetSpeed - city.speed) * response;
      if (brake > 0) city.speed = Math.max(0, city.speed - brake * (keyboardInput ? 0.9 : 0.64));
    } else {
      // Body mode cruises automatically. Stepping is an optional pace/energy
      // bonus instead of a movement that must be repeated for the whole race.
      const cruiseInput = config.bodyCruiseInput + stepIntensity * config.bodyStepBonusInput;
      city.kneeMotion = city.kneeMotion * config.kneeMotionRetain
        + cruiseInput * config.kneeMotionInput;
      const targetSpeed = config.bodyCruiseSpeed + stepIntensity * config.bodyStepBonusSpeed;
      city.speed += (targetSpeed - city.speed) * config.bodyCruiseResponse;
      if (brake > 0) city.speed = Math.max(0, city.speed - brake * 0.16);
    }

    city.boost *= config.boostRetain;
    if (hasNewBoostEvent) {
      city.boost = Math.min(1, city.boost + config.boostImpulse);
      city.speed = Math.min(3.5, city.speed + config.speedImpulse);
    }
    if (hasNewResetEvent) {
      city.steer = 0;
      city.speed *= 0.55;
      city.shake = 0;
    }
    city.racingPrediction = {
      stage: typeof prediction.stage === 'string' ? prediction.stage : 'warming',
      intent: predictionIntent,
      execution: predictionExecution,
      intentConfidence: predictionConfidence,
      intentProbabilities: prediction.intentProbabilities || null,
      steerAssist: predictiveSteerAssist,
      stepAssist: predictedStepRate,
      brakeAssist: predictiveBrakeAssist,
      boostPrepared: prediction.boostPrepared === true,
      confidence: Number.isFinite(prediction.confidence)
        ? Math.max(0, Math.min(1, prediction.confidence)) : 0,
    };
  } else {
    const trackingLostFor = Number.isFinite(city.lastRacingTrackingAt)
      ? Math.max(0, now - city.lastRacingTrackingAt) : Number.POSITIVE_INFINITY;
    city.intentSteer = (Number.isFinite(city.intentSteer) ? city.intentSteer : city.steer || 0)
      * (trackingLostFor <= config.trackingGraceMs ? 0.78 : 0.58);
    if (Math.abs(city.intentSteer) < 0.018) city.intentSteer = 0;
    city.steer = city.intentSteer;
    city.kneeMotion *= config.kneeMotionRetain;
    // A short tracking dropout must not slam on the brakes. Keep the last
    // safe trajectory briefly, then settle to a slow assisted cruise.
    const safeTarget = trackingLostFor <= config.trackingGraceMs
      ? Math.max(config.trackingFallbackSpeed, city.speed)
      : config.trackingFallbackSpeed;
    city.speed += (safeTarget - city.speed) * (trackingLostFor <= config.trackingGraceMs ? 0.04 : 0.08);
    city.boost *= config.boostRetain;
    city.racingPrediction = {
      stage: 'warming',
      intent: 'neutral',
      execution: 'ignore',
      intentConfidence: 0,
      intentProbabilities: null,
      steerAssist: 0,
      stepAssist: 0,
      brakeAssist: 0,
      boostPrepared: false,
      confidence: 0,
    };
  }

  return {
    laneChanged: false,
    boostTriggered: hasNewBoostEvent,
    resetTriggered: hasNewResetEvent,
    predictionApplied: tracking && !keyboardInput
      && (Math.abs(city.racingPrediction?.steerAssist || 0) > 0
        || (city.racingPrediction?.stepAssist || 0) > 0
        || (city.racingPrediction?.brakeAssist || 0) > 0),
  };
}
