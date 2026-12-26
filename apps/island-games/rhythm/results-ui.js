import {
  formatResultScore,
  RESULT_COUNT_DELAY_MS,
  RESULT_COUNT_DURATION_MS,
} from './result-summary.js';
const dialog = document.createElement('dialog');
dialog.className = 'result-dialog';
dialog.setAttribute('aria-labelledby', 'result-title');
dialog.innerHTML = /* HTML */ `
  <div class="result-heading">
    <div>
      <small>练习完成</small>
      <h2 id="result-title">练习完成</h2>
      <p class="result-song"></p>
    </div>
    <button class="result-close" aria-label="关闭结算">×</button>
  </div>
  <div class="result-layout">
    <section class="result-art">
      <div class="result-model-slot"></div>
      <div class="result-rank" aria-label="等级"></div>
      <span>完成等级</span>
    </section>
    <section class="result-numbers">
      <small>本次得分</small>
      <strong class="result-score">000000</strong>
      <p class="result-best"></p>
      <div class="result-metrics">
        <div>
          <small>最高连击</small>
          <b class="result-combo"></b>
        </div>
        <div>
          <small>完成度</small>
          <b class="result-completion"></b>
        </div>
      </div>
      <div class="result-grades"></div>
    </section>
  </div>
  <footer>
    <span class="result-audio-status"></span>
    <button class="result-home">回到主页</button>
    <button class="result-setup">返回设置</button>
    <button class="result-replay primary">再玩一次 ↗</button>
  </footer>
`;
document.body.append(dialog);
const audio = new Audio(
  globalThis.RHYTHM_RESULT_AUDIO ||
    new URL('./audio/result-victory.mp3', import.meta.url).href,
);
audio.volume = 0.28;
audio.preload = 'metadata';
let animation = 0,
  deadline = 0,
  model = null,
  home = null,
  next = null,
  focus = null,
  generation = 0;
const find = (s) => dialog.querySelector(s);
function dotText(el, value, pitch) {
  value = String(value);
  el.setAttribute('aria-label', value);
  if (!window.Lattice) {
    el.textContent = value;
    return;
  }
  let canvas = el.querySelector('canvas'),
    label = el.querySelector('span');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    label = document.createElement('span');
    label.className = 'result-sr';
    el.replaceChildren(label, canvas);
  }
  label.textContent = value;
  const width = (value.length * 6 - 1) * pitch,
    height = 7 * pitch,
    dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.ceil(width * dpr);
  canvas.height = Math.ceil(height * dpr);
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#e8dcff';
  for (let k = 0; k < value.length; k++) {
    const glyph = window.Lattice.sets.matrixText(value[k], 1);
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 5; x++)
        if (glyph.on(x, y)) {
          ctx.beginPath();
          ctx.arc(
            (k * 6 + x + 0.5) * pitch,
            (y + 0.5) * pitch,
            pitch * 0.36,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
  }
}
const paintScore = (value) =>
  dotText(
    find('.result-score'),
    formatResultScore(value),
    matchMedia('(max-width:650px)').matches ? 6 : 9,
  );

function restore() {
  if (model && home) {
    if (home.moveBefore && model.isConnected)
      home.moveBefore(model, next?.parentNode === home ? next : null);
    else home.insertBefore(model, next?.parentNode === home ? next : null);
  }
  model = home = next = null;
}
function close({ notify = true } = {}) {
  generation++;
  cancelAnimationFrame(animation);
  clearTimeout(deadline);
  audio.pause();
  audio.currentTime = 0;
  document.dispatchEvent(
    new CustomEvent('rhythm-result-audio', { detail: null }),
  );
  if (dialog.open) dialog.close();
  restore();
  if (notify) document.dispatchEvent(new Event('rhythm-result-closed'));
  focus?.focus?.();
}
function show(data) {
  close({ notify: false });
  const token = ++generation;
  focus = document.activeElement;
  find('.result-song').textContent =
    data.levelName +
    ' · ' +
    ({
      easy: '简单',
      normal: '普通',
      hard: '困难',
      'hand-easy': '手势 · 简单',
      'hand-normal': '手势 · 普通',
      'hand-hard': '手势 · 困难',
    }[data.difficulty] || '普通');
  dotText(find('.result-rank'), data.rank, 17);
  find('.result-combo').textContent = data.maxCombo;
  find('.result-completion').textContent =
    (Math.floor(data.completion * 100) / 100).toFixed(2) + '%';
  find('.result-best').textContent =
    data.previousBest === null
      ? '首次完成 · 创造你的记录'
      : '此前最高分  ' + formatResultScore(data.previousBest);
  paintScore(0);
  find('.result-grades').replaceChildren(
    ...Object.entries(data.counts).map(([grade, count]) => {
      const row = document.createElement('div');
      row.dataset.grade = grade;
      const label = document.createElement('span'),
        value = document.createElement('b');
      label.textContent = grade;
      value.textContent = count;
      row.append(label, value);
      return row;
    }),
  );
  model = document.querySelector('.stage > .lattice-hero');
  if (model) {
    home = model.parentElement;
    next = model.nextSibling;
    const slot = find('.result-model-slot');
    if (slot.moveBefore) slot.moveBefore(model, null);
    else slot.append(model);
  }
  dialog.showModal();
  find('.result-close').focus();
  const begin = performance.now() + RESULT_COUNT_DELAY_MS;
  const finish = () => {
    paintScore(data.score);
    cancelAnimationFrame(animation);
  };
  const tick = (now) => {
    if (token !== generation) return;
    const p = Math.max(
      0,
      Math.min(1, (now - begin) / RESULT_COUNT_DURATION_MS),
    );
    paintScore(Math.floor(data.score * (1 - (1 - p) ** 3)));
    if (p < 1) animation = requestAnimationFrame(tick);
    else finish();
  };
  animation = requestAnimationFrame(tick);
  deadline = setTimeout(finish, 4000);
  audio.currentTime = 0;
  find('.result-audio-status').textContent = '结算音乐';
  document.dispatchEvent(
    new CustomEvent('rhythm-result-audio', { detail: audio }),
  );
  audio.play().catch(() => {
    if (token === generation)
      find('.result-audio-status').textContent = '点击此处播放结算音乐';
  });
}
find('.result-audio-status').addEventListener('click', () => {
  if (dialog.open) audio.play().catch(() => {});
});
find('.result-close').addEventListener('click', close);
find('.result-replay').addEventListener('click', () => {
  close();
  document.dispatchEvent(new Event('rhythm-result-replay'));
});
dialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  close();
});
document.addEventListener('rhythm-result', (event) => show(event.detail));
document.addEventListener('rhythm-result-dismiss', close);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && dialog.open) {
    event.preventDefault();
    close();
  }
});
window.addEventListener('message', (event) => {
  if (
    event.origin === location.origin &&
    event.source === model?.querySelector('iframe')?.contentWindow &&
    event.data?.type === 'rhythm-escape'
  )
    close();
});

for (const screen of ['home', 'setup'])
  find('.result-' + screen).addEventListener('click', () => {
    close();
    document.dispatchEvent(
      new CustomEvent('rhythm-flow-navigate', { detail: screen }),
    );
  });
