const METAVERSE_STATES = new Set(['good', 'tired', 'rest']);
const HARD_REST_RULES = new Set(['B-01', 'B-02', 'B-03', 'B-06']);

const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value)));

export function sanitizeAnalysisText(value, max = 120) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function finiteNumber(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`AI 分析缺少有效字段：${field}`);
  return number;
}

function normalizeMetric(metric, index) {
  const label = sanitizeAnalysisText(metric?.label, 32);
  const value = sanitizeAnalysisText(metric?.value, 40);
  if (!label || !value) throw new Error(`AI 分析指标 ${index + 1} 无效`);
  return {
    label,
    value,
    pct: Math.round(clamp(finiteNumber(metric?.pct, `metrics[${index}].pct`), 0, 100)),
  };
}

export function hasHardSafetyRestOverride(evidence = {}) {
  return (Array.isArray(evidence?.safetyEvents) ? evidence.safetyEvents : [])
    .some((event) => HARD_REST_RULES.has(event?.ruleId));
}

export function normalizeTrainingAnalysis(value = {}, { safetyEvidence } = {}) {
  const score = Math.round(clamp(finiteNumber(value.score, 'score'), 0, 100));
  const confidence = Math.round(clamp(finiteNumber(value.confidence, 'confidence'), 0, 1) * 100) / 100;
  const metrics = Array.isArray(value.metrics) ? value.metrics.slice(0, 6).map(normalizeMetric) : [];
  const advice = Array.isArray(value.advice)
    ? value.advice.slice(0, 4).map((item) => sanitizeAnalysisText(item, 120)).filter(Boolean)
    : [];
  const summary = sanitizeAnalysisText(value.summary, 220);
  const requestedState = sanitizeAnalysisText(value.metaverseState, 12);
  if (metrics.length < 2 || !summary || !advice.length || !METAVERSE_STATES.has(requestedState)) {
    throw new Error('AI 分析结构不完整');
  }
  const metaverseState = hasHardSafetyRestOverride(safetyEvidence) ? 'rest' : requestedState;
  return {
    score,
    grade: ['S', 'A', 'B', 'C', 'D'].includes(value.grade)
      ? value.grade
      : score >= 95 ? 'S' : score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : 'D',
    confidence,
    metrics,
    metaverseState,
    vitalityDelta: Math.round(clamp(finiteNumber(value.vitalityDelta, 'vitalityDelta'), 0, 100)),
    summary,
    advice,
    safetyOverride: metaverseState !== requestedState,
  };
}

function safeMetric(metric = {}) {
  return {
    label: sanitizeAnalysisText(metric.label, 32),
    value: sanitizeAnalysisText(metric.value, 40),
    pct: Math.round(clamp(Number(metric.pct) || 0, 0, 100)),
  };
}

export function buildTrainingAnalysisContext(context = {}) {
  const report = context.report || {};
  const game = context.game || {};
  const status = context.preGame?.status || null;
  const safetyEvents = Array.isArray(context.safetyEvidence?.safetyEvents)
    ? context.safetyEvidence.safetyEvents.slice(0, 12).map((event) => ({
      ruleId: sanitizeAnalysisText(event?.ruleId, 8),
      action: sanitizeAnalysisText(event?.action, 16),
      reason: sanitizeAnalysisText(event?.reason || event?.message, 100),
    })) : [];
  return {
    report: {
      theme: sanitizeAnalysisText(report.theme, 16),
      localScore: Math.max(0, Number(report.score) || 0),
      durationSec: Math.max(0, Math.round(Number(report.durationSec) || 0)),
      totalActions: Math.max(0, Math.round(Number(report.totalActions) || 0)),
      maxCombo: Math.max(0, Math.round(Number(report.maxCombo) || 0)),
      errorCount: Math.max(0, Math.round(Number(report.darkHits) || 0)),
      metrics: (Array.isArray(report.metrics) ? report.metrics : []).slice(0, 10).map(safeMetric),
      poseQuality: report.poseQuality && typeof report.poseQuality === 'object' ? {
        trackingQuality: Number(report.poseQuality.trackingQuality ?? report.poseQuality.dataQuality) || 0,
        rhythmConsistency: Number(report.poseQuality.rhythmConsistency) || 0,
        steeringStability: Number(report.poseQuality.steeringStability) || 0,
      } : null,
    },
    game: {
      id: sanitizeAnalysisText(game.id, 40),
      name: sanitizeAnalysisText(game.name, 40),
      mission: sanitizeAnalysisText(game.mission, 180),
      controlMode: sanitizeAnalysisText(context.controlMode, 24),
      requiredActions: (Array.isArray(context.actions) ? context.actions : []).slice(0, 8).map((item) => ({
        title: sanitizeAnalysisText(item?.title, 60),
        detail: sanitizeAnalysisText(item?.detail, 160),
      })),
    },
    preGame: {
      status: status ? {
        key: sanitizeAnalysisText(status.key, 24),
        label: sanitizeAnalysisText(status.label, 40),
      } : null,
      customStatus: sanitizeAnalysisText(context.preGame?.customStatus, 240),
    },
    history: (Array.isArray(context.history) ? context.history : []).slice(0, 5).map((item) => ({
      theme: sanitizeAnalysisText(item?.theme, 16),
      controlMode: sanitizeAnalysisText(item?.controlMode, 24),
      score: Math.max(0, Math.min(100, Math.round(Number(item?.score) || 0))),
    })),
    safety: {
      hardRestRequired: hasHardSafetyRestOverride(context.safetyEvidence),
      events: safetyEvents,
    },
  };
}

export function applyTrainingAnalysis(report = {}, result = {}) {
  if (result?.source !== 'ai' || !result.analysis) {
    return { ...report, analysisSource: 'local', analysisModel: null };
  }
  return {
    ...report,
    score: result.analysis.score,
    grade: result.analysis.grade,
    metrics: result.analysis.metrics,
    advice: [result.analysis.summary, ...result.analysis.advice],
    analysisSource: 'ai',
    analysisModel: sanitizeAnalysisText(result.model, 120),
    analysisConfidence: result.analysis.confidence,
    metaverseState: result.analysis.metaverseState,
    vitalityDelta: result.analysis.vitalityDelta,
    analysisSafetyOverride: result.analysis.safetyOverride === true,
  };
}

export function resolveTrainingMetaverseState(report = {}, localFallback = 'good') {
  if (hasHardSafetyRestOverride(report.agentDecisionEvidence)) return 'rest';
  return report.analysisSource === 'ai' && METAVERSE_STATES.has(report.metaverseState)
    ? report.metaverseState
    : localFallback;
}
