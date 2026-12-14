const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number(value) || 0));

const MILO_LOADER_BONE_ALIASES = Object.freeze({
  upper_armL: 'upper_arm.L',
  lower_armL: 'lower_arm.L',
  handL: 'hand.L',
  upper_armR: 'upper_arm.R',
  lower_armR: 'lower_arm.R',
  handR: 'hand.R',
  thighL: 'thigh.L',
  shinL: 'shin.L',
  footL: 'foot.L',
  thighR: 'thigh.R',
  shinR: 'shin.R',
  footR: 'foot.R',
});

/** GLTFLoader removes punctuation from node property names. Restore the authored rig names. */
export function canonicalMiloBoneName(name = '') {
  const raw = String(name || '');
  return MILO_LOADER_BONE_ALIASES[raw] || raw;
}

export function chooseFantasyHeroAsset({ milo = null, hero = null, heroAlt = null } = {}) {
  return milo || hero || heroAlt || null;
}

export function isCollisionProxyName(name = '') {
  return /^(COL_|UCX_|UBX_|USP_|UCP_)/i.test(String(name));
}

const mix = (from, to, alpha) => from + (to - from) * alpha;

export function smoothMiloRunnerPose(previous, target, dt = 1 / 60, response = 10) {
  const delta = clamp(dt, 0, 0.1);
  const alpha = 1 - Math.exp(-Math.max(0.1, Number(response) || 10) * delta);
  const source = previous || target;
  const bones = {};
  Object.entries(target?.bones || {}).forEach(([name, rotation]) => {
    const from = source?.bones?.[name] || [0, 0, 0];
    bones[name] = rotation.map((value, axis) => mix(from[axis] || 0, value, alpha));
  });
  return {
    bob: mix(source?.bob || 0, target?.bob || 0, alpha),
    squashY: mix(source?.squashY ?? 1, target?.squashY ?? 1, alpha),
    bones,
  };
}

/** Root motion shared by rendering and tests; feet stay calibrated to the road during a slide. */
export function getMiloRunnerRootMotion(state = {}, laneVelocity = 0) {
  const jumpY = clamp(state.jumpY || 0, 0, 1.4);
  const lateralVelocity = Number.isFinite(Number(laneVelocity)) ? Number(laneVelocity) : 0;
  const airborne = clamp(jumpY / 0.9);
  return {
    height: 0.018 + jumpY * 0.78,
    yaw: clamp(-lateralVelocity * 0.052, -0.16, 0.16),
    lean: clamp(-lateralVelocity * 0.045, -0.22, 0.22),
    shadowScale: 1 - airborne * 0.34,
    shadowOpacity: 0.3 - airborne * 0.16,
  };
}

/** Exact critically damped spring integration for a stationary target. */
export function advanceCriticallyDampedSpring(state = {}, target = 0, dt = 1 / 60, response = 10) {
  const delta = clamp(dt, 0, 0.1);
  const omega = Math.max(0.1, Number(response) || 10);
  const position = Number.isFinite(state.position) ? state.position : 0;
  const velocity = Number.isFinite(state.velocity) ? state.velocity : 0;
  const destination = Number.isFinite(target) ? target : 0;
  const offset = position - destination;
  const decay = Math.exp(-omega * delta);
  const temporary = (velocity + omega * offset) * delta;
  return {
    position: destination + (offset + temporary) * decay,
    velocity: (velocity - omega * temporary) * decay,
  };
}

/**
 * Returns small additive local-space rotations for Milo's 18-bone rig.
 * Rendering stays in Scene3D; keeping this math pure makes the body-game
 * animation deterministic and testable without WebGL.
 */
