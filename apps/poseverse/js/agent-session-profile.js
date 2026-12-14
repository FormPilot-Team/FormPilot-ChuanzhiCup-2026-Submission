const KEY = 'poseverse_session_profile_v1';
const DEFAULTS = Object.freeze({
  goal: 'daily', durationMin: 5, discomfort: 'none', riskTags: [], personalization: true,
});
const GOALS = new Set(['daily', 'relax', 'mobility', 'energy']);
const DISCOMFORT = new Set(['none', 'neck', 'shoulder', 'back', 'knee', 'other']);
const RISKS = new Set(['limited-lower', 'dizzy-history', 'device-unstable']);

export function normalizeSessionProfile(value = {}) {
  return {
    goal: GOALS.has(value.goal) ? value.goal : DEFAULTS.goal,
    durationMin: [3, 5, 8, 10].includes(Number(value.durationMin)) ? Number(value.durationMin) : DEFAULTS.durationMin,
    discomfort: DISCOMFORT.has(value.discomfort) ? value.discomfort : DEFAULTS.discomfort,
    riskTags: Array.isArray(value.riskTags) ? [...new Set(value.riskTags.filter((x) => RISKS.has(x)))].slice(0, 3) : [],
    personalization: value.personalization !== false,
  };
}

export class AgentSessionProfileStore {
  constructor(storage = globalThis.localStorage) { this.storage = storage; }
  load() {
    try { return normalizeSessionProfile(JSON.parse(this.storage?.getItem(KEY) || '{}')); }
    catch { return normalizeSessionProfile(); }
  }
  save(value) {
    const safe = normalizeSessionProfile(value);
    try { this.storage?.setItem(KEY, JSON.stringify(safe)); } catch {}
    return safe;
  }
  clear() {
    try { this.storage?.removeItem(KEY); } catch {}
    return normalizeSessionProfile();
  }
}

export function deriveSafetyConstraints(profile) {
  const safe = normalizeSessionProfile(profile);
  const lowerRisk = safe.discomfort === 'knee' || safe.riskTags.includes('limited-lower');
  const cautious = safe.discomfort !== 'none' || safe.riskTags.includes('dizzy-history');
  return {
    lowerRisk, cautious,
    forbiddenStatuses: cautious ? ['challenge'] : [],
    maximumIntensity: cautious ? '舒缓' : '适中',
    maximumDurationSec: Math.min(safe.durationMin * 60, cautious ? 300 : 600),
    requiredControlMode: lowerRisk ? 'gesture' : null,
    safetyNotes: [
      ...(lowerRisk ? ['减少下肢负担，优先坐姿或稳定站姿'] : []),
      ...(safe.riskTags.includes('dizzy-history') ? ['避免快速转身，出现头晕立即退出'] : []),
      ...(safe.riskTags.includes('device-unstable') ? ['请先固定设备再进入置台训练'] : []),
      ...(safe.discomfort !== 'none' ? ['只在舒适幅度内活动，不适立即停止'] : []),
    ],
  };
}
