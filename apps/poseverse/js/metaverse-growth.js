const STORAGE_KEY = 'poseverse.metaverse-growth.v1';
const VERSION = 1;

export const DEFAULT_GROWTH = Object.freeze({
  version: VERSION,
  vitality: 0,
  sessions: 0,
  totalMinutes: 0,
  bestScore: 0,
  streak: 0,
  lastTrainingDate: null,
  chapters: { city: 0, fantasy: 0, ninja: 0 },
  world: { roadRecovery: 0, plantBalance: 0, cityLights: 0, riverFlow: 0, windFlow: 0, weatherWarmth: 0, explored: 0, dataQuality: 0 },
});

function safeNumber(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : fallback;
}

function dateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function dayDifference(from, to) {
  if (!from) return Infinity;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86400000) : Infinity;
}

export function normalizeGrowth(value = {}) {
  const chapters = value.chapters || {};
  const world = value.world || {};
  return {
    version: VERSION,
    vitality: Math.min(999999, safeNumber(value.vitality)),
    sessions: Math.floor(safeNumber(value.sessions)),
    totalMinutes: safeNumber(value.totalMinutes),
    bestScore: Math.floor(safeNumber(value.bestScore)),
    streak: Math.floor(safeNumber(value.streak)),
    lastTrainingDate: typeof value.lastTrainingDate === 'string' ? value.lastTrainingDate : null,
    chapters: {
      city: Math.floor(safeNumber(chapters.city)),
      fantasy: Math.floor(safeNumber(chapters.fantasy)),
      ninja: Math.floor(safeNumber(chapters.ninja)),
    },
    world: {
      roadRecovery: Math.min(100, safeNumber(world.roadRecovery)),
      plantBalance: Math.min(100, safeNumber(world.plantBalance)),
      cityLights: Math.min(100, safeNumber(world.cityLights)),
      riverFlow: Math.min(100, safeNumber(world.riverFlow)),
      windFlow: Math.min(100, safeNumber(world.windFlow)),
      weatherWarmth: Math.min(100, safeNumber(world.weatherWarmth)),
      explored: Math.min(100, safeNumber(world.explored)),
      dataQuality: Math.min(100, safeNumber(world.dataQuality)),
    },
  };
}

export function growthStage(vitality = 0) {
  const value = safeNumber(vitality);
  if (value >= 1400) return 5;
  if (value >= 750) return 4;
  if (value >= 340) return 3;
  if (value >= 120) return 2;
  if (value >= 30) return 1;
  return 0;
}

function metricPercent(report, pattern) {
  const metric = report?.metrics?.find((item) => pattern.test(item?.label || ''));
  return metric && Number.isFinite(Number(metric.pct)) ? Math.max(0, Math.min(100, Number(metric.pct))) : null;
}

export function deriveWorldTrainingImpact(report = {}) {
  const stability = metricPercent(report, /稳定|碰撞率|受击控制/);
  const symmetry = metricPercent(report, /左右平衡|对称|车道切换效率|线路变换效率/);
  const rhythm = report?.poseQuality?.rhythmConsistency ?? metricPercent(report, /节奏|平均速度|路线完成/);
  const tracking = report?.poseQuality?.trackingQuality ?? report?.poseQuality?.dataQuality ?? null;
  const insufficient = tracking != null ? Number(tracking) < 45 : Boolean(report?.agentDecisionEvidence?.safetyEvents?.some((event) => event.ruleId === 'B-01'));
  const gentle = report?.agentDecisionEvidence?.planDecision?.plan?.intensity === '舒缓';
  return {
    sufficientData: !insufficient,
    roadRecovery: insufficient || stability == null ? 0 : Math.round(stability * 0.16),
    plantBalance: insufficient || symmetry == null ? 0 : Math.round(symmetry * 0.15),
    cityLights: Math.min(15, 4 + Math.min(10, Number(report?.streak || 0))),
    riverFlow: insufficient || rhythm == null ? 0 : Math.round(Number(rhythm) * 0.14),
    windFlow: insufficient || rhythm == null ? 0 : Math.round(Number(rhythm) * 0.12),
    weatherWarmth: gentle ? 14 : 5,
    explored: insufficient ? 2 : 10,
    dataQuality: tracking == null ? (insufficient ? 20 : 70) : Number(tracking),
    messages: insufficient ? ['动作数据不足，本次不扣除成长，未识别区域标记为待探索'] : [
      ...(stability != null ? ['动作稳定让道路逐步恢复平整'] : []),
      ...(symmetry != null ? ['左右平衡让两侧植物均衡生长'] : []),
      ...(rhythm != null ? ['稳定节奏正在恢复河流与风场'] : []),
      ...(gentle ? ['舒缓训练让天气转为柔和晴天'] : []),
    ],
  };
}

