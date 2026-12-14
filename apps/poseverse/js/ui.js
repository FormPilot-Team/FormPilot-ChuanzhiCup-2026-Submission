// 界面控制：屏幕切换、状态/模式选择、结算报告
import { APP, STATUSES, MODES } from './config.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export class UI {
  constructor() {
    this.screens = {};
    document.querySelectorAll('.screen').forEach((el) => {
      this.screens[el.dataset.screen] = el;
    });
    this.current = 'title';
    this.agentModelLabel = '本地安全规则';
    this.agentConfigured = false;

    const title = document.getElementById('screen-title');
    if (title) {
      const h1 = title.querySelector('h1');
      const subtitle = title.querySelector('.subtitle');
      const tagline = title.querySelector('.tagline');
      const heroTag = title.querySelector('.hero-tag');
      if (h1) h1.textContent = APP.name;
      if (subtitle) subtitle.textContent = APP.subtitle;
      if (tagline) tagline.textContent = APP.description;
      if (heroTag) heroTag.textContent = APP.heroTag || '';
    }

    // 返回按钮
    document.querySelectorAll('[data-back]').forEach((btn) => {
      btn.addEventListener('click', () => this.show(btn.dataset.back));
    });
  }

  show(key) {
    Object.values(this.screens).forEach((el) => el.classList.remove('active'));
    if (this.screens[key]) {
      this.screens[key].classList.add('active');
      this.current = key;
    }
  }

  hideAll() {
    Object.values(this.screens).forEach((el) => el.classList.remove('active'));
    this.current = null;
  }

  setAgentModelLabel(label, configured = false) {
    this.agentModelLabel = String(label || '').trim() || '本地安全规则';
    this.agentConfigured = configured === true;
  }

  // 标题页 → 状态页
  bindTitle(onNext) {
    this._titleNext = onNext;
    const btn = document.getElementById('btn-to-status');
    if (btn) btn.onclick = (event) => {
      event.preventDefault();
      onNext(event);
    };
  }

  buildStatusTiles(onSelect) {
    const grid = document.getElementById('status-grid');
    grid.innerHTML = '';
    STATUSES.forEach((s) => {
      const tile = document.createElement('button');
      tile.className = 'tile';
      tile.innerHTML = `
        <div class="emoji">${s.emoji}</div>
        <div class="t-title">${s.label}</div>
        <div class="t-desc">${s.desc}</div>`;
      tile.addEventListener('click', () => {
        grid.querySelectorAll('.tile').forEach((t) => t.classList.remove('selected'));
        tile.classList.add('selected');
        onSelect(s);
      });
      grid.appendChild(tile);
    });
  }

  renderAgentPlan(plan, { source = 'local', loading = false, elapsedMs = null, modelLabel = this.agentModelLabel } = {}) {
    if (!plan) return;
    const text = (id, value) => { const element = document.getElementById(id); if (element) element.textContent = value; };
    const list = (id, values, fallback) => { const element = document.getElementById(id); if (element) element.innerHTML = (values?.length ? values : [fallback]).map((value) => `<li>${String(value)}</li>`).join(''); };
    const themes = { city: '能量通勤', fantasy: '遗迹奔逃', ninja: '忍者对决' };
    const controls = { 'upper-body': '上半身取景', 'full-body': '全身取景', gesture: 'Palm Racer 手势' };
    const controlReasons = {
      gesture: '当前存在下肢限制或低强度约束，使用手势控制可减少下肢负担。',
      'upper-body': '当前更适合舒缓训练，上半身取景可降低动作范围和整体负荷。',
      'full-body': '当前状态与安全条件允许全身活动，可使用踏步、倾斜和能量动作。',
    };
    const card = document.getElementById('agent-plan-card');
    const badge = document.getElementById('agent-plan-source');
    const state = loading ? 'loading' : source === 'ai' ? 'ai' : 'local';
    if (card) card.dataset.state = state;
    if (badge) badge.className = `agent-source-badge ${state}`;
    const activeModel = String(modelLabel || this.agentModelLabel || 'AI 模型');
    text('agent-plan-source', loading ? `${activeModel} 生成中` : source === 'ai' ? `${activeModel} 实时编排` : '本地安全规则');
    text('agent-plan-progress', loading ? `本地计划已立即生效，${activeModel} 正在后台优化，不阻塞后续流程` : source === 'ai' ? `${activeModel} 已返回，且通过本地安全规则复核` : 'AI 未连接或请求不可用，已安全回退到本地计划');
    text('agent-plan-intensity', plan.intensity || '标准');
    text('agent-plan-duration', `${Math.max(1, Math.round((plan.durationSec || 300) / 60))} 分钟`);
    text('agent-plan-theme', themes[plan.theme] || '智能匹配');
    text('agent-plan-control', controls[plan.controlMode] || '上半身取景');
    text('agent-plan-control-reason', controlReasons[plan.controlMode] || '根据当前状态与安全规则自动匹配。');
    text('agent-plan-timing', elapsedMs == null ? '页面无需等待 AI，可直接选择章节' : `后台编排耗时 ${(elapsedMs / 1000).toFixed(1)} 秒，期间页面始终可操作`);
    list('agent-plan-reasons', plan.reasons, '根据当前状态生成基础计划');
    list('agent-plan-safety', plan.safetyNotes, '保持舒适幅度，感到不适立即停止');
    document.querySelectorAll('#mode-grid .mode-card').forEach((tile) => tile.classList.toggle('agent-recommended', tile.dataset.theme === plan.theme));
    const apply = document.getElementById('btn-use-agent-chapter');
    if (apply) apply.dataset.theme = plan.theme || '';
  }

  buildModeTiles(onSelect) {
    const grid = document.getElementById('mode-grid');
    grid.innerHTML = '';
    MODES.forEach((m) => {
      const tile = document.createElement('button');
      tile.className = 'tile mode-card';
      tile.dataset.theme = m.theme || '';
      tile.innerHTML = `
        <div class="mode-card-top">
          <div class="mode-card-badge">${m.badge || '主题模式'}</div>
          <div class="mode-card-score">${m.seconds ? `${m.seconds}s` : ''}</div>
        </div>
        <div class="mode-card-visual ${m.theme || ''}">
          <span class="mode-icon">${m.icon || '✦'}</span>
          <div class="mode-rings"><i></i><i></i><i></i></div>
        </div>
        <div class="t-title">${m.label}</div>
        <div class="t-desc">${m.sub} · ${m.intro}</div>
        <div class="mode-card-footer">
          <span>${m.feature1 || '独立路线'}</span>
          <span>${m.feature2 || '专属成绩单'}</span>
        </div>`;
      tile.addEventListener('click', () => {
        grid.querySelectorAll('.tile').forEach((t) => t.classList.remove('selected'));
        tile.classList.add('selected');
        onSelect(m);
      });
      grid.appendChild(tile);
    });
    document.getElementById('btn-use-agent-chapter')?.addEventListener('click', () => {
      const theme = document.getElementById('btn-use-agent-chapter')?.dataset.theme;
      const recommended = MODES.find((mode) => mode.theme === theme);
      const tile = grid.querySelector(`[data-theme="${theme}"]`);
      if (recommended && tile) {
        grid.querySelectorAll('.tile').forEach((item) => item.classList.remove('selected'));
        tile.classList.add('selected');
        onSelect(recommended);
      }
    });
  }

  buildControlTiles(onSelect, chapter = null) {
    const grid = document.getElementById('control-grid');
    if (!grid) return;
    const modes = [
      { key: 'upper-body', title: '上半身取景', desc: '肩膀与双手完整入镜，适合桌面空间较小或坐姿体验。', icon: '↔' },
      { key: 'full-body', title: '全身取景', desc: '肩、髋、膝完整入镜，可体验踏步、侧屈和全身闪避。', icon: '◒' },
      { key: 'gesture', title: 'Palm Racer 手势', desc: '张手加速；基础模式按手掌左、中、右位置选择对应车道；握拳刹车。', icon: '✋' },
    ];
    if (['city', 'fantasy'].includes(chapter?.theme)) {
      const fantasy = chapter?.theme === 'fantasy';
      modes.unshift({
        key: 'keyboard',
        title: fantasy ? '键盘跑酷' : '键盘驾驶',
        desc: fantasy
          ? 'A/D 或方向键换道，W/↑/空格跳跃，S/↓滑行，R 回到中线；无需摄像头。'
          : 'W/S 油门与刹车，A/D 连续转向，空格加速，R 回正；无需开启摄像头。',
        icon: '⌨',
      });
    }
    grid.innerHTML = '';
    modes.forEach((mode) => {
      const tile = document.createElement('button');
      tile.className = 'tile mode-card';
      tile.innerHTML = `<div class="emoji">${mode.icon}</div><div class="t-title">${mode.title}</div><div class="t-desc">${mode.desc}</div>`;
      tile.addEventListener('click', () => {
        grid.querySelectorAll('.tile').forEach((item) => item.classList.remove('selected'));
        tile.classList.add('selected');
        onSelect(mode.key);
      });
      grid.appendChild(tile);
    });
  }

  setInteractionChapter(mode) {
    const chapter = document.getElementById('interaction-chapter');
    if (chapter) chapter.textContent = `${mode?.label || '当前章节'} · 建议先手持探索，再将设备置台开始体感训练`;
    const keyboard = document.getElementById('btn-keyboard-direct');
    if (keyboard) {
      const keyboardAllowed = ['city', 'fantasy'].includes(mode?.theme);
      keyboard.hidden = !keyboardAllowed;
      const fantasy = mode?.theme === 'fantasy';
      const step = keyboard.querySelector('.interaction-step');
      const title = keyboard.querySelector('b');
      const description = keyboard.querySelector('small');
      const note = keyboard.querySelector('em');
      if (step) step.textContent = fantasy ? '测试模式' : '赛车专用';
      if (title) title.textContent = fantasy ? '键盘跑酷' : '键盘驾驶';
      if (description) description.textContent = fantasy
        ? 'A/D 换道，W/Space 跳跃，S 滑行'
        : 'WASD / 方向键驾驶完整闭环赛道';
      if (note) note.textContent = '无需开启摄像头';
    }
  }

  bindInteractionFlow({ getMode, onExplore, onTabletop, onKeyboard, onTabletopReady }) {
    const exploreButton = document.getElementById('btn-handheld-explore');
    const tabletopButton = document.getElementById('btn-tabletop-direct');
    const keyboardButton = document.getElementById('btn-keyboard-direct');
    exploreButton?.addEventListener('click', () => { onExplore?.(); this.show('explore'); });
    tabletopButton?.addEventListener('click', () => { onTabletop?.(); this.show('tabletop'); });
    keyboardButton?.addEventListener('click', () => onKeyboard?.());

    let explorationDone = false;
    const stage = document.getElementById('sensor-stage');
    const finishExplore = () => {
      if (explorationDone) return;
      explorationDone = true;
      this._setExploreProgress(100);
      const button = document.getElementById('btn-to-tabletop');
      if (button) button.disabled = false;
      const prompt = document.getElementById('sensor-prompt');
      if (prompt) prompt.textContent = '元境视角已稳定，可以将设备放到支架上了';
    };
    this._finishExplore = finishExplore;
    document.getElementById('btn-to-tabletop')?.addEventListener('click', () => {
      onTabletop?.();
      this.showTabletopCheck();
    });
    document.getElementById('btn-skip-explore')?.addEventListener('click', () => {
      onTabletop?.();
      this.showTabletopCheck();
    });

    let dragging = false;
    let startX = 0;
    stage?.addEventListener('pointerdown', (event) => { dragging = true; startX = event.clientX; stage.setPointerCapture?.(event.pointerId); });
    stage?.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const distance = Math.min(100, Math.abs(event.clientX - startX));
      this._setExploreProgress(Math.round(distance));
      if (distance >= 72) finishExplore();
    });
    stage?.addEventListener('pointerup', () => { dragging = false; });

    const checks = ['check-device-fixed', 'check-space-clear', 'check-body-ready'].map((id) => document.getElementById(id));
    const updateChecks = () => {
      const confirm = document.getElementById('btn-tabletop-confirm');
      if (confirm) confirm.disabled = !checks.every((check) => check?.checked);
    };
    checks.forEach((check) => check?.addEventListener('change', updateChecks));
    document.getElementById('btn-tabletop-confirm')?.addEventListener('click', () => onTabletopReady?.(getMode?.()));
  }

  startHandheldExplore(onComplete) {
    this._exploreCompleteCallback = onComplete;
    this._setExploreProgress(0);
    const title = document.getElementById('explore-title');
    if (title) title.textContent = '探索章节入口';
    const button = document.getElementById('btn-to-tabletop');
    if (button) button.disabled = true;
    const prompt = document.getElementById('sensor-prompt');
    if (prompt) prompt.textContent = '向左右倾斜，或拖动此区域，让元境碎片重新对齐';
    this._startOrientationExplore();
  }

  _setExploreProgress(value) {
    const progress = Math.max(0, Math.min(100, value));
    const fill = document.getElementById('sensor-meter-fill');
    const output = document.getElementById('sensor-meter-value');
    if (fill) fill.style.width = `${progress}%`;
    if (output) output.textContent = `${progress}%`;
    const stage = document.getElementById('sensor-stage');
    if (stage) stage.style.setProperty('--sensor-shift', `${(50 - progress) * 0.12}px`);
    if (progress >= 100) this._exploreCompleteCallback?.();
  }

  _startOrientationExplore() {
    const status = document.getElementById('sensor-status');
    if (!('DeviceOrientationEvent' in window)) {
      if (status) status.textContent = '触控模拟模式';
      return;
    }
    if (status) status.textContent = '方向传感器就绪';
    let stability = 0;
    let lastGamma = null;
    const handle = (event) => {
      if (this.current !== 'explore') return;
      const gamma = Number(event.gamma);
      if (!Number.isFinite(gamma)) return;
      const delta = lastGamma == null ? 10 : Math.abs(gamma - lastGamma);
      lastGamma = gamma;
      stability = Math.max(0, Math.min(100, stability + (Math.abs(gamma) < 9 && delta < 2.5 ? 2.2 : -0.8)));
      this._setExploreProgress(Math.round(stability));
      if (stability >= 100) {
        window.removeEventListener('deviceorientation', handle);
        this._finishExplore?.();
      }
    };
    window.addEventListener('deviceorientation', handle);
  }

  showTabletopCheck() {
    ['check-device-fixed', 'check-space-clear', 'check-body-ready'].forEach((id) => {
      const input = document.getElementById(id);
      if (input) input.checked = false;
    });
    const confirm = document.getElementById('btn-tabletop-confirm');
    if (confirm) confirm.disabled = true;
    this.show('tabletop');
  }

  setLoading(title, sub) {
    if (title != null) document.getElementById('loading-title').textContent = title;
    if (sub != null) document.getElementById('loading-sub').textContent = sub;
    document.getElementById('loading-error').textContent = '';
  }

  showError(msg) {
    document.getElementById('loading-error').textContent = msg;
  }

  showReport(report) {
    const title = document.getElementById('report-title');
    const subtitle = document.getElementById('report-subtitle');
    const badge = document.getElementById('report-badge');
    const card = document.querySelector('.theme-report-card');
    document.getElementById('report-score').textContent = report.score;
    if (title) title.textContent = report.title || '本次挑战完成';
    if (subtitle) subtitle.textContent = report.subtitle || '你的表现已记录';
    if (badge) badge.textContent = report.badge || '主题成绩单';
    if (card) {
      card.dataset.theme = report.theme || '';
      card.classList.remove('theme-city', 'theme-fantasy', 'theme-ninja');
      if (report.theme) card.classList.add(`theme-${report.theme}`);
    }

    const grid = document.getElementById('report-grid');
    grid.innerHTML = '';

    const meta = document.createElement('div');
    meta.className = 'metric';
    meta.style.gridColumn = '1 / -1';
    const mins = Math.floor(report.durationSec / 60);
    const secs = report.durationSec % 60;
    const analysisLabel = report.analysisSource === 'ai'
      ? `AI 结构化评分 · ${report.analysisModel || this.agentModelLabel} · 可信度 ${Math.round((report.analysisConfidence || 0) * 100)}%`
      : '本地评分回退 · AI 结果不可用或未配置';
    meta.innerHTML = `
      <div class="m-label">${escapeHtml(analysisLabel)}</div>
      <div class="m-value">${mins ? mins + ' 分 ' : ''}${secs} 秒 · ${Math.max(0, Number(report.totalActions) || 0)} 个 · ×${Math.max(0, Number(report.maxCombo) || 0)}${report.grade ? ` · ${escapeHtml(report.grade)} 级` : ''}</div>`;
    grid.appendChild(meta);

    (report.metrics || []).forEach((m) => {
      const el = document.createElement('div');
      el.className = 'metric';
      el.innerHTML = `
        <div class="m-label">${escapeHtml(m.label)}</div>
        <div class="m-value">${escapeHtml(m.value)}</div>
        <div class="bar"><i style="width:${Math.max(4, Math.min(100, m.pct))}%"></i></div>`;
      grid.appendChild(el);
    });

    const advice = document.getElementById('report-advice');
    const growth = report.growth;
    const worldChanges = growth?.impact?.messages?.length ? `<div class="world-impact-list">${growth.impact.messages.map((message) => `<span>${escapeHtml(message)}</span>`).join('')}</div>` : '';
    const growthFeedback = growth
      ? `<div class="growth-reward"><b>元境获得 +${growth.earned} 活力</b><span>${growth.stage > growth.previousStage ? '新的世界阶段已解锁，浮岛正在发生变化。' : `累计 ${Math.round(growth.growth.vitality)} 活力 · 连续训练 ${growth.growth.streak} 天`}</span>${worldChanges}</div>`
      : '';
    advice.innerHTML = '<div class="agent-advice-title"><span class="poseverse-mini-orb"></span><b>PoseVerse Agent 短评</b></div>' +
      (report.advice || []).map((t) => `<div>· ${escapeHtml(t)}</div>`).join('') + growthFeedback +
      '<div class="health-disclaimer">本回执仅用于健康活动辅助，不提供疾病诊断或治疗建议。若感到疼痛或明显不适，请停止训练并休息。</div>';

    const evidence = report.agentDecisionEvidence;
    const events = evidence?.safetyEvents || [];
    const summary = document.getElementById('agent-decision-summary');
    const eventList = document.getElementById('agent-decision-events');
    if (summary) summary.textContent = `计划裁决：${evidence?.planDecision?.source === 'ai' ? `${this.agentModelLabel} 建议经本地规则复核` : '本地安全规则生成'}；安全事件 ${events.length} 次；动态降级 ${evidence?.adjustmentLevel || 0} 次。`;
    if (eventList) eventList.innerHTML = events.length ? events.map((event) => `<div class="decision-event"><b>${escapeHtml(event.ruleId)} · ${event.action === 'pause' ? '硬暂停' : event.action === 'exit' ? '退出' : event.action === 'adjust' ? '动态降级' : '阻止'}</b><span>${escapeHtml(event.reason)}</span><em>AI ${event.aiOverrideAllowed ? '可参与建议' : '不可覆盖'}</em></div>`).join('') : '<div class="decision-event safe"><b>安全规则正常</b><span>本次训练未触发硬暂停、退出或动态降级。</span></div>';

    this.show('report');
  }

  bindReport(onAgain, onHome) {
    document.getElementById('btn-again').addEventListener('click', onAgain);
    document.getElementById('btn-home').addEventListener('click', onHome);
  }

  bindReady(onStart) {
    document.getElementById('btn-start-game').addEventListener('click', onStart);
  }

  bindPause({ onToggle, onResume, onRestart, onExit }) {
    document.getElementById('game-pause-button')?.addEventListener('click', onToggle);
    document.getElementById('btn-pause-resume')?.addEventListener('click', onResume);
    document.getElementById('btn-pause-restart')?.addEventListener('click', onRestart);
    document.getElementById('btn-pause-exit')?.addEventListener('click', onExit);
  }

  showPause(paused) {
    const overlay = document.getElementById('game-pause-overlay');
    if (overlay) overlay.hidden = !paused;
    const button = document.getElementById('game-pause-button');
    if (button) {
      button.textContent = paused ? '▶' : 'Ⅱ';
      button.title = paused ? '继续游戏（Esc）' : '暂停游戏（Esc）';
      button.setAttribute('aria-label', paused ? '继续游戏' : '暂停游戏');
    }
    if (paused) document.getElementById('btn-pause-resume')?.focus();
  }

  setGameControlsVisible(visible) {
    const button = document.getElementById('game-pause-button');
    if (button) button.hidden = !visible;
    const weather = document.getElementById('weather-cycle-button');
    if (weather) weather.hidden = !visible || weather.dataset.racing !== 'true';
    if (!visible) this.showPause(false);
  }
}
