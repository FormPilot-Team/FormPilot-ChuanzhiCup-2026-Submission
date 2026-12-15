// 入口：串联界面流程、初始化姿态识别、3D 场景与游戏
import { PoseTracker } from './pose.js?v=20260814-resilient-hand-init-1';
import { PoseInputAdapter } from './pose-input-adapter.js';
import { KeyboardRacingInput } from './keyboard-racing-input.js';
import { RacingInputRouter } from './racing-input-router.js';
import { AudioManager } from './audio.js';
import { UI } from './ui.js';
import { whenPoseDebugEnabled } from './debug-pose-mode.js';
import { shouldTogglePauseForEvent } from './game-pause-state.js';
import { MetaverseGrowthStore } from './metaverse-growth.js';
import { MetaverseIslandView } from './metaverse-island.js';
import { createAgentPlan, PoseVerseAgent } from './poseverse-agent.js';
import { AgentSessionProfileStore, deriveSafetyConstraints } from './agent-session-profile.js';
import { mergePoseQualityIntoReport } from './pose-quality.js';
import { bindHomeDashboard } from './dashboard-home.js';
import { bindDashboardPages } from './dashboard-pages.js?v=20260813-true-fullscreen-1';
import { DashboardRobotView } from './dashboard-robot.js';
import { mapSessionStatusToMetaverseState, MetaverseStateStore, profileForMetaverseState, stateAfterTraining } from './metaverse-state.js';
import { MODES } from './config.js';
import {
  deriveCustomStatusSafety,
  getAgentDisplayName,
  getGameActions,
  getGameProfile,
} from './preflight-content.js?v=20260814-smart-status-1';
import { PreflightController } from './preflight-controller.js?v=20260817-camera-release-1';
import {
  applyTrainingAnalysis,
  resolveTrainingMetaverseState,
} from './training-analysis.js';
import {
  createGestureRecognitionIndicator,
  shouldSuppressGestureTrackingTakeover,
} from './gesture-recognition-indicator.js?v=20260813-basic-palm-lanes-1';
import { getRacingSceneProfile, normalizeRacingSceneMode } from './racing-scene-mode.js';

const islandRace = window.island?.launch?.gameId === 'racing' ? window.island : null;
const sceneCanvas = document.getElementById('scene-canvas');
const hudCanvas = document.getElementById('game-canvas');
const video = document.getElementById('input-video');
const pip = document.getElementById('pip');
const gestureMeter = document.getElementById('gesture-recognition-meter');
const gesturePercent = document.getElementById('gesture-recognition-percent');
const gestureFill = document.getElementById('gesture-recognition-fill');
const gestureLabel = document.getElementById('gesture-recognition-label');
const gestureDetail = document.getElementById('gesture-recognition-detail');

let lastGameControlSnapshot = null;
function renderGestureRecognition(snapshot = {}) {
  const view = createGestureRecognitionIndicator(snapshot);
  if (gestureMeter) gestureMeter.dataset.tone = view.tone;
  if (gesturePercent) gesturePercent.textContent = `${view.percent}%`;
  if (gestureFill) gestureFill.style.width = `${view.percent}%`;
  if (gestureLabel) gestureLabel.textContent = view.label;
  if (gestureDetail) gestureDetail.textContent = view.detail;
}
function setGestureRecognitionVisible(visible) {
  if (gestureMeter) gestureMeter.hidden = !visible;
  if (!visible) {
    lastGameControlSnapshot = null;
    renderGestureRecognition({ tracking: false });
  }
}