export function growthVisualState(growth) {
  const normalized = normalizeGrowth(growth);
  const stage = growthStage(normalized.vitality);
  return {
    stage,
    island: Math.min(5, stage),
    road: Math.min(5, Math.floor(normalized.chapters.city / 2) + (stage > 0 ? 1 : 0)),
    plants: Math.min(5, Math.floor(normalized.chapters.fantasy / 2) + (stage > 1 ? 1 : 0)),
    buildings: Math.min(5, Math.floor(normalized.chapters.ninja / 2) + Math.floor(stage / 2)),
    weather: normalized.world.weatherWarmth >= 55 ? 'gentle-clear' : stage >= 5 ? 'aurora' : stage >= 4 ? 'sunset' : stage >= 2 ? 'clear' : stage >= 1 ? 'breeze' : 'mist',
    roadSmoothness: normalized.world.roadRecovery / 100,
    plantSymmetry: normalized.world.plantBalance / 100,
    lightLevel: Math.max(normalized.world.cityLights / 100, Math.min(1, normalized.streak / 10)),
    riverFlow: normalized.world.riverFlow / 100,
    windFlow: normalized.world.windFlow / 100,
    unexplored: Math.max(0, 1 - normalized.world.explored / 100),
    dataQuality: normalized.world.dataQuality / 100,
    nextThreshold: [30, 120, 340, 750, 1400, null][stage],
  };
}

export function applyTrainingResult(growth, report, now = new Date()) {
  const next = normalizeGrowth(growth);
  const score = safeNumber(report?.score);
  const seconds = safeNumber(report?.durationSec);
  const theme = ['city', 'fantasy', 'ninja'].includes(report?.theme) ? report.theme : 'city';
  const today = dateKey(now);
  const gap = dayDifference(next.lastTrainingDate, today);
  if (gap === 1) next.streak += 1;
  else if (gap > 1) next.streak = 1;
  else if (!next.streak) next.streak = 1;
  next.lastTrainingDate = today;
  next.sessions += 1;
  next.totalMinutes = Math.round((next.totalMinutes + seconds / 60) * 10) / 10;
  next.bestScore = Math.max(next.bestScore, Math.floor(score));
  next.chapters[theme] += 1;
  const impact = deriveWorldTrainingImpact({ ...report, streak: next.streak });
  for (const key of ['roadRecovery', 'plantBalance', 'cityLights', 'riverFlow', 'windFlow', 'weatherWarmth', 'explored']) next.world[key] = Math.min(100, next.world[key] + impact[key]);
  next.world.dataQuality = Math.round(next.world.dataQuality * 0.65 + impact.dataQuality * 0.35);
  const consistencyBonus = Math.min(30, next.streak * 3);
  const aiVitality = report?.analysisSource === 'ai' && Number.isFinite(Number(report?.vitalityDelta))
    ? Math.max(0, Math.min(100, Math.round(Number(report.vitalityDelta))))
    : null;
  const earned = aiVitality ?? Math.max(12, Math.round(score * 0.55 + seconds * 0.12 + consistencyBonus));
  next.vitality = Math.min(999999, next.vitality + earned);
  return { growth: next, earned, impact, previousStage: growthStage(growth?.vitality), stage: growthStage(next.vitality) };
}

export class MetaverseGrowthStore {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
  }

  load() {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      return raw ? normalizeGrowth(JSON.parse(raw)) : normalizeGrowth(DEFAULT_GROWTH);
    } catch (_) {
      return normalizeGrowth(DEFAULT_GROWTH);
    }
  }

  save(growth) {
    const normalized = normalizeGrowth(growth);
    try { this.storage?.setItem(STORAGE_KEY, JSON.stringify(normalized)); } catch (_) {}
    return normalized;
  }

  record(report, now = new Date()) {
    const result = applyTrainingResult(this.load(), report, now);
    this.save(result.growth);
    return result;
  }
}
