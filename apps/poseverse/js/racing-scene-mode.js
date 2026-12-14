export const RACING_SCENE_MODES = Object.freeze({
  basic: Object.freeze({
    id: 'basic',
    label: '基础模式',
    shortLabel: '基础',
    code: 'CLASSIC STRAIGHT',
    mapName: '经典直线赛道',
    vehicleName: 'Eclipse Racecar',
    loadingTitle: '正在载入经典直线赛道…',
    loadingDetail: '正在准备经典直线赛道、Eclipse 赛车与基础换道规则',
    description: '经典直线赛道 · Eclipse Racecar · 无 AI 对手 · 按训练时长完成',
    circuit: false,
    competition: false,
    finishByLap: false,
  }),
  hard: Object.freeze({
    id: 'hard',
    label: '困难模式',
    shortLabel: '困难',
    code: 'ECLIPSE V5',
    mapName: 'Eclipse Circuit V5',
    vehicleName: 'Eclipse Racecar',
    loadingTitle: '正在载入 Eclipse Circuit…',
    loadingDetail: '正在准备完整环形赛道、当前赛车与 AI 对手',
    description: 'Eclipse Circuit V5 · 当前赛车 · AI 对手 · 完整一圈挑战',
    circuit: true,
    competition: true,
    finishByLap: true,
  }),
});

export function normalizeRacingSceneMode(value) {
  return value === 'hard' ? 'hard' : 'basic';
}

export function getRacingSceneProfile(value) {
  return RACING_SCENE_MODES[normalizeRacingSceneMode(value)];
}

export function getRacingVehicleCandidates(value, assetRoot = 'assets/racing') {
  const root = String(assetRoot || 'assets/racing').replace(/\/$/, '');
  if (normalizeRacingSceneMode(value) === 'hard') {
    return [
      `${root}/models/eclipse-racecar-v1.glb`,
      `${root}/models/kenney/racecar_red.glb`,
      `${root}/models/blender_racecar.glb`,
      `${root}/models/car.glb`,
      `${root}/models/racecar.glb`,
      `${root}/models/sports-car.glb`,
      'assets/models/car.glb',
      'assets/models/racecar.glb',
      'assets/models/sports-car.glb',
    ];
  }
  return [
    `${root}/models/eclipse-racecar-v1.glb`,
    `${root}/models/kenney/racecar_red.glb`,
    `${root}/models/blender_racecar.glb`,
    `${root}/models/car.glb`,
    `${root}/models/racecar.glb`,
    `${root}/models/sports-car.glb`,
    'assets/models/car.glb',
    'assets/models/racecar.glb',
    'assets/models/sports-car.glb',
  ];
}

export function getRacingVehicleModelYaw({
  mode = 'basic',
  isEclipse = false,
  isKenney = false,
  isBlender = false,
} = {}) {
  // The legacy moving-road scene drives toward local -Z, while the circuit
  // vehicle root follows its +Z track tangent. Most imported cars are +Z
  // native; the Blender fallback is the one -Z-native asset.
  const targetPositiveZ = normalizeRacingSceneMode(mode) === 'hard';
  if (isBlender) return targetPositiveZ ? Math.PI : 0;
  return targetPositiveZ ? 0 : Math.PI;
}