const ui = new UI();
const audio = new AudioManager();
const pose = new PoseTracker();
const growthStore = new MetaverseGrowthStore();
const sessionProfileStore = new AgentSessionProfileStore();
let sessionProfile = sessionProfileStore.load();
let safetyConstraints = deriveSafetyConstraints(sessionProfile);
const metaverseStateStore = new MetaverseStateStore();
const publishMetaverseState = (key, source) => {
  const saved = metaverseStateStore.save({ key, source });
  const profile = profileForMetaverseState(saved.key);
  islandView?.setVisualState(profile.key);
  window.dispatchEvent(new CustomEvent('poseverse:home-state', { detail: { ...profile, source } }));
  return profile;
};
const islandCanvas = document.getElementById('home-island-canvas');
const islandView = !islandRace && islandCanvas ? new MetaverseIslandView(islandCanvas) : null;
islandView?.setGrowth(growthStore.load());
islandView?.setVisualState(metaverseStateStore.load().key);
islandView?.start();
const robotCanvas = document.getElementById('home-agent-canvas');
const robotFallback = document.querySelector('.companion-robot-fallback');
const robotView = !islandRace && robotCanvas ? new DashboardRobotView(robotCanvas, robotFallback) : null;
robotView?.start();
const poseInput = new PoseInputAdapter(pose);
const keyboardInput = new KeyboardRacingInput();
const racingInput = new RacingInputRouter({ pose: poseInput, keyboard: keyboardInput }, 'pose');
const agentBubble = document.getElementById('agent-game-bubble');
let agentBubbleTimer = null;
const agent = new PoseVerseAgent({
  onMessage: ({ message }) => {
    const text = document.getElementById('agent-game-message');
    if (text) text.textContent = message;
    if (agentBubble) agentBubble.hidden = false;
    clearTimeout(agentBubbleTimer);
    agentBubbleTimer = setTimeout(() => { if (agentBubble) agentBubble.hidden = true; }, 3400);
  },
});
const homeAgentMessage = document.getElementById('agent-home-message');
if (homeAgentMessage) homeAgentMessage.textContent = agent.homeMessage(growthStore.load());
const agentStatus = document.getElementById('agent-status');
const agentSettingsButton = document.getElementById('btn-agent-settings');
const agentDialog = document.getElementById('agent-settings-dialog');
let preflight = null;
let preflightCaptureRelease = Promise.resolve();
async function refreshAgentStatus() {
  const status = await agent.getAIStatus();
  const displayName = getAgentDisplayName(status);
  selected.agentModelLabel = displayName;
  ui.setAgentModelLabel(displayName, status.configured === true);
  preflight?.setAgentSource(displayName);
  if (agentStatus) agentStatus.textContent = status.configured ? `真实 AI · ${displayName}` : '本地安全模式';
  const activeModel = document.getElementById('agent-active-model');
  if (activeModel) activeModel.textContent = status.configured
    ? `${status.provider || 'AI 服务'} · ${displayName}`
    : `${status.provider || 'SiliconFlow'} · 等待安全密钥`;
  if (agentSettingsButton) {
    agentSettingsButton.textContent = status.configured ? `${displayName} · 管理` : '连接 AI 服务';
    agentSettingsButton.classList.toggle('connected', status.configured === true);
  }
  return status;
}
async function loadAgentModels() {
  const feedback = document.getElementById('agent-settings-feedback');
  const button = document.getElementById('btn-agent-models');
  const select = document.getElementById('agent-model');
  if (feedback) { feedback.textContent = '正在请求服务端可用模型…'; feedback.classList.remove('error'); }
  if (button) button.disabled = true;
  try {
    const models = await agent.listAIModels({ apiKey: document.getElementById('agent-api-key')?.value, baseUrl: document.getElementById('agent-base-url')?.value });
    const status = await agent.getAIStatus();
    if (select) {
      select.innerHTML = '';
      models.forEach((model) => { const option = document.createElement('option'); option.value = model; option.textContent = model; select.appendChild(option); });
      select.value = models.includes(status.model) ? status.model : models[0];
    }
    if (feedback) feedback.textContent = `已获取 ${models.length} 个可用模型，请选择后保存。`;
  } catch (error) {
    if (feedback) { feedback.textContent = error?.message || '获取模型列表失败'; feedback.classList.add('error'); }
  } finally { if (button) button.disabled = false; }
}
agentSettingsButton?.addEventListener('click', async () => {
  agentDialog?.showModal();
  const status = await refreshAgentStatus();
  const baseUrl = document.getElementById('agent-base-url');
  const select = document.getElementById('agent-model');
  if (baseUrl && status.baseUrl) baseUrl.value = status.baseUrl;
  if (select && status.model) {
    if (![...select.options].some((option) => option.value === status.model)) select.add(new Option(status.model, status.model));
    select.value = status.model;
  }
  if (status.configured) void loadAgentModels();
});
document.getElementById('btn-agent-models')?.addEventListener('click', loadAgentModels);
document.getElementById('agent-settings-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const feedback = document.getElementById('agent-settings-feedback');
  const save = document.getElementById('btn-agent-save');
  if (feedback) { feedback.textContent = '正在加密保存并连接所选 AI 模型…'; feedback.classList.remove('error'); }
  if (save) save.disabled = true;
  try {
    const result = await agent.configureAI({
      apiKey: document.getElementById('agent-api-key')?.value,
      baseUrl: document.getElementById('agent-base-url')?.value,
      model: document.getElementById('agent-model')?.value,
    });
    if (feedback) feedback.textContent = `连接成功，当前实际模型：${result.model || document.getElementById('agent-model')?.value || '服务端默认模型'}。`;
    const keyInput = document.getElementById('agent-api-key');
    if (keyInput) keyInput.value = '';
    await refreshAgentStatus();
    setTimeout(() => agentDialog?.close(), 700);
  } catch (error) {
    if (feedback) { feedback.textContent = error?.message || '连接失败'; feedback.classList.add('error'); }
  } finally { if (save) save.disabled = false; }
});
function readSessionProfileForm() {
  sessionProfile = sessionProfileStore.save({
    goal: document.getElementById('session-goal')?.value,
    durationMin: Number(document.getElementById('session-duration')?.value),
    discomfort: document.getElementById('session-discomfort')?.value,
    riskTags: [...document.querySelectorAll('[name="risk-tag"]:checked')].map((input) => input.value),
    personalization: document.getElementById('session-personalization')?.checked !== false,
  });
  safetyConstraints = deriveSafetyConstraints(sessionProfile);
  const summary = document.getElementById('session-safety-summary');
  if (summary) summary.textContent = safetyConstraints.safetyNotes.length ? `安全约束：${safetyConstraints.safetyNotes.join('；')}` : `计划范围：${sessionProfile.durationMin} 分钟 · 安全规则正常启用`;
  return sessionProfile;
}
function hydrateSessionProfileForm() {
  const set = (id, value) => { const element = document.getElementById(id); if (element) element.value = String(value); };
  set('session-goal', sessionProfile.goal); set('session-duration', sessionProfile.durationMin); set('session-discomfort', sessionProfile.discomfort);
  document.querySelectorAll('[name="risk-tag"]').forEach((input) => { input.checked = sessionProfile.riskTags.includes(input.value); });
  const memory = document.getElementById('session-personalization'); if (memory) memory.checked = sessionProfile.personalization;
  readSessionProfileForm();
}
hydrateSessionProfileForm();
document.getElementById('session-profile-form')?.addEventListener('change', readSessionProfileForm);
let validationToolsPromise = null;

