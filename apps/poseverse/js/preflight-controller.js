import { STATUSES } from './config.js';
import {
  CONTROL_MODES,
  GAME_PROFILES,
  getAgentAdvice,
  getControlProfile,
  getGameActions,
  getGameProfile,
  getPreflightMatrixStats,
  sanitizePreflightCustomStatus,
} from './preflight-content.js?v=20260817-upper-body-shift-1';
import { PreflightActionTestSession } from './preflight-action-tester.js?v=20260817-runner-neutral-center-1';
import { getPreflightAvatarVariant } from './preflight-avatar-assets.js?v=20260812-action-demo';
import { PreflightAvatarView } from './preflight-avatar-view.js?v=20260812-natural-motion-13';
import { getRacingSceneProfile, normalizeRacingSceneMode } from './racing-scene-mode.js';

const STATUS_ICONS = Object.freeze({
  stiff: 'armchair',
  tired: 'battery-low',
  quick: 'zap',
  calm: 'leaf',
  challenge: 'flame',
});

export class PreflightController {
  constructor({ onStatus, onSelectionChange, onPrepare, onCancel, onLaunch, onExit } = {}) {
    this.root = document.getElementById('screen-preflight');
    this.onStatus = onStatus;
    this.onSelectionChange = onSelectionChange;
    this.onPrepare = onPrepare;
    this.onCancel = onCancel;
    this.onLaunch = onLaunch;
    this.onExit = onExit;
    // On the island the race is one game, not the PoseVerse product: no day check-in, no control picker, no agent page.
    this.island = window.island?.launch?.gameId === 'racing';
    this.stage = 1;
    this.game = GAME_PROFILES[0];
    this.controlMode = this.game.controls[0];
    this.racingSceneMode = normalizeRacingSceneMode(sessionStorage.getItem('poseverse-racing-scene-mode'));
    this.status = null;
    this.customStatus = '';
    this.agentSource = '本地安全规则';
    this.plan = null;
    this.preparing = false;
    this.testing = false;
    this.ready = false;
    this.testFrameId = 0;
    this.testSource = null;
    this.testSession = new PreflightActionTestSession();
    this.demoActionIndex = 0;
    this.selectionChangeTimer = 0;
    const avatarCanvas = this.root?.querySelector('#preflight-avatar-canvas');
    this.avatar = avatarCanvas ? new PreflightAvatarView(avatarCanvas) : null;
    this.bound = false;
    if (this.root) this.bind();
  }