export function getMiloRunnerPose(state = {}, timeSeconds = 0, laneLean = 0) {
  const jump = clamp((state.jumpY || 0) / 0.82);
  // TempleRunnerController uses 0.62 as the fully engaged slide state.
  const slide = clamp((state.slide || 0) / 0.62);
  const stumble = clamp((state.stumble || 0) / 0.7);
  const landing = clamp(state.landing || 0);
  const speed = Number.isFinite(Number(state.speed)) ? Number(state.speed) : 8.2;
  const speedRatio = clamp((speed - 4) / 8, 0.42, 1.2);
  const moving = speed > 0.5 ? 1 : 0;
  const runWeight = (1 - jump * 0.72) * (1 - slide * 0.88) * moving;
  // Lock the gait to travelled metres whenever gameplay distance is available.
  // A full left/right cycle covers roughly two child-sized running steps.
  const distance = Number(state.distance);
  // World units are intentionally faster than Milo's body scale. Treat about
  // five gameplay metres as one visual gait cycle so the child character stays
  // near a believable 3.3 steps/s at the normal 8.2 m/s runner pace.
  const cycleDistance = 5.05 - speedRatio * 0.25;
  const phase = Number.isFinite(distance)
    ? (distance / cycleDistance) * Math.PI * 2
    : Number(timeSeconds || 0) * (7.2 + speedRatio * 3.2);
  const phaseSin = Math.sin(phase);
  const phaseCos = Math.cos(phase);
  const strideAmplitude = 0.58 + speedRatio * 0.09;
  const stride = runWeight ? phaseSin * strideAmplitude * runWeight : 0;
  const counterStride = runWeight ? -phaseSin * strideAmplitude * runWeight : 0;
  // The swing leg folds while the planted leg stays comparatively straight.
  const kneeLeft = Math.max(0, -phaseSin) * (0.78 + speedRatio * 0.12) * runWeight;
  const kneeRight = Math.max(0, phaseSin) * (0.78 + speedRatio * 0.12) * runWeight;
  const lean = clamp(laneLean, -0.24, 0.24);
  const stumbleWave = Math.sin(phase * 2.4) * 0.18 * stumble;
  const torsoTwist = phaseSin * 0.072 * runWeight;
  const hipSway = phaseCos * 0.035 * runWeight;
  const toeLeft = -stride * 0.18 - kneeLeft * 0.46;
  const toeRight = -counterStride * 0.18 - kneeRight * 0.46;
  // Never lift the whole calibrated model during the grounded gait. The pelvis
  // compresses twice per cycle, while the support boot remains visually planted.
  const groundedBob = runWeight ? (Math.cos(phase * 2) - 1) * 0.011 * runWeight : 0;

  return {
    bob: groundedBob - landing * 0.02,
    squashY: 1 - slide * 0.17 + jump * 0.018 - landing * 0.035,
    bones: {
      root: [landing * 0.045, hipSway * 0.2, lean * -0.18 + stumbleWave],
      hips: [slide * -0.26 + jump * 0.08 + landing * 0.065, torsoTwist, lean * -0.38 + stumbleWave],
      spine: [slide * 0.34 - jump * 0.06, -torsoTwist * 0.58, lean * -0.25],
      chest: [slide * 0.36 - jump * 0.08, -torsoTwist, lean * -0.20],
      neck: [slide * -0.18, -torsoTwist * 0.12, lean * 0.10],
      head: [slide * -0.12, -torsoTwist * 0.18, lean * 0.12 + stumbleWave * 0.25],
      'upper_arm.L': [counterStride * 0.82 - jump * 0.34, 0, jump * 2.08 + slide * 0.18],
      'lower_arm.L': [0.3 + Math.max(0, counterStride) * 0.38 + slide * 0.52, 0, jump * -0.24],
      'hand.L': [0, 0, jump * 0.14],
      'upper_arm.R': [stride * 0.82 - jump * 0.34, 0, jump * -2.08 + slide * -0.18],
      'lower_arm.R': [0.3 + Math.max(0, stride) * 0.38 + slide * 0.52, 0, jump * 0.24],
      'hand.R': [0, 0, jump * -0.14],
      'thigh.L': [stride * 0.72 + slide * -0.78 + jump * -0.46, 0, 0],
      'shin.L': [kneeLeft + slide * 1.05 + jump * 0.82, 0, 0],
      'foot.L': [toeLeft + slide * -0.24, 0, 0],
      'thigh.R': [counterStride * 0.72 + slide * -0.78 + jump * -0.46, 0, 0],
      'shin.R': [kneeRight + slide * 1.05 + jump * 0.82, 0, 0],
      'foot.R': [toeRight + slide * -0.24, 0, 0],
    },
  };
}
