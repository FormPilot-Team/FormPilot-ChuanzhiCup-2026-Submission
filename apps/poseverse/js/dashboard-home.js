import { MetaverseStateStore, profileForMetaverseState } from './metaverse-state.js';

export function summarizeDailyTasks(tasks = []) {
  const normalized = tasks
    .map((task) => ({
      label: String(task?.label || '').trim(),
      value: String(task?.value || '').trim(),
      complete: task?.complete === true,
    }))
    .filter((task) => task.label);
  if (!normalized.length) return '今天没有新任务，先轻松活动一下吧。';
  const completed = normalized.filter((task) => task.complete).length;
  if (completed === normalized.length) return `${normalized.length} 项任务全部完成，今天表现真棒！`;
  return `已完成 ${completed}/${normalized.length} 项，再完成 ${normalized.length - completed} 项就达成今日目标。`;
}

export function bindHomeDashboard() {
  const root = document.querySelector('[data-home-dashboard]');
  if (!root || root.dataset.bound === 'true') return;
  root.dataset.bound = 'true';
  const stateStore = new MetaverseStateStore();

  const toast = root.querySelector('.dashboard-toast');
  const toastText = toast?.querySelector('span');
  const companionTitle = root.querySelector('.companion-copy b');
  const companionMessage = root.querySelector('.companion-copy span');
  const companionCopy = root.querySelector('.companion-copy');
  const taskCard = root.querySelector('[data-daily-task-card]');
  const taskToggle = root.querySelector('[data-daily-task-toggle]');
  const taskAssistant = root.querySelector('[data-daily-task-assistant]');
  const robotActionsToggle = root.querySelector('[data-robot-actions-toggle]');
  const robotActionsMore = root.querySelector('#companion-actions-more');
  const dailyTaskMessage = summarizeDailyTasks([...root.querySelectorAll('[data-daily-task]')].map((task) => ({
    label: task.dataset.taskLabel,
    value: task.dataset.taskValue,
    complete: task.dataset.taskComplete === 'true',
  })));
  const companionActionTitles = {
    wave: '嗨，我在这里！',
    celebrate: '太棒啦！',
    stretch: '一起伸展吧',
    guide: '跟我来吧',
    listen: '我在认真听',
    surprised: '有新发现！',
  };
  let toastTimer = null;
  let companionTimer = null;
  const setRobotActionsExpanded = (expanded) => {
    if (!robotActionsToggle || !robotActionsMore) return;
    robotActionsToggle.setAttribute('aria-expanded', String(expanded));
    robotActionsMore.hidden = !expanded;
    taskAssistant?.classList.toggle('is-more-open', expanded);
  };
  const resetCompanionCopy = () => {
    if (!companionTitle || !companionMessage) return;
    companionCopy?.classList.remove('is-speaking');
    taskAssistant?.classList.remove('is-robot-speaking');
    if (taskCard?.classList.contains('is-assistant-open')) {
      companionTitle.textContent = '今日任务完成啦！';
      companionMessage.textContent = dailyTaskMessage;
      return;
    }
    companionTitle.textContent = '嗨，我在这里！';
    companionMessage.textContent = '今天也一起动起来吧。';
  };
  const setTaskAssistantOpen = (open) => {
    if (!taskCard || !taskToggle || !taskAssistant) return;
    taskCard.classList.toggle('is-assistant-open', open);
    taskToggle.setAttribute('aria-expanded', String(open));
    taskAssistant.setAttribute('aria-hidden', String(!open));
    taskAssistant.inert = !open;
    if (!open) setRobotActionsExpanded(false);
    clearTimeout(companionTimer);
    if (open) {
      root.querySelector('[data-robot-action="guide"]')?.click();
      resetCompanionCopy();
      showToast('机器人已为你播报今日任务');
    } else {
      resetCompanionCopy();
    }
  };
  taskToggle?.addEventListener('click', () => {
    setTaskAssistantOpen(!taskCard?.classList.contains('is-assistant-open'));
  });
  robotActionsToggle?.addEventListener('click', () => {
    setRobotActionsExpanded(robotActionsToggle.getAttribute('aria-expanded') !== 'true');
  });
  robotActionsMore?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    setRobotActionsExpanded(false);
    requestAnimationFrame(() => robotActionsToggle?.focus());
  });
  const showToast = (message) => {
    if (!toast || !toastText) return;
    clearTimeout(toastTimer);
    toastText.textContent = message;
    toast.hidden = false;
    toast.classList.remove('show');
    requestAnimationFrame(() => toast.classList.add('show'));
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
  };

  const menuButton = root.querySelector('[data-dashboard-menu]');
  const setMenuOpen = (open) => {
    root.classList.toggle('sidebar-open', open);
    menuButton?.setAttribute('aria-expanded', String(open));
    menuButton?.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
  };
  menuButton?.addEventListener('click', () => setMenuOpen(!root.classList.contains('sidebar-open')));

  root.querySelectorAll('[data-home-nav]').forEach((button) => {
    button.addEventListener('click', () => {
      const label = button.dataset.homeNav;
      if (button.classList.contains('dashboard-nav-item')) {
        root.querySelectorAll('.dashboard-nav-item').forEach((item) => {
          item.classList.toggle('active', item === button);
          item.removeAttribute('aria-current');
        });
        button.setAttribute('aria-current', 'page');
      }
      setMenuOpen(false);
      window.dispatchEvent(new CustomEvent('poseverse:dashboard-navigate', { detail: { label } }));
      showToast(label === '元境首页' ? '已回到元境首页' : `已进入${label}`);
    });
  });

  const selectTab = (tab) => {
    if (!tab) return;
    root.querySelectorAll('[data-home-tab]').forEach((item) => item.setAttribute('aria-selected', String(item === tab)));
    const main = root.querySelector('#dashboard-main');
    if (main) main.dataset.view = tab.dataset.homeTab;
    window.dispatchEvent(new CustomEvent('poseverse:dashboard-tab', { detail: { label: tab.dataset.homeTab } }));
    showToast(`已切换到${tab.dataset.homeTab}视图`);
  };
  root.querySelectorAll('[data-home-tab]').forEach((tab) => tab.addEventListener('click', () => selectTab(tab)));
  root.querySelectorAll('[data-home-tab-trigger]').forEach((trigger) => {
    trigger.addEventListener('click', () => selectTab(root.querySelector(`[data-home-tab="${trigger.dataset.homeTabTrigger}"]`)));
  });

  const energyValue = root.querySelector('#home-energy-value');
  const energyFill = root.querySelector('#home-energy-fill');
  const energyTrack = energyFill?.parentElement;
  const statusLabel = root.querySelector('#home-status-label');
  const statusCopy = root.querySelector('#home-status-copy');
  const sceneCopy = root.querySelector('#home-scene-copy');
  const radar = root.querySelector('#home-radar-shape');
  const radarDesc = root.querySelector('#radar-desc');
  const metricNodes = {
    shoulder: root.querySelector('#home-shoulder-value'),
    core: root.querySelector('#home-core-value'),
    balance: root.querySelector('#home-balance-value'),
  };
  const radarLabels = {
    shoulder: root.querySelector('#home-radar-shoulder'),
    core: root.querySelector('#home-radar-core'),
    balance: root.querySelector('#home-radar-balance'),
    mobility: root.querySelector('#home-radar-mobility'),
    stability: root.querySelector('#home-radar-stability'),
  };
  const metricRows = {};
  root.querySelectorAll('.metric-row').forEach((row) => {
    metricRows[row.dataset.metric] = {
      value: row.querySelector('.metric-value'),
      fill: row.querySelector('.metric-bar i'),
    };
  });
  const applyState = (key, { persist = true, announce = false } = {}) => {
    const state = profileForMetaverseState(key);
    root.dataset.status = state.key;
    root.querySelectorAll('[data-home-state]').forEach((item) => {
      const active = item.dataset.homeState === state.key;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    if (energyValue) energyValue.textContent = String(state.energy);
    if (energyFill) energyFill.style.width = `${state.energy}%`;
    if (energyTrack) energyTrack.setAttribute('aria-label', `身体能量 ${state.energy} / 100`);
    if (statusLabel) statusLabel.textContent = state.label;
    if (statusCopy) statusCopy.textContent = state.copy;
    if (sceneCopy) sceneCopy.textContent = state.sceneCopy;
    if (radar) radar.setAttribute('points', state.radar);
    Object.entries(metricNodes).forEach(([name, node]) => { if (node) node.textContent = String(state.metrics[name]); });
    if (radarLabels.shoulder) radarLabels.shoulder.textContent = `肩颈 ${state.metrics.shoulder}`;
    if (radarLabels.core) radarLabels.core.textContent = `核心 ${state.metrics.core}`;
    if (radarLabels.balance) radarLabels.balance.textContent = `平衡 ${state.metrics.balance}`;
    if (radarLabels.mobility) radarLabels.mobility.textContent = `活动度 ${state.metrics.mobility}`;
    if (radarLabels.stability) radarLabels.stability.textContent = `稳定性 ${state.metrics.stability}`;
    Object.entries(metricRows).forEach(([name, refs]) => {
      const value = state.metrics[name];
      if (!Number.isFinite(value) || !refs) return;
      if (refs.value) refs.value.textContent = String(value);
      if (refs.fill) refs.fill.style.width = `${value}%`;
    });
    if (radarDesc) radarDesc.textContent = `肩颈 ${state.metrics.shoulder}，左右平衡 ${state.metrics.balance}，活动度 ${state.metrics.mobility}，稳定性 ${state.metrics.stability}，核心力量 ${state.metrics.core}。`;
    root.querySelector('[data-world-hotspot^="肩颈活力"]')?.setAttribute('data-world-hotspot', `肩颈活力 ${state.metrics.shoulder}`);
    root.querySelector('[data-world-hotspot^="核心稳定"]')?.setAttribute('data-world-hotspot', `核心稳定 ${state.metrics.core}`);
    root.querySelector('[data-world-hotspot^="左右平衡"]')?.setAttribute('data-world-hotspot', `左右平衡 ${state.metrics.balance}`);
    if (persist) stateStore.save({ key: state.key, source: 'dashboard' });
    if (announce) showToast(`当前体感已更新为${state.label}`);
    return state;
  };

  root.querySelectorAll('[data-home-state]').forEach((button) => {
    button.addEventListener('click', () => {
      const state = applyState(button.dataset.homeState, { announce: true });
      window.dispatchEvent(new CustomEvent('poseverse:home-state', { detail: state }));
    });
  });
  window.addEventListener('poseverse:home-state', (event) => {
    applyState(event.detail?.key, { persist: true });
  });
  applyState(stateStore.load().key, { persist: false });

  root.querySelectorAll('[data-world-hotspot]').forEach((button) => {
    button.addEventListener('click', () => showToast(button.dataset.worldHotspot));
  });
  window.addEventListener('poseverse:island-hotspot', (event) => {
    showToast(event.detail?.label || '元境状态已更新');
  });
  window.addEventListener('poseverse:robot-message', (event) => {
    if (!companionTitle || !companionMessage) return;
    clearTimeout(companionTimer);
    const action = event.detail?.action;
    companionTitle.textContent = companionActionTitles[action] || '我在这里';
    companionMessage.textContent = event.detail?.message || 'PoseVerse 助手已就绪';
    companionCopy?.classList.remove('is-speaking');
    taskAssistant?.classList.remove('is-robot-speaking');
    requestAnimationFrame(() => {
      companionCopy?.classList.add('is-speaking');
      taskAssistant?.classList.add('is-robot-speaking');
    });
    companionTimer = setTimeout(resetCompanionCopy, 4200);
  });

  root.querySelectorAll('[data-start-session]').forEach((button) => {
    button.addEventListener('click', () => {
      const chapter = button.dataset.startSession || '今日训练';
      sessionStorage.setItem('poseverse-preferred-chapter', chapter);
      sessionStorage.setItem('poseverse-selected-game', chapter);
      showToast(`已选择${chapter}，正在进入状态校验`);
      setTimeout(() => document.getElementById('btn-to-status')?.click(), 420);
    });
  });

  const search = root.querySelector('.dashboard-search input');
  search?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const query = search.value.trim();
    showToast(query ? `正在搜索“${query}”` : '输入训练、游戏或报告名称开始搜索');
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && root.classList.contains('sidebar-open')) setMenuOpen(false);
    if (event.key === 'Escape' && taskCard?.classList.contains('is-assistant-open')) setTaskAssistantOpen(false);
  });
}