  bind() {
    if (this.bound || !this.root) return;
    this.bound = true;
    this.root.querySelector('#preflight-exit')?.addEventListener('click', () => this.exit());
    this.root.querySelector('#preflight-matrix-open')?.addEventListener('click', () => this.setMatrixOpen(true));
    this.root.querySelector('#preflight-matrix-close')?.addEventListener('click', () => this.setMatrixOpen(false));
    this.root.querySelector('.preflight-matrix-backdrop')?.addEventListener('click', () => this.setMatrixOpen(false));
    this.root.querySelectorAll('[data-preflight-back]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = Number(button.dataset.preflightBack);
        if (this.island && target < 3) this.exit();
        else this.goToStage(target);
      });
    });
    this.root.querySelector('#preflight-stage1-next')?.addEventListener('click', () => this.goToStage(2));
    this.root.querySelector('#preflight-stage2-next')?.addEventListener('click', () => this.goToStage(3));
    this.root.querySelector('#preflight-calibrate')?.addEventListener('click', () => this.prepare());
    this.root.querySelector('#preflight-avatar-replay')?.addEventListener('click', () => this.playAvatarAction(this.demoActionIndex, true));
    this.root.querySelector('#preflight-launch')?.addEventListener('click', () => this.launch());
    this.root.querySelector('#preflight-custom-status')?.addEventListener('input', (event) => {
      const safe = sanitizePreflightCustomStatus(event.currentTarget.value);
      if (event.currentTarget.value !== safe) event.currentTarget.value = safe;
      this.customStatus = safe;
      this.renderCustomStatus();
      this.notifySelectionChange();
    });
    this.root.querySelector('#preflight-custom-status')?.addEventListener('blur', () => this.notifySelectionChange(true));
    this.root.querySelectorAll('[data-racing-scene-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        this.racingSceneMode = normalizeRacingSceneMode(button.dataset.racingSceneMode);
        sessionStorage.setItem('poseverse-racing-scene-mode', this.racingSceneMode);
        this.renderReadySummary();
      });
    });
    this.root.querySelectorAll('[data-preflight-step]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = Number(button.dataset.preflightStep);
        if (target <= this.stage) this.goToStage(target);
      });
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.root.classList.contains('active')) {
        const drawer = this.root.querySelector('#preflight-matrix');
        if (drawer?.dataset.open === 'true') this.setMatrixOpen(false);
        else if (this.island) this.exit();
        else if (this.stage > 1) this.goToStage(this.stage - 1);
      }
    });
  }

  show({ gameId, agentSource } = {}) {
    this.stopCameraTest({ release: true });
    this.avatar?.stop();
    this.game = getGameProfile(gameId || sessionStorage.getItem('poseverse-selected-game') || sessionStorage.getItem('poseverse-preferred-chapter'));
    this.controlMode = this.game.controls[0];
    this.status = null;
    this.customStatus = '';
    this.plan = null;
    this.agentSource = agentSource || this.agentSource || '本地安全规则';
    this.ready = false;
    this.preparing = false;
    this.testing = false;
    this.stage = 1;
    if (this.island) {
      // Upper body is the island control; ?control=keyboard stays as a no-camera fallback for demos and tests.
      const requested = new URLSearchParams(window.location.search).get('control');
      this.controlMode = this.game.controls.includes(requested) ? requested : 'upper-body';
      this.renderAll();
      this.applyIslandFrame();
      this.goToStage(3);
      document.documentElement.classList.remove('island-boot');
      return;
    }
    this.renderAll();
    this.goToStage(1);
  }

  exit() {
    this.stopCameraTest({ release: true });
    this.avatar?.stop();
    this.onExit?.();
  }

  applyIslandFrame() {
    this.root.classList.add('island-race');
    this.setText('.preflight-brand b', '海边赛车道');
    this.setText('.preflight-brand em', '动作测试');
    this.setText('[data-preflight-panel="3"] .preflight-section-head p', '开赛前 · 动作测试');
    this.setText('#preflight-calibration-title', '肩线左右平移转向 · 双手抬过肩冲刺');
    const back = this.root.querySelector('[data-preflight-panel="3"] [data-preflight-back]');
    if (back) back.innerHTML = '<i data-lucide="arrow-left" aria-hidden="true"></i>返回地图';
    window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
  }

  setAgentSource(label) {
    this.agentSource = String(label || '').trim() || '本地安全规则';
    this.renderAgent();
  }

  setPlan(plan, sourceLabel) {
    this.plan = plan || null;
    if (sourceLabel) this.agentSource = sourceLabel;
    this.renderAgent();
  }

  setCameraStream(stream) {
    const preview = this.root?.querySelector('#preflight-camera-video');
    if (!preview || !stream) return;
    preview.srcObject = stream;
    preview.hidden = false;
    this.root?.querySelector('.preflight-camera-frame')?.classList.add('has-stream');
    void preview.play().catch(() => {});
  }

  clearCameraStream() {
    const preview = this.root?.querySelector('#preflight-camera-video');
    if (preview) {
      preview.pause?.();
      preview.srcObject = null;
      preview.hidden = true;
    }
    this.root?.querySelector('.preflight-camera-frame')?.classList.remove('has-stream');
  }

  getSelection() {
    return {
      game: this.game,
      controlMode: this.controlMode,
      status: this.status,
      customStatus: this.customStatus,
      agentSource: this.agentSource,
      racingSceneMode: this.racingSceneMode,
    };
  }

  renderAll() {
    if (!this.root) return;
    const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
    this.setText('#preflight-date', date);
    this.renderStatuses();
    this.renderCustomStatus();
    this.renderGames();
    this.renderControls();
    this.renderCalibration();
    this.renderAgent();
    this.renderMatrix();
    window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
  }

  renderStatuses() {
    const list = this.root.querySelector('#preflight-status-list');
    if (!list) return;
    list.innerHTML = '';
    STATUSES.forEach((status) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preflight-status-card';
      button.dataset.status = status.key;
      button.setAttribute('aria-pressed', String(this.status?.key === status.key));
      button.innerHTML = `<i data-lucide="${STATUS_ICONS[status.key] || 'activity'}" aria-hidden="true"></i><span><b>${status.label}</b><small>${status.desc}</small></span>`;
      button.addEventListener('click', () => this.selectStatus(status, button));
      list.appendChild(button);
    });
  }

  async selectStatus(status, button) {
    const message = this.root.querySelector('#preflight-status-message');
    const nextStatus = this.status?.key === status.key ? null : status;
    const result = nextStatus ? await this.onStatus?.(nextStatus) : { ok: true };
    if (result?.ok === false) {
      if (message) { message.textContent = result.message || '当前状态不适合该强度。'; message.dataset.tone = 'error'; }
      return;
    }
    this.status = nextStatus;
    this.root.querySelectorAll('.preflight-status-card').forEach((item) => item.setAttribute('aria-pressed', String(nextStatus && item === button)));
    if (message) {
      message.textContent = nextStatus ? `${status.label} · 再次点击可取消选择` : '未选择预设状态，将仅根据自述和游戏内容给出建议。';
      message.dataset.tone = nextStatus ? 'success' : 'idle';
    }
    this.renderReadySummary();
    this.notifySelectionChange(true);
  }

  renderCustomStatus() {
    const input = this.root?.querySelector('#preflight-custom-status');
    if (input && input.value !== this.customStatus) input.value = this.customStatus;
    this.setText('#preflight-custom-status-count', `${this.customStatus.length} / 240`);
  }

  notifySelectionChange(immediate = false) {
    clearTimeout(this.selectionChangeTimer);
    if (!this.onSelectionChange) return;
    const run = () => void Promise.resolve(this.onSelectionChange(this.getSelection())).catch(() => {});
    if (immediate) run();
    else this.selectionChangeTimer = setTimeout(run, 500);
  }

  renderGames() {
    const list = this.root.querySelector('#preflight-game-list');
    if (!list) return;
    list.innerHTML = '';
    GAME_PROFILES.forEach((profile, index) => {
      if (window.island?.launch?.gameId === 'racing' && profile.id !== 'city-racing') return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preflight-game-card';
      button.dataset.game = profile.id;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(profile.id === this.game.id));
      button.innerHTML = `<span>${String(index + 1).padStart(2, '0')}</span><b>${profile.name}</b><small>${profile.code}</small>`;
      button.addEventListener('click', () => this.selectGame(profile));
      list.appendChild(button);
    });
  }

  selectGame(profile) {
    this.stopCameraTest({ release: true });
    this.game = profile;
    if (!profile.controls.includes(this.controlMode)) this.controlMode = profile.controls[0];
    this.ready = false;
    sessionStorage.setItem('poseverse-selected-game', profile.id);
    this.renderGames();
    this.renderControls();
    this.renderCalibration();
    this.renderAgent();
    this.renderReadySummary();
    this.notifySelectionChange();
    if (this.stage === 3) void this.ensureAvatar();
    window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
  }

  renderControls() {
    const list = this.root.querySelector('#preflight-control-list');
    if (!list) return;
    list.innerHTML = '';
    this.game.controls.forEach((key) => {
      const control = getControlProfile(key);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preflight-control-card';
      button.dataset.control = key;
      button.setAttribute('aria-pressed', String(key === this.controlMode));
      button.innerHTML = `<i data-lucide="${control.icon}" aria-hidden="true"></i><span><b>${control.label}控制</b><small>${control.camera}</small></span><em>可用</em>`;
      button.addEventListener('click', () => {
        this.stopCameraTest({ release: true });
        this.controlMode = key;
        this.ready = false;
        this.renderControls();
        this.renderCalibration();
        this.renderAgent();
        this.renderReadySummary();
        this.notifySelectionChange();
        window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
      });
      list.appendChild(button);
    });
    this.setText('#preflight-control-game', this.game.name);
    this.setText('#preflight-control-mission', this.game.mission);
  }

  renderCalibration() {
    const actions = getGameActions(this.game, this.controlMode);
    const list = this.root.querySelector('#preflight-action-list');
    const control = getControlProfile(this.controlMode);
    const gestureMode = this.controlMode === 'gesture';
    const avatarFrame = this.root.querySelector('.preflight-avatar-frame');
    avatarFrame?.classList.toggle('gesture-demo', gestureMode);
    this.setText('.preflight-avatar-frame > header span', gestureMode ? 'PALM RACER / GUIDE' : 'DEMO AVATAR / 3D');
    this.setText('#preflight-avatar-status', gestureMode ? '手势动作说明' : '动作导师载入中');
    this.setText('#preflight-hand-live', '等待手掌进入摄像头');
    this.root.querySelector('.preflight-hand-live')?.classList.remove('detected');
    this.testSession.reset(actions);
    this.demoActionIndex = 0;
    if (list) {
      list.innerHTML = '';
      list.scrollTop = 0;
      actions.forEach((item, index) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'preflight-action-card';
        card.dataset.actionIndex = String(index);
        card.innerHTML = `<span>${index + 1}</span><div><b>${item.title}</b><small>${item.detail}</small><div class="preflight-confidence"><i></i></div></div><em>待测试</em>`;
        card.addEventListener('click', () => {
          this.selectActionCard(index);
        });
        list.appendChild(card);
      });
    }
    this.setText('#preflight-calibration-title', `${this.game.name} · ${control.label}控制`);
    this.setText('#preflight-camera-mode', control.camera);
    this.setText('#preflight-test-count', `0 / ${actions.length} 通过`);
    this.setText('#preflight-live-action', this.controlMode === 'keyboard' ? '键盘控制无需摄像头' : '尚未开始测试');
    this.setText('#preflight-live-hint', this.controlMode === 'keyboard'
      ? '确认按键映射后即可继续'
      : gestureMode
        ? '将一只完整手掌放入画面中央，按左侧三步完成测试'
        : '先观察左侧虚拟人物的动作演示');
    this.setText('.preflight-safety-note small', gestureMode
      ? '手掌离开画面、识别不稳定或主动不适会优先归零控制。'
      : '人体丢失、异常动作或主动不适反馈会优先暂停。');
    const liveProgress = this.root.querySelector('#preflight-live-progress');
    if (liveProgress) liveProgress.style.width = '0%';
    const camera = this.root.querySelector('.preflight-camera-frame');
    camera?.classList.toggle('keyboard-mode', this.controlMode === 'keyboard');
    if (this.controlMode !== 'keyboard') this.clearCameraStream();
    const button = this.root.querySelector('#preflight-calibrate');
    if (button) button.innerHTML = this.controlMode === 'keyboard'
      ? '<i data-lucide="keyboard" aria-hidden="true"></i>确认按键，进入准备'
      : gestureMode
        ? '<i data-lucide="hand" aria-hidden="true"></i>启用摄像头并开始测试'
        : '<i data-lucide="camera" aria-hidden="true"></i>启用摄像头并开始测试';
    if (button) button.disabled = false;
    const status = this.root.querySelector('#preflight-camera-status');
    if (status) { status.textContent = this.controlMode === 'keyboard' ? '键盘测试模式' : '等待摄像头测试'; status.dataset.tone = 'idle'; }
    this.playAvatarAction(0);
  }

  selectActionCard(index) {
    if (this.testing) {
      const currentIndex = this.testSession.currentIndex;
      this.playAvatarAction(currentIndex, true);
      this.updateCameraTestUI(this.testSession.snapshot({
        hint: '请先完成当前动作，通过后自动进入下一项',
      }));
      return false;
    }
    this.testSession.select(index);
    this.playAvatarAction(index, true);
    this.updateCameraTestUI(this.testSession.snapshot({ progress: 0, hint: '观察演示后完成当前动作' }));
    return true;
  }

  async ensureAvatar() {
    if (!this.avatar) return;
    const status = this.root.querySelector('#preflight-avatar-status');
    if (this.controlMode === 'gesture') {
      this.avatar.stop();
      if (status) status.textContent = '手势动作说明';
      this.playAvatarAction(this.demoActionIndex, true);
      return;
    }
    const variant = getPreflightAvatarVariant(this.game.id);
    const boxing = variant === 'boxing';
    try {
      if (status && (!this.avatar.ready || this.avatar.variant !== (boxing ? 'boxing' : 'standard'))) {
        status.textContent = boxing ? '拳击手素材载入中' : '蓝队动作导师载入中';
      }
      await this.avatar.init(variant);
      this.avatar.start();
      if (status) status.textContent = boxing ? '拳击动作导师在线' : '蓝队动作导师在线';
      this.playAvatarAction(this.demoActionIndex, true);
    } catch (error) {
      if (status) status.textContent = '3D 素材载入失败';
      console.error('赛前动作演示素材载入失败', error);
    }
  }

  playAvatarAction(index = 0, replay = false) {
    const actions = getGameActions(this.game, this.controlMode);
    if (!actions.length) return;
    const safeIndex = Math.max(0, Math.min(actions.length - 1, Number(index) || 0));
    this.demoActionIndex = safeIndex;
    const action = actions[safeIndex];
    this.setText('#preflight-demo-action-title', action.title);
    this.setText('#preflight-demo-action-detail', action.detail);
    this.setText('#preflight-demo-action-cue', this.avatar?.ready
      ? (this.avatar.motion?.cue || action.cue || '按虚拟人物的姿势完成动作')
      : (action.cue || '按虚拟人物的姿势完成动作'));
    this.root.querySelectorAll('.preflight-action-card').forEach((card) => {
      card.classList.toggle('active', Number(card.dataset.actionIndex) === safeIndex);
    });
    this.root.querySelectorAll('[data-hand-step]').forEach((step) => {
      step.classList.toggle('active', Number(step.dataset.handStep) === safeIndex);
    });
    if (this.controlMode !== 'gesture') this.avatar?.setAction(action, safeIndex);
    this.setText('#preflight-demo-action-cue', this.controlMode === 'gesture'
      ? (action.cue || '保持整只手掌清晰入镜')
      : (this.avatar?.motion?.cue || action.cue || '按虚拟人物的姿势完成动作'));
  }

  renderAgent() {
    if (!this.root) return;
    const source = this.agentSource || '本地安全规则';
    const local = source === '本地安全规则' || source === '本地规则';
    this.setText('#preflight-agent-source', local ? '本地安全规则' : source);
    this.setText('#preflight-agent-kind', local ? 'LOCAL RULES' : 'AI 建议');
    this.setText('#preflight-agent-copy', getAgentAdvice(this.game, this.controlMode, source));
    const plan = this.plan;
    this.setText('#preflight-plan-copy', plan
      ? `${plan.intensity || '标准'}强度 · ${Math.max(1, Math.round((plan.durationSec || 300) / 60))} 分钟 · ${plan.reasons?.[0] || '按当前状态完成赛前准备'}`
      : '将结合可选状态、自述、游戏任务与动作生成本次建议');
    this.renderReadySummary();
  }

  renderReadySummary() {
    const control = getControlProfile(this.controlMode);
    const actions = getGameActions(this.game, this.controlMode);
    const racingProfile = getRacingSceneProfile(this.racingSceneMode);
    const racingSelector = this.root?.querySelector('#preflight-racing-scene-modes');
    if (racingSelector) racingSelector.hidden = this.game.engineTheme !== 'city';
    this.root?.querySelectorAll('[data-racing-scene-mode]').forEach((button) => {
      const active = button.dataset.racingSceneMode === racingProfile.id;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('active', active);
    });
    this.setText('#preflight-ready-game', this.game.name);
    this.setText('#preflight-ready-control', `${control.label}控制 · ${actions.length} 项动作${this.game.engineTheme === 'city' ? ` · ${racingProfile.label}` : ''}`);
    this.setText('#preflight-ready-status', [this.status?.label, this.customStatus ? '已填写自述' : ''].filter(Boolean).join(' · ') || '未填写（可直接游玩）');
    this.setText('#preflight-ready-source', this.agentSource || '本地安全规则');
    const launch = this.root?.querySelector('#preflight-launch');
    if (launch) launch.innerHTML = `<i data-lucide="flag" aria-hidden="true"></i>${this.game.cta}`;
  }

  renderMatrix() {
    const body = this.root?.querySelector('#preflight-matrix-body');
    const stats = getPreflightMatrixStats();
    if (body) body.innerHTML = GAME_PROFILES.map((profile) => {
      const actionTitles = [...new Set(Object.values(profile.actions).flat().map((item) => item.title))];
      return `<tr><td>${profile.name}</td><td>${profile.controls.map((key) => getControlProfile(key).label).join(' / ')}</td><td>${actionTitles.join('、')}</td><td>${profile.cta}</td></tr>`;
    }).join('');
    this.setText('#preflight-matrix-summary', `${stats.games} 游戏 × ${stats.models} 来源 × ${stats.legalControls} 个合法控制项 = ${stats.combinations} 种组合`);
  }

  setMatrixOpen(open) {
    const drawer = this.root?.querySelector('#preflight-matrix');
    const backdrop = this.root?.querySelector('.preflight-matrix-backdrop');
    if (drawer) { drawer.dataset.open = String(open); drawer.setAttribute('aria-hidden', String(!open)); drawer.inert = !open; }
    if (backdrop) backdrop.hidden = !open;
    if (open) this.root.querySelector('#preflight-matrix-close')?.focus();
  }

  goToStage(stage) {
    if (!this.root) return;
    const target = Math.max(1, Math.min(4, Number(stage) || 1));
    if (this.stage === 3 && target < 3) {
      this.ready = false;
      this.stopCameraTest({ release: true });
    }
    this.stage = target;
    this.root.dataset.stage = String(target);
    this.root.querySelectorAll('[data-preflight-panel]').forEach((panel) => { panel.hidden = Number(panel.dataset.preflightPanel) !== target; });
    this.root.querySelectorAll('[data-preflight-step]').forEach((button) => {
      const step = Number(button.dataset.preflightStep);
      button.classList.toggle('active', step === target);
      button.classList.toggle('complete', step < target);
      button.disabled = step > target;
      button.setAttribute('aria-current', step === target ? 'step' : 'false');
    });
    this.root.querySelector(`[data-preflight-panel="${target}"] h1, [data-preflight-panel="${target}"] h2`)?.focus?.({ preventScroll: true });
    if (target === 3) void this.ensureAvatar();
    else this.avatar?.stop();
    if (target > 1) this.notifySelectionChange(true);
    window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
  }

  async prepare() {
    if (this.ready) {
      if (this.controlMode !== 'keyboard') this.stopCameraTest({ release: true });
      if (this.island) {
        this.launch();
        return;
      }
      this.goToStage(4);
      return;
    }
    if (this.testing) return;
    if (this.preparing || this.testing) return;
    this.preparing = true;
    const button = this.root.querySelector('#preflight-calibrate');
    const status = this.root.querySelector('#preflight-camera-status');
    if (button) button.disabled = true;
    if (status) { status.textContent = this.controlMode === 'keyboard' ? '正在检查按键映射…' : '正在启动本地摄像头…'; status.dataset.tone = 'loading'; }
    try {
      const source = await this.onPrepare?.(this.getSelection());
      if (this.controlMode === 'keyboard') {
        this.ready = true;
        this.root.querySelectorAll('.preflight-action-card').forEach((card) => {
          card.classList.add('complete');
          const state = card.querySelector('em');
          if (state) state.textContent = '已确认';
        });
        if (status) { status.textContent = '按键映射可用'; status.dataset.tone = 'success'; }
        if (this.island) this.launch();
        else this.goToStage(4);
        return;
      }
      if (source?.stream) this.setCameraStream(source.stream);
      this.startCameraTest(source || {});
    } catch (error) {
      if (status) { status.textContent = error?.message || '摄像头启动失败，请检查权限'; status.dataset.tone = 'error'; }
      if (button) button.disabled = false;
    } finally {
      this.preparing = false;
    }
  }

  startCameraTest(source = {}) {
    this.stopCameraTest();
    this.testSource = source;
    this.testSession.reset(getGameActions(this.game, this.controlMode), {
      controlMode: this.controlMode,
    });
    this.testing = true;
    this.ready = false;
    this.playAvatarAction(this.testSession.currentIndex, true);
    this.updateCameraTestUI(this.testSession.snapshot({
      tracking: false,
      progress: 0,
      hint: '请完成当前动作，通过后自动进入下一项',
    }));
    const button = this.root.querySelector('#preflight-calibrate');
    if (button) {
      button.disabled = true;
      button.innerHTML = '<i data-lucide="scan-line" aria-hidden="true"></i>请完成全部动作测试';
    }
    const tick = (now) => {
      if (!this.testing) return;
      const frame = source.demo === true
        ? { simulated: true }
        : (typeof source.getFrame === 'function' ? source.getFrame() : {});
      const before = this.testSession.currentIndex;
      const result = this.testSession.update(frame || {}, now);
      if (result.currentIndex !== before) this.playAvatarAction(result.currentIndex, true);
      this.updateCameraTestUI(result);
      if (result.completed) {
        this.finishCameraTest();
        return;
      }
      this.testFrameId = requestAnimationFrame(tick);
    };
    this.testFrameId = requestAnimationFrame(tick);
    window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
  }

  updateCameraTestUI(result = this.testSession.snapshot()) {
    const actions = getGameActions(this.game, this.controlMode);
    const current = actions[result.currentIndex];
    this.setText('#preflight-test-count', `${result.passedCount || 0} / ${actions.length} 通过`);
    this.setText('#preflight-live-action', result.completed ? '全部动作测试通过' : `正在测试 · ${current?.title || '当前动作'}`);
    this.setText('#preflight-live-hint', result.hint || (this.controlMode === 'gesture'
      ? '保持手腕和五指完整可见'
      : '跟随左侧虚拟人物完成动作'));
    const liveProgress = this.root.querySelector('#preflight-live-progress');
    if (liveProgress) liveProgress.style.width = `${Math.round((result.progress || 0) * 100)}%`;
    const status = this.root.querySelector('#preflight-camera-status');
    if (status && !result.completed) {
      status.textContent = result.tracking === false
        ? (this.controlMode === 'gesture' ? '等待手掌进入画面' : '等待当前动作所需部位入镜')
        : `摄像头在线 · ${Math.min(actions.length, (result.currentIndex || 0) + 1)} / ${actions.length}`;
      status.dataset.tone = result.tracking === false ? 'loading' : 'success';
    }
    if (this.controlMode === 'gesture') {
      const signalLabels = {
        open: '已识别张手',
        fist: '已识别握拳',
        transition: '手掌已入镜，正在确认手势',
        none: result.hint || '等待完整手掌进入摄像头',
      };
      const directionLabel = current?.testId === 'palm-steer'
        ? ({ left: '已识别向左转向', right: '已识别向右转向' }[result.steeringDirection])
        : null;
      this.setText('#preflight-hand-live', directionLabel || signalLabels[result.gestureSignal || 'none']);
      this.root.querySelector('.preflight-hand-live')?.classList.toggle('detected', result.tracking === true);
    }
    this.root.querySelectorAll('.preflight-action-card').forEach((card) => {
      const index = Number(card.dataset.actionIndex);
      const passed = result.passed?.includes(index);
      const testing = !result.completed && index === result.currentIndex;
      card.classList.toggle('complete', passed);
      card.classList.toggle('testing', testing);
      card.classList.toggle('active', index === this.demoActionIndex);
      card.classList.toggle('locked', this.testing && index !== result.currentIndex);
      card.setAttribute('aria-disabled', String(this.testing && index !== result.currentIndex));
      const state = card.querySelector('em');
      if (state) state.textContent = passed ? '已通过' : testing ? '测试中' : '待测试';
      const progress = card.querySelector('.preflight-confidence i');
      if (progress) progress.style.width = passed ? '100%' : testing ? `${Math.round((result.progress || 0) * 100)}%` : '0%';
    });
  }

  finishCameraTest() {
    cancelAnimationFrame(this.testFrameId);
    this.testFrameId = 0;
    this.testing = false;
    this.ready = true;
    const actions = getGameActions(this.game, this.controlMode);
    const demo = this.testSource?.demo === true;
    const status = this.root.querySelector('#preflight-camera-status');
    if (status) {
      status.textContent = demo ? '演示验收模式完成' : `${actions.length} / ${actions.length} 动作测试通过`;
      status.dataset.tone = 'success';
    }
    const button = this.root.querySelector('#preflight-calibrate');
    if (button) {
      button.disabled = false;
      button.innerHTML = this.island
        ? '<i data-lucide="flag" aria-hidden="true"></i>测试完成，开始比赛'
        : '<i data-lucide="circle-check" aria-hidden="true"></i>测试完成，进入准备';
    }
    this.updateCameraTestUI(this.testSession.snapshot({
      completed: true,
      progress: 1,
      hint: demo ? '演示验收完成；正常模式将逐项调用摄像头识别' : '全部动作已由摄像头测试通过',
    }));
    window.lucide?.createIcons?.({ attrs: { 'stroke-width': 1.8 } });
  }

  stopCameraTest({ release = false } = {}) {
    cancelAnimationFrame(this.testFrameId);
    this.testFrameId = 0;
    this.testing = false;
    this.testSource = null;
    if (release) {
      this.clearCameraStream();
      void Promise.resolve(this.onCancel?.()).catch(() => {});
    }
  }

  launch() {
    if (!this.ready) return;
    this.avatar?.stop();
    sessionStorage.setItem('poseverse-selected-game', this.game.id);
    this.onLaunch?.(this.getSelection());
  }

  setText(selector, value) {
    const element = this.root?.querySelector(selector);
    if (element) element.textContent = String(value ?? '');
  }
}