function initializeValidationTools() {
  if (validationToolsPromise) return validationToolsPromise;
  validationToolsPromise = whenPoseDebugEnabled(window.location.search, async () => {
    const { PoseValidationPanel } = await import('./pose-validation-panel.js');
    const panel = new PoseValidationPanel({
      poseTracker: pose,
      racingInput,
      videoElement: video,
      sceneProvider: () => game?.scene || null,
    });
    // 仅调试模式暴露，便于验收脚本读取与切换输入，不进入正式业务路径。
    window.__poseValidation = { pose, poseInput, keyboardInput, router: racingInput, panel };
    return window.__poseValidation;
  }) || Promise.resolve(null);
  return validationToolsPromise;
}

const selected = {
  status: null,
  customStatus: '',
  mode: null,
  gameProfile: getGameProfile(sessionStorage.getItem('poseverse-selected-game')),
  interactionMode: null,
  explored: false,
  controlMode: 'upper-body',
  controlModeChosen: false,
  weather: 'dynamic',
  racingSceneMode: normalizeRacingSceneMode(sessionStorage.getItem('poseverse-racing-scene-mode')),
  agentModelLabel: '本地安全规则',
};
let game = null;
let GameClass = null;
let gameLoadPromise = null;
let pauseActionTail = Promise.resolve();
const pendingPauseActions = new Map();

async function loadGameClass() {
  if (GameClass) return GameClass;
  if (!gameLoadPromise) {
    gameLoadPromise = import('./game.js?v=20260813-basic-palm-lanes-1').then(({ Game }) => {
      GameClass = Game;
      return GameClass;
    });
  }
  return gameLoadPromise;
}

