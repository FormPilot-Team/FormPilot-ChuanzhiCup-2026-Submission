import { TrainingDecisionSession } from './agent-decision-system.js';
import {
  buildTrainingAnalysisContext,
  normalizeTrainingAnalysis,
  sanitizeAnalysisText,
} from './training-analysis.js';

const PROFILE_KEY = 'poseverse.agent-profile.v1';

const SAFE_PROFILE = Object.freeze({
  version: 1,
  preferredControlMode: null,
  preferredTheme: null,
  completedPlans: 0,
  recentSessions: [],
  comfort: { avoidHighIntensity: false, limitedLowerBody: false },
});

const THEMES = ['city', 'fantasy', 'ninja'];
const CONTROLS = ['upper-body', 'full-body', 'gesture', 'keyboard'];
const cleanText = (value, max = 80) => sanitizeAnalysisText(value, max);

export function normalizeAgentProfile(value = {}) {
  const comfort = value?.comfort || {};
  const recentSessions = Array.isArray(value?.recentSessions) ? value.recentSessions.slice(0, 8).map((item) => ({
    date: cleanText(item?.date, 10),
    theme: THEMES.includes(item?.theme) ? item.theme : 'city',
    controlMode: CONTROLS.includes(item?.controlMode) ? item.controlMode : 'upper-body',
    score: Math.max(0, Math.min(9999, Math.floor(Number(item?.score) || 0))),
    durationSec: Math.max(0, Math.min(3600, Math.floor(Number(item?.durationSec) || 0))),
  })) : [];
  return {
    version: 1,
    preferredControlMode: CONTROLS.includes(value?.preferredControlMode) ? value.preferredControlMode : null,
    preferredTheme: THEMES.includes(value?.preferredTheme) ? value.preferredTheme : null,
    completedPlans: Math.max(0, Math.floor(Number(value?.completedPlans) || 0)),
    recentSessions,
    comfort: {
      avoidHighIntensity: comfort.avoidHighIntensity === true,
      limitedLowerBody: comfort.limitedLowerBody === true,
    },
  };
}

export class AgentProfileStore {
  constructor(storage = globalThis.localStorage) { this.storage = storage; }
  load() {
    try { return normalizeAgentProfile(JSON.parse(this.storage?.getItem(PROFILE_KEY) || '{}')); }
    catch { return normalizeAgentProfile(SAFE_PROFILE); }
  }
  save(profile) {
    const safe = normalizeAgentProfile(profile);
    try { this.storage?.setItem(PROFILE_KEY, JSON.stringify(safe)); } catch {}
    return safe;
  }
  clearHistory() {
    const profile = this.load();
    profile.recentSessions = [];
    profile.completedPlans = 0;
    profile.preferredTheme = null;
    profile.preferredControlMode = null;
    return this.save(profile);
  }
  record(report, controlMode) {
    const profile = this.load();
    const session = {
      date: new Date().toISOString().slice(0, 10),
      theme: THEMES.includes(report?.theme) ? report.theme : 'city',
      controlMode: CONTROLS.includes(controlMode) ? controlMode : 'upper-body',
      score: report?.score,
      durationSec: report?.durationSec,
    };
    profile.recentSessions.unshift(session);
    profile.recentSessions = profile.recentSessions.slice(0, 8);
    profile.preferredTheme = session.theme;
    profile.preferredControlMode = session.controlMode;
    profile.completedPlans += 1;
    return this.save(profile);
  }
}

