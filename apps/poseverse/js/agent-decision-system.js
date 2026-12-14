const ACTIONS = new Set(['allow', 'adjust', 'pause', 'exit', 'block']);
const INTENSITY_RANK = { '舒缓': 0, '适中': 1 };
const clean = (value, max = 120) => typeof value === 'string' ? value.slice(0, max) : '';
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));

export const SAFETY_RULES = Object.freeze({
  'B-01': { trigger: 'tracking-lost', action: 'pause', reason: '人体离开识别区域', aiOverrideAllowed: false },
  'B-02': { trigger: 'motion-anomaly', action: 'pause', reason: '动作速度或姿态变化异常', aiOverrideAllowed: false },
  'B-03': { trigger: 'discomfort', action: 'exit', reason: '用户报告疼痛或明显不适', aiOverrideAllowed: false },
  'B-04': { trigger: 'repeated-failure', action: 'adjust', reason: '连续失败达到降级阈值', aiOverrideAllowed: false },
  'B-05': { trigger: 'risk-restriction', action: 'block', reason: '高风险标签禁止当前训练选择', aiOverrideAllowed: false },
  'B-06': { trigger: 'device-unstable', action: 'pause', reason: '置台设备不稳定', aiOverrideAllowed: false },
});

export function constrainTrainingPlan(candidate = {}, fallback = {}, constraints = {}) {
  const violations = [];
  const maxDuration = clamp(constraints.maximumDurationSec || 600, 180, 600);
  const requiredControl = constraints.requiredControlMode || null;
  const maximumIntensity = constraints.maximumIntensity || '适中';
  const allowedThemes = ['city', 'fantasy', 'ninja'];
  const allowedControls = ['upper-body', 'full-body', 'gesture', 'keyboard'];
  const plan = {
    theme: allowedThemes.includes(candidate.theme) ? candidate.theme : fallback.theme,
    controlMode: allowedControls.includes(candidate.controlMode) ? candidate.controlMode : fallback.controlMode,
    durationSec: clamp(candidate.durationSec || fallback.durationSec, 180, maxDuration),
    intensity: INTENSITY_RANK[candidate.intensity] == null ? fallback.intensity : candidate.intensity,
    goals: Array.isArray(candidate.goals) ? candidate.goals.slice(0, 3).map((x) => clean(x, 80)) : fallback.goals,
    reasons: Array.isArray(candidate.reasons) ? candidate.reasons.slice(0, 4).map((x) => clean(x, 100)) : fallback.reasons,
    safetyNotes: [...new Set([...(constraints.safetyNotes || []), ...(Array.isArray(candidate.safetyNotes) ? candidate.safetyNotes : []), ...(fallback.safetyNotes || [])])].slice(0, 6).map((x) => clean(x, 100)),
  };
  if (requiredControl && plan.controlMode !== requiredControl) { violations.push(`体感方式被安全规则强制为 ${requiredControl}`); plan.controlMode = requiredControl; }
  if ((INTENSITY_RANK[plan.intensity] ?? 99) > (INTENSITY_RANK[maximumIntensity] ?? 1)) { violations.push(`训练强度超过上限 ${maximumIntensity}`); plan.intensity = maximumIntensity; }
  if (Number(candidate.durationSec) > maxDuration) violations.push(`训练时长超过安全上限 ${Math.round(maxDuration / 60)} 分钟`);
  if ((constraints.forbiddenThemes || []).includes(plan.theme)) { violations.push(`章节 ${plan.theme} 被风险规则禁止`); plan.theme = fallback.theme; }
  return { plan, violations, constrained: violations.length > 0 };
}

export class TrainingDecisionSession {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.reset(); }
  reset() { this.sessionId = `pv-${this.now()}`; this.sequence = 0; this.events = []; this.planDecision = null; this.adjustmentLevel = 0; }
  decidePlan({ candidate, fallback, constraints, source = 'local' }) {
    const verdict = constrainTrainingPlan(candidate, fallback, constraints);
    this.planDecision = { id: this._id(), type: 'plan', source, action: verdict.constrained ? 'adjust' : 'allow', plan: verdict.plan, violations: verdict.violations, safetyOverride: verdict.constrained, timestamp: this.now() };
    this.events.push(this.planDecision);
    return this.planDecision;
  }
  decideRuntime(event = {}) {
    const rule = Object.values(SAFETY_RULES).find((item) => item.trigger === event.type);
    if (!rule) return this._record({ type: event.type || 'observation', action: 'allow', ruleId: null, reason: clean(event.message) || '状态正常', aiOverrideAllowed: true });
    if (event.type === 'repeated-failure') this.adjustmentLevel += 1;
    return this._record({ type: event.type, action: rule.action, ruleId: Object.keys(SAFETY_RULES).find((key) => SAFETY_RULES[key] === rule), reason: rule.reason, message: clean(event.message), aiOverrideAllowed: rule.aiOverrideAllowed, adjustment: event.type === 'repeated-failure' ? { level: this.adjustmentLevel, speedMultiplier: clamp(1 - this.adjustmentLevel * 0.15, 0.55, 1), densityMultiplier: clamp(1 - this.adjustmentLevel * 0.12, 0.6, 1), toleranceMultiplier: clamp(1 + this.adjustmentLevel * 0.1, 1, 1.4) } : null });
  }
  _record(value) { const decision = { id: this._id(), ...value, timestamp: this.now() }; if (!ACTIONS.has(decision.action)) decision.action = 'allow'; this.events.push(decision); return decision; }
  _id() { this.sequence += 1; return `${this.sessionId}-${this.sequence}`; }
  evidence() { return { sessionId: this.sessionId, planDecision: this.planDecision, safetyEvents: this.events.filter((event) => event.ruleId), adjustmentLevel: this.adjustmentLevel, eventCount: this.events.length }; }
}