async function ensureGame() {
  if (!game) {
    const [Game] = await Promise.all([loadGameClass(), initializeValidationTools()]);
    game = new Game({ sceneCanvas, hudCanvas, pose, poseInput: racingInput, audio, video });
    if (new URLSearchParams(window.location.search).get('debugScene') === '1') {
      window.__racingDebug = { game, input: racingInput, keyboardInput };
    }
    if (window.__poseValidation) window.__poseValidation.game = game;
    game.onFinish = async (report) => {
      let finalReport = report;
      if (report.theme === 'city' && selected.controlMode !== 'keyboard') {
        const qualitySummary = pose.finishRacingQualitySession();
        const qualityReport = mergePoseQualityIntoReport(report, qualitySummary);
        const adaptiveMetrics = (report.metrics || []).filter((metric) => (
          metric.label === 'AI 体感难度' || metric.label === '进阶动作奖励'
        ));
        finalReport = {
          ...qualityReport,
          competitionMetrics: report.metrics,
          metrics: [...(qualityReport.metrics || []), ...adaptiveMetrics],
          advice: [
            ...(qualityReport.advice || []),
            ...(report.bodyDifficulty ? [
              `AI 最终保持${report.bodyDifficulty.label}档；进阶动作未影响基础驾驶。`,
            ] : []),
          ],
          bodyDifficulty: report.bodyDifficulty,
        };
      } else {
        pose.resetRacingQualitySession();
      }
      finalReport.agentDecisionEvidence = agent.getDecisionEvidence();
      pip.classList.remove('show');
      setGestureRecognitionVisible(false);
      ui.setGameControlsVisible(false);
      const discomfort = document.getElementById('btn-discomfort');
      if (discomfort) discomfort.hidden = true;
      clearTimeout(agentBubbleTimer);
      if (agentBubble) agentBubble.hidden = true;
      ui.show('loading');
      ui.setLoading('正在生成本次智能分析…', '模型将结合游戏任务、真实动作、赛前状态与本地遥测生成评分');
      if (islandRace && report.theme === 'city') {
        islandRace.finish({ score: report.score, durationMs: report.durationSec * 1000 });
        await racingInput.stop();
        ui.showReport({ ...finalReport, durationSec: Math.round(report.durationSec) });
        return;
      }
      const analysisResult = await agent.analyzeTrainingReport({
        report: finalReport,
        game: selected.gameProfile,
        controlMode: selected.controlMode,
        actions: getGameActions(selected.gameProfile, selected.controlMode),
        preGame: { status: selected.status, customStatus: selected.customStatus },
        history: agent.profileStore.load().recentSessions,
        safetyEvidence: finalReport.agentDecisionEvidence,
      }).catch((error) => ({ source: 'local', analysis: null, error: error?.message }));
      finalReport = applyTrainingAnalysis(finalReport, analysisResult);
      const growthResult = growthStore.record(finalReport);
      agent.record(finalReport, selected.controlMode);
      finalReport.growth = growthResult;
      islandView?.setGrowth(growthResult.growth);
      const localMetaverseState = stateAfterTraining(finalReport, metaverseStateStore.load().key);
      const nextMetaverseState = resolveTrainingMetaverseState(finalReport, localMetaverseState);
      publishMetaverseState(nextMetaverseState, finalReport.analysisSource === 'ai'
        ? `ai-analysis:${finalReport.analysisModel}` : 'local-training-result');
      ui.showReport(finalReport);
      const history = agent.profileStore.load().recentSessions;
      const historyList = document.getElementById('agent-history-list');
      if (historyList) historyList.textContent = history.length ? history.map((item) => `${item.date} · ${item.theme} · ${item.controlMode} · ${item.score} 分 · ${Math.round(item.durationSec / 60)} 分钟`).join('\n') : '暂无训练记录';
    };
    game.onPauseChange = (paused) => ui.showPause(paused);
    game.onSafetyEvent = ({ type, title, message }) => {
      if (shouldSuppressGestureTrackingTakeover({
        type,
        controlMode: selected.controlMode,
        snapshotMode: lastGameControlSnapshot?.mode,
      })) {
        renderGestureRecognition({ ...lastGameControlSnapshot, tracking: false });
        return;
      }
      const decisionType = type === 'adaptive-downgrade' ? 'repeated-failure' : type;
      const decision = agent.decideRuntime({ type: decisionType, message });
      if (type === 'adaptive-downgrade') {
        const bubble = document.getElementById('agent-game-bubble');
        const text = document.getElementById('agent-game-message');
        if (text) text.textContent = `${message}（规则 ${decision.ruleId}，AI 不可覆盖）`;
        if (bubble) bubble.hidden = false;
        clearTimeout(agentBubbleTimer);
        agentBubbleTimer = setTimeout(() => { if (bubble) bubble.hidden = true; }, 4500);
        return;
      }
      publishMetaverseState('rest', 'safety-event');
      const takeover = document.getElementById('safety-takeover');
      const heading = document.getElementById('safety-takeover-title');
      const detail = document.getElementById('safety-takeover-message');
      if (heading) heading.textContent = title;
      if (detail) detail.textContent = `${message}${decision.ruleId ? ` 执行规则：${decision.ruleId}；AI 不可覆盖。` : ''}`;
      if (takeover) takeover.hidden = false;
    };
    game.onAgentSnapshot = (snapshot) => agent.evaluate(snapshot);
    game.onControlSnapshot = (snapshot) => {
      lastGameControlSnapshot = snapshot;
      if (selected.controlMode === 'gesture' || snapshot?.mode === 'gesture') {
        renderGestureRecognition(snapshot);
      }
    };
  }
  return game;
}

async function startLoading() {
  if (!selected.controlModeChosen) {
    ui.show('control');
    return;
  }
  const keyboardMode = ['city', 'fantasy'].includes(selected.mode?.theme)
    && selected.controlMode === 'keyboard';
  const readyScreen = document.getElementById('screen-ready');
  const readyHeading = readyScreen?.querySelector('h2');
  const readySubtitle = readyScreen?.querySelector('.subtitle');
  const palmMode = selected.mode?.theme === 'city' && selected.controlMode === 'gesture';
  if (readyHeading) readyHeading.textContent = keyboardMode ? '键盘测试已准备' : '准备好了！';
  if (readySubtitle) readySubtitle.textContent = keyboardMode
    ? '无需站立或开启摄像头；点击开始后即可使用键盘完整测试关卡。'
    : palmMode
      ? '先张手稳定定中；向左移动向左变道，向右移动向右变道；同方向再次移动可连续变道；握拳刹车。'
      : '站好，让身体出现在画面里。深呼吸，我们开始吧～';
  const racingSetup = document.getElementById('racing-ready-setup');
  if (racingSetup) racingSetup.hidden = selected.mode?.theme !== 'city';
  const racingProfile = getRacingSceneProfile(selected.racingSceneMode);
  const racingSceneCopy = document.getElementById('racing-scene-description');
  if (racingSceneCopy) racingSceneCopy.textContent = racingProfile.description;
  const racingSceneSelect = document.getElementById('racing-scene-mode-select');
  if (racingSceneSelect) racingSceneSelect.value = racingProfile.id;
  const controlSummary = document.getElementById('racing-control-summary');
  if (controlSummary) controlSummary.textContent = keyboardMode
    ? '键盘：3 秒倒计时 · W/S 油门刹车 · A/D 连续转向 · 自动换挡 · 右上角实时小地图'
    : palmMode
      ? 'Palm Racer：Hand Landmarker Full · 30Hz 追踪 · 左右移动换道 · 同方向可连续换道 · 90ms 轨迹预测 · AI 共享控制'
      : '体感：3 秒倒计时与自动换挡；AI 自动切换三档动作，右上角小地图持续显示车辆位置';
  racingInput.select(keyboardMode ? 'keyboard' : 'pose');
  if (keyboardMode) {
    ui.show('ready');
    return;
  }
  ui.show('loading');
  ui.setLoading(
    palmMode ? '正在准备摄像头与手掌识别…' : '正在准备摄像头与姿态识别…',
    '首次加载模型可能需要几秒，请允许摄像头权限',
  );
  try {
    if (!pose.ready) await pose.init(video);
    ui.show('ready');
  } catch (e) {
    console.error(e);
    ui.showError('启动失败：' + (e && e.message ? e.message : e) +
      '\n请允许摄像头权限，使用 localhost 或 HTTPS 访问，并检查本地识别组件是否齐全。');
  }
}