export function createAgentPlan({ status, growth, profile, sessionProfile, safetyConstraints, game, controlMode: selectedControlMode } = {}) {
  const safeProfile = normalizeAgentProfile(profile);
  const statusKey = status?.key || status?.id || '';
  const tired = /tired|fatigue|疲|低落/.test(`${statusKey}${status?.label || ''}`);
  const limitedLower = safetyConstraints?.lowerRisk || safeProfile.comfort.limitedLowerBody || /腿|膝|lower/.test(`${statusKey}${status?.label || ''}`);
  const avoidHigh = safetyConstraints?.cautious || tired || safeProfile.comfort.avoidHighIntensity;
  const historyTheme = sessionProfile?.personalization === false ? null : safeProfile.preferredTheme;
  const historyControl = sessionProfile?.personalization === false ? null : safeProfile.preferredControlMode;
  const fixedTheme = THEMES.includes(game?.engineTheme) ? game.engineTheme : null;
  const fixedControl = CONTROLS.includes(selectedControlMode) ? selectedControlMode : null;
  const theme = fixedTheme || (limitedLower ? 'fantasy' : (historyTheme || (growth?.chapters?.city <= growth?.chapters?.fantasy ? 'city' : 'fantasy')));
  const controlMode = fixedControl || safetyConstraints?.requiredControlMode || (limitedLower ? 'gesture' : (avoidHigh ? 'upper-body' : historyControl || 'full-body'));
  const requestedDuration = Math.max(180, Math.min(600, Number(sessionProfile?.durationMin || 5) * 60));
  const durationSec = Math.min(tired ? 180 : (avoidHigh ? 300 : requestedDuration), safetyConstraints?.maximumDurationSec || 600);
  return {
    theme,
    controlMode,
    durationSec,
    intensity: avoidHigh ? '舒缓' : '适中',
    goals: limitedLower ? ['稳定手势', '舒适活动上肢'] : ['稳定转向', '保持动作节奏'],
    reasons: limitedLower ? ['当前更适合减少下肢负担'] : tired ? ['根据今天的状态降低动作强度'] : ['结合成长记录继续均衡训练'],
    safetyNotes: [...(safetyConstraints?.safetyNotes || []), ...(limitedLower ? ['采用坐姿或稳定站姿', '感到不适立即停止'] : ['保持完整入镜', '动作只做到舒适幅度'])].slice(0, 4),
  };
}

