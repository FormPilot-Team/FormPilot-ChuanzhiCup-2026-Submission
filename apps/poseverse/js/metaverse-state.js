const STORAGE_KEY = 'poseverse.metaverse-state.v1';

export const METAVERSE_MODEL_URLS = Object.freeze({
  good: '../assets/models/metaverse/poseverse-metaverse-good.glb',
  tired: '../assets/models/metaverse/poseverse-metaverse-tired.glb',
  rest: '../assets/models/metaverse/poseverse-metaverse-rest.glb',
});

export const METAVERSE_STATES = Object.freeze({
  good: Object.freeze({
    key: 'good',
    energy: 72,
    label: '状态良好',
    range: '最佳 80-100',
    copy: '肩颈略紧，适合 5 分钟舒展与核心激活。',
    sceneCopy: '晴朗微风 · 瀑布充盈 · 植被活跃',
    sceneImage: 'assets/img/metaverse-island-hero-v2.png',
    modelUrl: METAVERSE_MODEL_URLS.good,
    metrics: Object.freeze({ shoulder: 76, core: 68, balance: 72, mobility: 68, stability: 70 }),
    radar: '120,43 184,96 158,164 82,163 60,98',
    accent: 0x78ecff,
    secondary: 0xa67cff,
    motionSpeed: 1,
    particleOpacity: 1,
    waterOpacity: 0.72,
    exposure: 1.18,
    particleMode: 'rise',
  }),
  tired: Object.freeze({
    key: 'tired',
    energy: 58,
    label: '轻度疲劳',
    range: '提醒 50-79',
    copy: '今天优先恢复节奏，建议进行 3 分钟上半身舒缓训练。',
    sceneCopy: '暖暮轻风 · 水流放缓 · 植被休整',
    sceneImage: 'assets/img/metaverse-island-tired-v1.png',
    modelUrl: METAVERSE_MODEL_URLS.tired,
    metrics: Object.freeze({ shoulder: 64, core: 55, balance: 60, mobility: 57, stability: 61 }),
    radar: '120,65 168,103 149,152 93,151 73,106',
    accent: 0xffcf73,
    secondary: 0xb294ff,
    motionSpeed: 0.56,
    particleOpacity: 0.72,
    waterOpacity: 0.46,
    exposure: 1.04,
    particleMode: 'fall',
  }),
  rest: Object.freeze({
    key: 'rest',
    energy: 36,
    label: '需要休息',
    range: '预警 0-49',
    copy: '建议暂停挑战，先完成呼吸放松并确认身体状态。',
    sceneCopy: '静谧薄雾 · 水流微弱 · 元境进入休眠',
    sceneImage: 'assets/img/metaverse-island-rest-v1.png',
    modelUrl: METAVERSE_MODEL_URLS.rest,
    metrics: Object.freeze({ shoulder: 44, core: 38, balance: 46, mobility: 42, stability: 48 }),
    radar: '120,87 150,110 139,140 103,138 91,112',
    accent: 0x8ab8ff,
    secondary: 0xb38cff,
    motionSpeed: 0.24,
    particleOpacity: 0.42,
    waterOpacity: 0.27,
    exposure: 0.86,
    particleMode: 'drift',
  }),
});

const SESSION_STATUS_MAP = Object.freeze({
  stiff: 'tired',
  tired: 'tired',
  quick: 'good',
  calm: 'good',
  relax: 'good',
  challenge: 'good',
});

export function normalizeMetaverseState(value = {}) {
  const key = Object.hasOwn(METAVERSE_STATES, value?.key) ? value.key : 'good';
  return {
    key,
    source: typeof value?.source === 'string' ? value.source : 'default',
    updatedAt: Number.isFinite(Number(value?.updatedAt)) ? Number(value.updatedAt) : 0,
  };
}

export function profileForMetaverseState(key = 'good') {
  return METAVERSE_STATES[key] || METAVERSE_STATES.good;
}

export function mapSessionStatusToMetaverseState(statusKey, profile = {}) {
  if (profile?.riskTags?.includes?.('dizzy-history')) return 'rest';
  if (profile?.discomfort && profile.discomfort !== 'none') return 'tired';
  return SESSION_STATUS_MAP[statusKey] || 'good';
}

export function stateFromEnergy(energy) {
  const value = Number(energy);
  if (!Number.isFinite(value)) return 'good';
  if (value < 50) return 'rest';
  if (value < 80) return 'tired';
  return 'good';
}

export function stateAfterTraining(report = {}, currentKey = 'good') {
  const safetyEvents = report?.agentDecisionEvidence?.safetyEvents || [];
  if (safetyEvents.some((event) => ['B-01', 'B-02', 'B-03'].includes(event?.ruleId))) return 'rest';
  const score = Number(report?.score);
  const tracking = Number(report?.poseQuality?.trackingQuality ?? report?.poseQuality?.dataQuality);
  if (Number.isFinite(tracking) && tracking < 45) return currentKey === 'good' ? 'tired' : currentKey;
  if (Number.isFinite(score) && score >= 85 && currentKey !== 'rest') return 'good';
  return Object.hasOwn(METAVERSE_STATES, currentKey) ? currentKey : 'good';
}

export class MetaverseStateStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
  }

  load() {
    try {
      return normalizeMetaverseState(JSON.parse(this.storage?.getItem(STORAGE_KEY) || '{}'));
    } catch (_) {
      return normalizeMetaverseState();
    }
  }

  save(value) {
    const normalized = normalizeMetaverseState({ ...value, updatedAt: value?.updatedAt ?? Date.now() });
    try { this.storage?.setItem(STORAGE_KEY, JSON.stringify(normalized)); } catch (_) {}
    return normalized;
  }
}