async function startGame() {
  ui.show('loading');
  ui.setLoading('正在加载主题游戏…', '正在准备 3D 场景与关卡，请稍等');
  try {
    await preflightCaptureRelease.catch(() => {});
    const activeGame = await ensureGame();
    const keyboardMode = ['city', 'fantasy'].includes(selected.mode?.theme)
      && selected.controlMode === 'keyboard';
    const islandBody = islandRace && ['upper-body', 'full-body'].includes(selected.controlMode);
    if (selected.mode?.theme === 'city') {
      const racingProfile = getRacingSceneProfile(selected.racingSceneMode);
      activeGame.scene.setRacingSceneMode?.(racingProfile.id);
      ui.setLoading(racingProfile.loadingTitle, racingProfile.loadingDetail);
      await activeGame.scene.prepareRacingScene?.(racingProfile.id);
      // Warm the city shaders before reacquiring the camera after calibration.
      if (islandBody) {
        activeGame.scene.setTheme('city');
        activeGame.scene.render();
      }
    }
    racingInput.select(keyboardMode ? 'keyboard' : 'pose');
    if (!keyboardMode) {
      pose.setRacingControlMode(selected.controlMode);
      if (!pose.ready) {
        ui.setLoading('正在重新启用摄像头…', '摄像头只会在动作测试和游戏进行时开启');
        await pose.init(video);
      }
      await pose.ensureRacingControlModeReady?.();
    }
    await racingInput.resume();
    if (islandBody) {
      ui.setLoading('正在确认体感输入…', '请保持头肩清晰入镜');
      const deadline = performance.now() + 10000;
      while (!pose.getRacingControls().tracking) {
        if (pose.lastError || performance.now() >= deadline) {
          const error = pose.lastError || new Error('未识别到身体，请调整位置后再试。');
          await racingInput.stop();
          throw error;
        }
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    }
    if (selected.mode?.theme === 'city' && !keyboardMode) pose.startRacingQualitySession();
    else pose.resetRacingQualitySession();
    ui.hideAll();
    document.activeElement?.blur?.();
    pip.classList.toggle('show', !keyboardMode);
    setGestureRecognitionVisible(selected.controlMode === 'gesture');
    audio.init();
    islandRace?.begin();
    activeGame.start({
      status: selected.status,
      mode: selected.mode,
      durationSec: selected.agentPlan?.durationSec,
      controlMode: selected.controlMode,
      weather: selected.weather,
      racingSceneMode: selected.racingSceneMode,
      bodyDifficultyPolicy: {
        cautious: safetyConstraints.cautious,
        lowerRisk: safetyConstraints.lowerRisk,
        maxLevel: safetyConstraints.cautious || safetyConstraints.lowerRisk ? 'simple' : 'super-hard',
      },
    });
    const weatherButton = document.getElementById('weather-cycle-button');
    if (weatherButton) {
      const labels = { dynamic: '动态', clear: '晴夜', overcast: '阴天', rain: '暴雨', fog: '浓雾' };
      weatherButton.dataset.racing = String(selected.mode?.theme === 'city');
      weatherButton.textContent = `天气：${labels[selected.weather] || '动态'}`;
    }
    ui.setGameControlsVisible(true);
    const discomfort = document.getElementById('btn-discomfort');
    if (discomfort) discomfort.hidden = false;
  } catch (e) {
    console.error(e);
    pip.classList.remove('show');
    setGestureRecognitionVisible(false);
    ui.show('loading');
    ui.showError('游戏启动失败：' + (e && e.message ? e.message : e) +
      (islandRace ? '\n请检查本地游戏资源和摄像头权限。' : '\n请检查网络是否能访问 Three.js / VRM CDN，或重新启动应用后再试。'));
  }
}

async function goHome() {
  if (game) game.stop();
  try {
    await racingInput.stop();
  } catch (error) {
    console.error('释放姿态输入失败', error);
  } finally {
    pip.classList.remove('show');
    setGestureRecognitionVisible(false);
    ui.setGameControlsVisible(false);
    const discomfort = document.getElementById('btn-discomfort');
    if (discomfort) discomfort.hidden = true;
    clearTimeout(agentBubbleTimer);
    if (agentBubble) agentBubble.hidden = true;
    const takeover = document.getElementById('safety-takeover');
    if (takeover) takeover.hidden = true;
    if (islandRace) return islandRace.back();
    ui.show('title');
    window.__appInitialized = true;
    window.__appLastScreen = 'title';
  }
}

function runPauseAction(key, action) {
  if (pendingPauseActions.has(key)) return pendingPauseActions.get(key);
  const task = pauseActionTail.catch(() => {}).then(action).catch((error) => {
    console.error('暂停操作失败', error);
  }).finally(() => { pendingPauseActions.delete(key); });
  pendingPauseActions.set(key, task);
  pauseActionTail = task;
  return task;
}

function togglePause() {
  if (!game?.running) return Promise.resolve(false);
  return runPauseAction('toggle', () => game.paused ? game.resume() : game.pause());
}

function modeForGameProfile(profile) {
  const baseMode = MODES.find((mode) => mode.theme === profile.engineTheme) || MODES[0];
  return { ...baseMode, key: profile.id, label: profile.name, intro: profile.mission };
}

function applyPreflightSelection(selection) {
  selected.gameProfile = selection.game;
  selected.mode = modeForGameProfile(selection.game);
  selected.controlMode = selection.controlMode;
  selected.status = selection.status || null;
  selected.customStatus = String(selection.customStatus || '');
  selected.racingSceneMode = normalizeRacingSceneMode(selection.racingSceneMode || selected.racingSceneMode);
  sessionStorage.setItem('poseverse-racing-scene-mode', selected.racingSceneMode);
  selected.controlModeChosen = true;
  selected.interactionMode = selection.controlMode === 'keyboard' ? 'keyboard' : 'tabletop';
  selected.weather = 'dynamic';
  if (selection.controlMode !== 'keyboard') pose.setRacingControlMode(selection.controlMode);
}

function constraintsForCustomStatus(customStatus) {
  const customSafety = deriveCustomStatusSafety(customStatus);
  return {
    ...safetyConstraints,
    cautious: safetyConstraints.cautious || customSafety.cautious,
    maximumIntensity: customSafety.cautious ? '舒缓' : safetyConstraints.maximumIntensity,
    maximumDurationSec: customSafety.cautious
      ? Math.min(180, safetyConstraints.maximumDurationSec || 600)
      : safetyConstraints.maximumDurationSec,
    safetyNotes: [...new Set([
      ...(safetyConstraints.safetyNotes || []),
      ...(customSafety.note ? [customSafety.note] : []),
    ])],
    customStatusHardStop: customSafety.hardStop,
  };
}

function validatePreflightStatus(status) {
  readSessionProfileForm();
  if (status && safetyConstraints.forbiddenStatuses.includes(status.key)) {
    return { ok: false, message: '安全守护：当前信息不适合挑战强度，请选择舒缓或日常状态。' };
  }
  return { ok: true };
}

let planRequestSequence = 0;
function createPlanForSelection(selection = {}, { showLegacyMode = false } = {}) {
  readSessionProfileForm();
  const requestSequence = ++planRequestSequence;
  const gameProfile = selection.game || selected.gameProfile || getGameProfile();
  const controlMode = selection.controlMode || selected.controlMode || gameProfile.controls[0];
  const status = selection.status || null;
  const customStatus = String(selection.customStatus || '');
  const contextConstraints = constraintsForCustomStatus(customStatus);
  selected.status = status;
  selected.customStatus = customStatus;
  selected.gameProfile = gameProfile;
  if (status) publishMetaverseState(mapSessionStatusToMetaverseState(status.key, sessionProfile), 'assessment');
  if (contextConstraints.customStatusHardStop) publishMetaverseState('rest', 'custom-status-safety');
  agent.startDecisionSession();
  const context = {
    status,
    customStatus,
    game: gameProfile,
    controlMode,
    actions: getGameActions(gameProfile, controlMode),
    growth: growthStore.load(),
    profile: agent.profileStore.load(),
    sessionProfile,
    safetyConstraints: contextConstraints,
  };
  selected.agentPlan = createAgentPlan(context);
  preflight?.setPlan(selected.agentPlan, '本地安全规则');
  if (showLegacyMode) {
    selected.controlMode = selected.agentPlan.controlMode;
    ui.show('mode');
    ui.renderAgentPlan(selected.agentPlan, { source: 'local', loading: true, modelLabel: selected.agentModelLabel });
  }
  if (islandRace) return;
  const home = document.getElementById('agent-home-message');
  if (home) home.textContent = 'PoseVerse Agent 已完成本地安全校验，正在生成个性化编排…';
  const requestStartedAt = performance.now();
  void agent.createAIPlan(context).then((result) => {
    if (requestSequence !== planRequestSequence) return;
    selected.agentPlan = result.plan;
    const sourceLabel = result.source === 'ai' ? (result.model || selected.agentModelLabel) : '本地安全规则';
    if (result.source === 'ai' && result.model) selected.agentModelLabel = result.model;
    preflight?.setPlan(result.plan, sourceLabel);
    if (showLegacyMode) {
      selected.controlMode = result.plan.controlMode;
      ui.renderAgentPlan(result.plan, { source: result.source, elapsedMs: performance.now() - requestStartedAt, modelLabel: selected.agentModelLabel });
    }
    if (home) home.textContent = `${sourceLabel}建议：${result.plan.intensity}训练 ${Math.round(result.plan.durationSec / 60)} 分钟；${result.plan.reasons.join('，')}。安全提示：${result.plan.safetyNotes.join('，')}。`;
  }).catch(() => {
    if (requestSequence !== planRequestSequence) return;
    preflight?.setPlan(selected.agentPlan, '本地安全规则');
    if (showLegacyMode) ui.renderAgentPlan(selected.agentPlan, { source: 'local', elapsedMs: performance.now() - requestStartedAt, modelLabel: selected.agentModelLabel });
  });
  return { ok: true };
}

function createPlanForStatus(status, { showLegacyMode = false } = {}) {
  const validation = validatePreflightStatus(status);
  if (!validation.ok) return validation;
  createPlanForSelection({
    status,
    customStatus: selected.customStatus,
    game: selected.gameProfile,
    controlMode: selected.controlMode,
  }, { showLegacyMode });
  return { ok: true };
}

async function preparePreflight(selection) {
  applyPreflightSelection(selection);
  if (selection.controlMode === 'keyboard') {
    racingInput.select('keyboard');
    return { keyboard: true };
  }
  racingInput.select('pose');
  if (new URLSearchParams(window.location.search).get('preflightDemo') === '1') return { demo: true };
  if (!pose.ready) await pose.init(video);
  else await pose.resume?.();
  await pose.ensureRacingControlModeReady?.();
  const initialControls = pose.getRacingControls?.() || {};
  if (selection.controlMode === 'gesture' && initialControls.handsAvailable !== true) {
    throw new Error('本地 Hand Landmarker Full 未能加载，请重新进入本页');
  }
  return {
    stream: video.srcObject,
    getFrame: () => ({
      landmarks: pose.getImage?.(),
      controls: pose.getRacingControls?.(),
    }),
  };
}

async function cancelPreflightCapture() {
  preflightCaptureRelease = Promise.resolve(racingInput.stop());
  await preflightCaptureRelease;
}

function launchPreflight(selection) {
  applyPreflightSelection(selection);
  if (selection.game.launchKind === 'holo-archery') {
    const target = new URL('games/holo-archery/index.html', window.location.href);
    target.searchParams.set('source', 'poseverse');
    target.searchParams.set('control', selection.controlMode === 'keyboard' ? 'keyboard' : 'pose');
    window.location.assign(target);
    return;
  }
  if (selection.game.launchKind === 'boxing') {
    const demo = new URLSearchParams(window.location.search).get('preflightDemo') === '1';
    ui.show('title');
    window.dispatchEvent(new CustomEvent('poseverse:launch-boxing', {
      detail: { controlMode: selection.controlMode, demo },
    }));
    return;
  }
  void startGame();
}

function init() {
  void initializeValidationTools().catch((error) => console.error('姿态验收工具初始化失败', error));
  preflight = new PreflightController({
    onStatus: validatePreflightStatus,
    onSelectionChange: (selection) => createPlanForSelection(selection),
    onPrepare: preparePreflight,
    onCancel: cancelPreflightCapture,
    onLaunch: launchPreflight,
    onExit: () => islandRace ? islandRace.back() : ui.show('title'),
  });
  if (new URLSearchParams(window.location.search).get('preflightDemo') === '1') {
    window.__preflightDebug = preflight;
  }
  if (!islandRace) void refreshAgentStatus();
  const goStatus = () => {
    try { audio.init(); } catch (_) {}
    const requestedGame = islandRace ? 'city-racing' : sessionStorage.getItem('poseverse-selected-game') || sessionStorage.getItem('poseverse-preferred-chapter');
    preflight.show({ gameId: requestedGame, agentSource: selected.agentModelLabel });
    ui.show('preflight');
    window.__appLastScreen = 'preflight';
  };
  window.__startStatus = goStatus;
  ui.bindTitle(goStatus);
  if (!islandRace) {
    bindDashboardPages({ pose, video });
    bindHomeDashboard();
  }

  ui.buildStatusTiles((status) => createPlanForStatus(status, { showLegacyMode: true }));

  ui.buildModeTiles((m) => {
    selected.mode = m;
    selected.interactionMode = null;
    selected.explored = false;
    selected.controlModeChosen = false;
    selected.weather = 'dynamic';
    ui.setInteractionChapter(m);
    setTimeout(() => ui.show('interaction'), 120);
  });

  const selectControlMode = (controlMode) => {
    selected.controlMode = controlMode;
    selected.controlModeChosen = true;
    if (controlMode !== 'keyboard') pose.setRacingControlMode(controlMode);
    preflight.show({ gameId: selected.mode?.label || selected.mode?.theme, agentSource: ui.agentModelLabel });
    const status = selected.status || STATUSES[0];
    preflight.status = status;
    preflight.controlMode = controlMode;
    preflight.renderAll();
    preflight.goToStage(3);
    ui.show('preflight');
  };

  const showControlSelection = () => {
    ui.buildControlTiles(selectControlMode, selected.mode);
    ui.show('control');
  };

  ui.bindInteractionFlow({
    getMode: () => selected.mode,
    onExplore: () => {
      selected.interactionMode = 'handheld';
      ui.startHandheldExplore(() => { selected.explored = true; });
    },
    onTabletop: () => {
      selected.interactionMode = 'tabletop';
      ui.showTabletopCheck();
    },
    onKeyboard: () => {
      selected.interactionMode = 'keyboard';
      ui.buildControlTiles(selectControlMode, selected.mode);
      selectControlMode('keyboard');
    },
    onTabletopReady: showControlSelection,
  });

  const weatherSelect = document.getElementById('racing-weather-select');
  weatherSelect?.addEventListener('change', () => { selected.weather = weatherSelect.value || 'dynamic'; });
  const racingSceneSelect = document.getElementById('racing-scene-mode-select');
  racingSceneSelect?.addEventListener('change', () => {
    selected.racingSceneMode = normalizeRacingSceneMode(racingSceneSelect.value);
    sessionStorage.setItem('poseverse-racing-scene-mode', selected.racingSceneMode);
    const copy = document.getElementById('racing-scene-description');
    if (copy) copy.textContent = getRacingSceneProfile(selected.racingSceneMode).description;
  });
  const weatherOrder = ['dynamic', 'clear', 'overcast', 'rain', 'fog'];
  const weatherLabels = { dynamic: '动态', clear: '晴夜', overcast: '阴天', rain: '暴雨', fog: '浓雾' };
  const cycleWeather = () => {
    if (!game?.running || game.modeTheme !== 'city') return;
    const index = weatherOrder.indexOf(selected.weather);
    selected.weather = weatherOrder[(index + 1) % weatherOrder.length];
    if (weatherSelect) weatherSelect.value = selected.weather;
    game.setWeather?.(selected.weather);
    const button = document.getElementById('weather-cycle-button');
    if (button) button.textContent = `天气：${weatherLabels[selected.weather]}`;
  };
  document.getElementById('weather-cycle-button')?.addEventListener('click', cycleWeather);

  ui.bindReady(() => startGame());
  ui.bindReport(() => startGame(), goHome);
  const closeSafety = () => { const panel = document.getElementById('safety-takeover'); if (panel) panel.hidden = true; };
  document.getElementById('btn-safety-resume')?.addEventListener('click', () => { closeSafety(); game?.resume(); });
  document.getElementById('btn-safety-exit')?.addEventListener('click', () => { closeSafety(); goHome(); });
  document.getElementById('btn-discomfort')?.addEventListener('click', () => {
    game?.pause();
    game?.onSafetyEvent?.({ type: 'discomfort', title: '本次训练已停止', message: '请勿勉强继续。如有疼痛、头晕或明显不适，请休息并按需寻求专业帮助。' });
  });
  document.getElementById('btn-clear-history')?.addEventListener('click', () => {
    agent.profileStore.clearHistory();
    const list = document.getElementById('agent-history-list'); if (list) list.textContent = '暂无训练记录';
  });
  document.getElementById('btn-disable-personalization')?.addEventListener('click', () => {
    sessionProfile = sessionProfileStore.save({ ...sessionProfile, personalization: false });
    agent.profileStore.clearHistory();
    hydrateSessionProfileForm();
    const list = document.getElementById('agent-history-list'); if (list) list.textContent = '个性化记忆已关闭，历史记录已删除。';
  });
  ui.bindPause({
    onToggle: () => togglePause(),
    onResume: () => runPauseAction('resume', () => game?.resume()),
    onRestart: () => runPauseAction('restart', () => game?.restart()),
    onExit: () => runPauseAction('exit', () => goHome()),
  });

  document.querySelector('#screen-ready [data-back="mode"]')?.addEventListener('click', () => {
    void racingInput.stop().catch((error) => console.error('释放姿态输入失败', error));
  });

  if (islandRace) goStatus();
  else ui.show('title');
  window.__appInitialized = true;
  window.__appLastScreen = islandRace ? 'preflight' : 'title';
}

function runPoseLifecycle(action, label) {
  void Promise.resolve().then(action).catch((error) => {
    console.error(`${label}失败`, error);
  });
}

document.addEventListener('visibilitychange', () => {
  runPoseLifecycle(() => document.hidden
    ? racingInput.suspend()
    : (game?.paused ? undefined : racingInput.resume()), '切换页面可见状态');
});
document.addEventListener('keydown', (event) => {
  if (!game?.running) return;
  if (String(event.key || '').toLowerCase() === 't' && game.modeTheme === 'city') {
    document.getElementById('weather-cycle-button')?.click();
    event.preventDefault();
    return;
  }
  if (!shouldTogglePauseForEvent(event, game.paused)) return;
  event.preventDefault();
  void togglePause();
});
window.addEventListener('pagehide', (event) => {
  runPoseLifecycle(() => event.persisted ? poseInput.suspend() : pose.dispose(), '关闭姿态输入');
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) runPoseLifecycle(() => racingInput.resume(), '恢复姿态输入');
});
window.addEventListener('beforeunload', () => {
  islandView?.dispose();
  robotView?.dispose();
  void pose.dispose().catch(() => {});
});

function boot() {
  try { init(); }
  catch (e) {
    console.error(e);
    const title = document.getElementById('screen-title');
    const status = document.getElementById('screen-status');
    if (title) title.classList.add('active');
    if (status) status.classList.remove('active');
    const btn = document.getElementById('btn-to-status');
    if (btn) btn.onclick = () => ui.show('status');
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