function extractJson(content) {
  const text = String(content || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = text.indexOf('{'); const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI 未返回结构化结果');
  return JSON.parse(text.slice(start, end + 1));
}

export class PoseVerseAgent {
  constructor({ profileStore = new AgentProfileStore(), onMessage = null, bridge = globalThis.poseVerseAI } = {}) {
    this.profileStore = profileStore;
    this.onMessage = onMessage;
    this.bridge = bridge;
    this.decisionSession = new TrainingDecisionSession();
    this.reset();
  }
  async getAIStatus() {
    if (!this.bridge?.getStatus) return { configured: false, unavailable: true };
    try { return await this.bridge.getStatus(); } catch { return { configured: false, unavailable: true }; }
  }
  async listAIModels(settings = {}) {
    if (this.bridge?.listModels) {
      const result = await this.bridge.listModels(settings);
      if (!result?.ok) throw new Error(result?.message || '获取模型列表失败');
      return result.models || [];
    }

    const apiKey = String(settings.apiKey || '').trim();
    const baseUrl = String(settings.baseUrl || '').trim().replace(/\/$/, '');
    if (!apiKey) throw new Error('请先填写 API Key');
    if (!/^https?:\/\//i.test(baseUrl)) throw new Error('请填写有效的 API 地址');

    const endpoint = /\/v1$/i.test(baseUrl) ? `${baseUrl}/models` : `${baseUrl}/v1/models`;
    let response;
    try {
      response = await fetch(endpoint, { headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' } });
    } catch {
      throw new Error('无法连接模型服务，请检查 API 地址或服务端 CORS 设置');
    }
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.error?.message || detail?.message || `获取模型列表失败（HTTP ${response.status}）`);
    }
    const payload = await response.json();
    const models = (Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.models) ? payload.models : [])
      .map((item) => typeof item === 'string' ? item : item?.id)
      .filter(Boolean);
    if (!models.length) throw new Error('服务端未返回可用模型');
    return [...new Set(models)].sort();
  }
  async configureAI(settings) {
    if (!this.bridge?.configure || !this.bridge?.chat) throw new Error('当前运行环境不支持安全 AI 连接');
    await this.bridge.configure(settings);
    const result = await this.bridge.chat({ messages: [
      { role: 'system', content: '你是连接测试助手，只回复：连接成功' },
      { role: 'user', content: '测试连接' },
    ] });
    if (!result?.ok) throw new Error(result?.message || '连接测试失败');
    return result;
  }
  async createAIPlan(context = {}) {
    const fallback = createAgentPlan(context);
    if (!this.bridge?.chat) {
      const decision = this.decisionSession.decidePlan({ candidate: fallback, fallback, constraints: context.safetyConstraints, source: 'local' });
      return { plan: decision.plan, source: 'local', decision };
    }
    const safeContext = {
      status: context.status ? { key: context.status.key, label: context.status.label } : null,
      customStatus: cleanText(context.customStatus, 240),
      selectedGame: context.game ? {
        id: cleanText(context.game.id, 40),
        name: cleanText(context.game.name, 40),
        mission: cleanText(context.game.mission, 180),
        engineTheme: THEMES.includes(context.game.engineTheme) ? context.game.engineTheme : fallback.theme,
      } : null,
      selectedControlMode: cleanText(context.controlMode, 24),
      requiredActions: (Array.isArray(context.actions) ? context.actions : []).slice(0, 8).map((item) => ({
        title: cleanText(item?.title, 60),
        detail: cleanText(item?.detail, 160),
      })),
      growth: context.growth ? { vitality: context.growth.vitality, streak: context.growth.streak, chapters: context.growth.chapters } : null,
      profile: context.sessionProfile?.personalization === false ? null : normalizeAgentProfile(context.profile),
      sessionProfile: context.sessionProfile || null,
      safetyConstraints: context.safetyConstraints || null,
    };
    const result = await this.bridge.chat({ json: true, maxTokens: 720, messages: [
      { role: 'system', content: '你是 PoseVerse Agent 赛前游玩建议模块。只输出 JSON，不诊断疾病。必须结合用户可选状态、自述、所选游戏任务、控制方式和该游戏真实动作给出建议。若 selectedGame 存在，theme 必须等于它的 engineTheme；若 selectedControlMode 存在，controlMode 必须保持该值，不得推荐当前游戏没有的动作。字段必须为 theme(city/fantasy/ninja), controlMode(upper-body/full-body/gesture/keyboard), durationSec(180-600), intensity(舒缓/适中), goals字符串数组, reasons字符串数组, safetyNotes字符串数组。疲惫、疼痛或下肢受限时不得推荐高强度，本地安全规则优先。' },
      { role: 'user', content: JSON.stringify(safeContext) },
    ] });
    if (!result?.ok) {
      const decision = this.decisionSession.decidePlan({ candidate: fallback, fallback, constraints: context.safetyConstraints, source: 'local' });
      return { plan: decision.plan, source: 'local', decision, error: result?.message };
    }
    try {
      const ai = extractJson(result.content);
      const lockedTheme = THEMES.includes(context.game?.engineTheme) ? context.game.engineTheme : null;
      const lockedControl = CONTROLS.includes(context.controlMode) ? context.controlMode : null;
      const plan = {
        theme: lockedTheme || (THEMES.includes(ai.theme) ? ai.theme : fallback.theme),
        controlMode: lockedControl || (CONTROLS.includes(ai.controlMode) ? ai.controlMode : fallback.controlMode),
        durationSec: Math.max(180, Math.min(600, Math.floor(Number(ai.durationSec) || fallback.durationSec))),
        intensity: ['舒缓', '适中'].includes(ai.intensity) ? ai.intensity : fallback.intensity,
        goals: Array.isArray(ai.goals) ? ai.goals.slice(0, 3).map((x) => cleanText(x)) : fallback.goals,
        reasons: Array.isArray(ai.reasons) ? ai.reasons.slice(0, 3).map((x) => cleanText(x)) : fallback.reasons,
        safetyNotes: Array.isArray(ai.safetyNotes) ? ai.safetyNotes.slice(0, 3).map((x) => cleanText(x)) : fallback.safetyNotes,
      };
      const decision = this.decisionSession.decidePlan({ candidate: plan, fallback, constraints: context.safetyConstraints, source: 'ai' });
      return { plan: decision.plan, source: 'ai', model: result.model, decision };
    } catch (error) {
      const decision = this.decisionSession.decidePlan({ candidate: fallback, fallback, constraints: context.safetyConstraints, source: 'local' });
      return { plan: decision.plan, source: 'local', decision, error: error.message };
    }
  }
  async createAIReview(report, growth) {
    if (!this.bridge?.chat) return null;
    const context = { theme: report?.theme, score: report?.score, durationSec: report?.durationSec, metrics: report?.metrics, growth: growth ? { earned: growth.earned, stage: growth.stage } : null };
    const result = await this.bridge.chat({ messages: [
      { role: 'system', content: '你是 PoseVerse Agent 训练复盘模块。根据结构化数据输出两到三句简洁中文：先肯定，再给一个可执行改进建议。禁止医疗诊断，禁止夸大效果。只输出纯文本。' },
      { role: 'user', content: JSON.stringify(context) },
    ] });
    return result?.ok ? cleanText(result.content, 260) : null;
  }
  async analyzeTrainingReport(context = {}) {
    if (!this.bridge?.chat) return { source: 'local', analysis: null, error: 'AI bridge unavailable' };
    const safeContext = buildTrainingAnalysisContext(context);
    const result = await this.bridge.chat({ json: true, maxTokens: 1000, messages: [
      {
        role: 'system',
        content: '你是 PoseVerse 体感游戏训练分析器。只输出单个 JSON 对象。必须根据遥测、当前游戏任务、控制方式、该游戏真实动作、赛前状态与自述进行评分，不得编造未提供的传感器数据。score 为 0-100 整数；grade 为 S/A/B/C/D；confidence 为 0-1；metrics 为 2-6 项且每项含 label、value、pct(0-100)；metaverseState 只能是 good/tired/rest；vitalityDelta 为 0-100；summary 为一句中文；advice 为 1-4 条可执行中文建议。若 safety.hardRestRequired 为 true，metaverseState 必须是 rest。禁止医疗诊断或夸大训练效果。',
      },
      { role: 'user', content: JSON.stringify(safeContext) },
    ] });
    if (!result?.ok) return { source: 'local', analysis: null, error: result?.message || 'AI request failed' };
    try {
      return {
        source: 'ai',
        model: cleanText(result.model, 120),
        provider: cleanText(result.provider, 80),
        analysis: normalizeTrainingAnalysis(extractJson(result.content), { safetyEvidence: context.safetyEvidence }),
      };
    } catch (error) {
      return { source: 'local', analysis: null, error: error?.message || 'AI analysis invalid' };
    }
  }
  startDecisionSession() { this.decisionSession.reset(); return this.decisionSession.sessionId; }
  decideRuntime(event) { return this.decisionSession.decideRuntime(event); }
  getDecisionEvidence() { return this.decisionSession.evidence(); }
  reset() { this.lastMessage = ''; this.lastShownAt = -Infinity; this.pending = null; }
  homeMessage(growth) {
    const profile = this.profileStore.load();
    if (!profile.recentSessions.length) return '欢迎进入元境。告诉我今天的状态，我会为你生成安全、舒适的训练建议。';
    const last = profile.recentSessions[0];
    return `已完成 ${profile.completedPlans} 次训练。上次${last.theme === 'city' ? '城市赛车' : last.theme === 'fantasy' ? '奇幻闯关' : '忍者对决'}得分 ${last.score}，今天建议从 ${growth?.streak || 0} 天连续成长继续。`;
  }
  evaluate(snapshot, now = performance.now()) {
    const pose = snapshot?.pose || {};
    let candidate = null;
    if (!pose.tracking) candidate = {
      priority: 100,
      message: pose.warning || (snapshot?.controlMode === 'gesture'
        ? '暂时没有识别到手掌，请将一只完整手掌放回画面中央。'
        : '暂时没有识别到身体，请回到画面中央。'),
    };
    else if (pose.framingStatus && pose.framingStatus !== 'ready') candidate = { priority: 90, message: pose.framingMessage || pose.warning || '请调整站位，确保动作部位完整入镜。' };
    else if (!pose.steppingAvailable && snapshot?.controlMode === 'full-body') candidate = { priority: 80, message: '双膝暂未完整入镜，踏步已安全暂停。' };
    else if (Math.abs(pose.steer || 0) > 0.75) candidate = { priority: 40, message: '转向已经足够，回到中间后再切换方向。' };
    else if ((pose.stepRate || 0) > 0 && (pose.stepRate || 0) < 0.8) candidate = { priority: 30, message: '左右膝继续交替，保持轻柔稳定的节奏。' };
    else if (pose.handsRaised) candidate = { priority: 25, message: '双手保持稳定，能量正在响应。' };
    if (!candidate || candidate.message === this.lastMessage || now - this.lastShownAt < (candidate.priority >= 80 ? 1200 : 4500)) return null;
    this.lastMessage = candidate.message;
    this.lastShownAt = now;
    this.onMessage?.(candidate);
    return candidate;
  }
  record(report, controlMode) { return this.profileStore.record(report, controlMode); }
}
