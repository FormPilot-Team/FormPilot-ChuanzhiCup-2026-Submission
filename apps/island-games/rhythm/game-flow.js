import { cameraGuide } from './camera-guide.js';
import { mountCameraPanel } from './camera-panel.js';
import { revealScreen } from './screen-reveal.js';
// Navigation only: scoring and camera logic remain in game.js.
const body = document.body;
const bar = document.createElement('div');
bar.className = 'flow-navigation';
bar.innerHTML = /* HTML */ `
  <button data-go="home">主页</button>
  <button data-go="setup">模式设置</button>
  <button data-go="settings">全局设置</button>
  <button data-go="records">本机最高分</button>
`;
document.querySelector('main').prepend(bar);
function show(screen) {
  document
    .querySelectorAll('.flow-navigation [aria-current]')
    .forEach((b) => b.removeAttribute('aria-current'));
  body.dataset.flowScreen = screen;
  syncHomeModel();
  revealScreen(document, screen, {
    reduced:
      body.classList.contains('reduce-feedback') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches,
  });
  if (screen === 'records' || screen === 'home') refreshRecords();
  document
    .querySelector('[data-go="' + screen + '"]')
    ?.setAttribute('aria-current', 'page');
  scrollTo({ top: 0, behavior: 'instant' });
}
bar.addEventListener('click', (e) => {
  const screen = e.target.closest('[data-go]')?.dataset.go;
  if (!screen) return;
  const editor = document.querySelector('.chart-editor');
  if (editor && !editor.hidden) {
    editor.querySelector('[data-action=close]').click();
    if (!editor.hidden) return;
  }
  document.dispatchEvent(
    new CustomEvent('rhythm-flow-navigate', { detail: screen }),
  );
});
document.querySelectorAll('nav button[data-mode]').forEach((b) =>
  b.addEventListener('click', () => {
    show('setup');
    document.dispatchEvent(new Event('rhythm-setup-enter'));
  }),
);
document.addEventListener('rhythm-flow-play', () => show('play'));
document.addEventListener('rhythm-result', () => show('result'));
document.addEventListener('rhythm-result-replay', () => show('setup'));
document.addEventListener('rhythm-result-closed', () => {
  if (body.dataset.flowScreen === 'result') show('setup');
});
queueMicrotask(() => show('home'));

document.addEventListener('rhythm-flow-navigate', (event) => {
  if (
    ['home', 'setup', 'history', 'settings', 'records'].includes(
      event.detail,
    )
  )
    show(event.detail);
});

const settings = document.createElement('section');
settings.className = 'flow-settings';
settings.innerHTML =
  '<h1>全局设置</h1>' +
  '<p>音量和动效对所有关卡生效。</p>' +
  '<p class="settings-message" role="status"></p>';
document.querySelector('main').append(settings);
function attachSettings() {
  const controls = document.querySelector('.feedback-controls');
  if (!controls) return false;
  settings.append(controls);
  for (const input of controls.querySelectorAll('input')) {
    let stored;
    try {
      stored = JSON.parse(
        localStorage.getItem('rhythm-setting:' + input.id) || 'null',
      );
    } catch {}
    if (input.type === 'checkbox' && typeof stored === 'boolean')
      input.checked = stored;
    else if (input.type === 'range' && Number.isFinite(stored))
      input.value = Math.min(
        Number(input.max),
        Math.max(Number(input.min), stored),
      );
    input.dispatchEvent(
      new Event(input.type === 'checkbox' ? 'change' : 'input', {
        bubbles: true,
      }),
    );
    input.addEventListener(
      input.type === 'checkbox' ? 'change' : 'input',
      () => {
        try {
          localStorage.setItem(
            'rhythm-setting:' + input.id,
            JSON.stringify(
              input.type === 'checkbox'
                ? input.checked
                : Number(input.value),
            ),
          );
        } catch {
          settings.querySelector('.settings-message').textContent =
            '偏好暂不能保存，当前设置仍可使用';
        }
      },
    );
  }
  return true;
}
if (!attachSettings()) {
  const observer = new MutationObserver(() => {
    if (attachSettings()) observer.disconnect();
  });
  observer.observe(document.querySelector('main'), {
    childList: true,
    subtree: true,
  });
}

const records = document.createElement('section');
records.className = 'flow-records';
records.innerHTML =
  '<h1>本机各关最高分</h1><p>只统计当前浏览器保存的记录，不是联网排行榜；不同音乐分数不直接代表难度。</p><ol></ol>';
document.querySelector('main').append(records);
const summary = document.createElement('p');
summary.className = 'flow-summary';
records.insertBefore(summary, records.querySelector('ol'));
const historyPattern = new RegExp(
  '^rhythm-history:' +
    '(daily|minzheng|balance|jump|custom|handdance|handmove):([0-9]+)$',
);
document.addEventListener('rhythm-library-ready', () => {
  if (body.dataset.flowScreen === 'records') refreshRecords();
});
function refreshRecords() {
  const list = records.querySelector('ol');
  list.replaceChildren();
  const scores = [];
  let count = 0,
    total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i),
        match = historyPattern.exec(key || '');
      if (!match) continue;
      let entries;
      try {
        entries = JSON.parse(localStorage.getItem(key));
      } catch {
        continue;
      }
      if (!Array.isArray(entries)) continue;
      const valid = entries.filter(
        (v) => v && Number.isFinite(v.score) && v.score >= 0,
      );
      if (!valid.length) continue;
      valid.sort((a, b) => b.score - a.score);
      count++;
      total += valid.length;
      const detail = { mode: match[1], slot: Number(match[2]) };
      document.dispatchEvent(new CustomEvent('rhythm-level-info', { detail }));
      scores.push({ ...detail.info, score: valid[0].score });
    }
    scores.sort((a, b) =>
      a.path.localeCompare(b.path, 'zh-CN') ||
      a.number.localeCompare(b.number, 'zh-CN', { numeric: true }),
    );
    for (const entry of scores) {
      const row = document.createElement('li');
      const path = document.createElement('small');
      const title = document.createElement('strong');
      const points = document.createElement('b');
      path.textContent = entry.path;
      title.textContent = entry.number + ' · ' + entry.name;
      points.textContent = entry.score.toLocaleString('zh-CN') + ' 分';
      row.append(path, title, points);
      list.append(row);
    }
  } catch {
    summary.textContent = '本机记录暂不可读取';
    return;
  }
  summary.textContent =
    '已完成 ' + count + ' 个关卡 · 保存 ' + total + ' 条游玩记录';
  if (!count) {
    const row = document.createElement('li');
    row.textContent = '暂无记录，选择模式开始第一局';
    list.append(row);
  }
}

const framing = document.querySelector('.framing-guide'),
  originalFraming = framing.innerHTML;

// Keep readiness and import errors visible while the gameplay stage is hidden.
const setupStatus = document.createElement('p');
setupStatus.className = 'flow-setup-status';
setupStatus.setAttribute('role', 'status');
setupStatus.setAttribute('aria-live', 'polite');
document.querySelector('aside').append(setupStatus);
const gameStatus = document.getElementById('status');
const reflectStatus = () => {
  setupStatus.textContent =
    gameStatus.textContent ||
    '选择关卡和难度，开启摄像头完成取景校准后开始。';
};
new MutationObserver(reflectStatus).observe(gameStatus, {
  childList: true,
  characterData: true,
  subtree: true,
});
reflectStatus();

function syncHomeModel() {
  const frame = document.querySelector('.homepage-model iframe');
  frame?.contentWindow?.postMessage(
    {
      type: 'rhythm-visibility',
      visible: body.dataset.flowScreen === 'home' && !document.hidden,
    },
    location.origin === 'null' ? '*' : location.origin,
  );
}
document
  .querySelector('.homepage-model iframe')
  ?.addEventListener('load', syncHomeModel);
document.addEventListener('visibilitychange', syncHomeModel);

function syncInputGuide() {
  framing.innerHTML = cameraGuide(
    body.dataset.activeMode,
    body.dataset.inputMode,
    originalFraming,
  );
}
new MutationObserver(syncInputGuide).observe(body, {
  attributes: true,
  attributeFilter: [
    'data-input-mode',
    'data-active-mode',
    'data-flow-screen',
  ],
});
syncInputGuide();

mountCameraPanel(document.querySelector('.camera-card'));
// Deployment marker: distinguishes a game-flow startup failure from a game.js failure.
