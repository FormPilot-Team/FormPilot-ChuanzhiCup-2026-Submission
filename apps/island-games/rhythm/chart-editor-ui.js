import { setPracticeRate } from './tempo-control.js';
import { HandChartJudge } from './hand-chart-judge.js';
import {
  resizeTimelineNote,
  timelineSelection,
} from './editor-gestures.js';
import { SpecialJudge } from './special-judge.js';
import { gameEvents } from './chart-editor-model.js';
import {
  createChart,
  validateChart,
  saveChart,
  loadMusicChart,
  updateEvent,
} from './chart-editor-model.js';
// UI edits data only; gameplay continues to use the existing judges.
export function mountChartEditor({
  host,
  getSource,
  onSave,
  onClose = () => {},
}) {
  const panel = document.createElement('section');
  panel.className = 'chart-editor';
  panel.hidden = true;
  panel.innerHTML = /* HTML */ `
    <header>
      <h2>音乐关卡编辑器</h2>
      <button type="button" data-action="close">关闭</button>
    </header>
    <p data-title></p>
    <div class="editor-toolbar">
      <button data-action="play">试听</button>
      <button data-action="undo">撤销</button>
      <button data-action="redo">重做</button>
      <label>
        定位（秒）
        <input
          data-field="seek"
          type="number"
          min="0"
          step="0.1"
          value="0"
        />
      </label>
      <button data-action="seek">定位</button>
      <label>
        缩放
        <input
          data-field="zoom"
          type="range"
          min="20"
          max="160"
          value="50"
        />
      </label>
      <label>
        <input data-field="drag" type="checkbox" />
        拖动音块
      </label>
    </div>
    <p>
      长条从起点到终点独占左右两侧。
      点击选中音块，拖动主体平移；拖动左右边缘调整长条（1–4秒），缩到最小恢复普通块。双击空白处插入当前类型；手机可开启拖动音块。
    </p>
    <div class="editor-scroll" tabindex="0" aria-label="可滚动的音乐时间轴">
      <div class="editor-timeline">
        <div class="editor-ruler"></div>
        <div class="editor-lane-highlight" aria-hidden="true"></div>
        <canvas class="editor-waveform" aria-label="音乐波形"></canvas>
        <div class="editor-lane-label">左</div>
        <div class="editor-lane-label right">右</div>
        <i class="editor-playhead"></i>
        <div class="editor-events"></div>
      </div>
    </div>
    <div class="editor-fields">
      <label>
        类型
        <select data-field="type">
          <option value="normal">普通音块</option>
          <option value="hold">平衡长条</option>
          <option value="jump">连跳音块（双侧）</option>
        </select>
      </label>
      <label>
        方向
        <select data-field="side">
          <option value="left">左</option>
          <option value="right">右</option>
        </select>
      </label>
      <label>
        时间（秒）
        <input
          data-field="at"
          type="number"
          min="0"
          step="0.025"
          value="3"
        />
      </label>
      <label>
        长条时长（秒）
        <input
          data-field="length"
          type="number"
          min="1"
          max="4"
          step="0.025"
          value="2"
        />
      </label>
      <button data-action="add">添加</button>
      <button data-action="update">更新选中</button>
      <button data-action="delete">删除选中</button>
    </div>
    <p
      role="status"
      aria-live="polite"
      data-errors
      role="status"
      aria-live="polite"
    ></p>
    <div class="editor-toolbar">
      <button data-action="preview">关卡预览</button>
      <button data-action="reset-auto">恢复自动谱面</button>
      <button data-action="save">保存谱面</button>
      <button data-action="game">保存并返回游玩</button>
      <span data-count></span>
    </div>
    <div class="editor-preview" hidden>
      <p>关卡预览 · 不计分 · 使用当前试听时间</p>
      <div class="editor-preview-track">
        <div class="editor-preview-line"></div>
        <div class="editor-preview-notes"></div>
      </div>
    </div>
    <audio preload="metadata"></audio>
  `;
  host.append(panel);
  const $ = (s) => panel.querySelector(s),
    field = (n) => $('[data-field="' + n + '"]'),
    audio = $('audio'),
    timeline = $('.editor-timeline'),
    scroll = $('.editor-scroll');
  let doc = null,
    key = '',
    selected = null,
    dirty = false,
    drag = null,
    playingFrame = 0,
    edgeScrollFrame = 0,
    serial = 0,
    previewJudge = null,
    waveform = null,
    undo = [],
    redo = [];
  const say = (message) => ($('[data-errors]').textContent = message);
  function checkpoint() {
    undo.push(structuredClone(doc));
    if (undo.length > 50) undo.shift();
    redo = [];
  }
  const mark = () => {
    dirty = true;
    previewJudge = null;
    $('.editor-preview').hidden = true;
    draw();
  };
  function syncSelection() {
    const n = doc.events.find((n) => n.id === selected);
    if (!n) return;
    field('type').value = n.type;
    field('side').value = n.side || 'left';
    field('at').value = n.at / 1000;
    audio.currentTime = n.at / 1000;
    field('length').value = ((n.end ?? n.at + 2000) - n.at) / 1000;
  }
  function draw() {
    if (!doc) return;
    const scale = Number(field('zoom').value);
    timeline.style.setProperty('--editor-second', scale + 'px');
    timeline.style.width =
      Math.max(scroll.clientWidth, (doc.duration / 1000) * scale) + 'px';
    const ruler = $('.editor-ruler');
    ruler.replaceChildren();
    for (let s = 0; s <= doc.duration / 1000; s += 5) {
      const tick = document.createElement('span');
      tick.textContent = s + 's';
      tick.style.left = s * scale + 'px';
      ruler.append(tick);
    }
    const layer = $('.editor-events');
    layer.replaceChildren();
    for (const n of doc.events) {
      const el = document.createElement('button');
      el.type = 'button';
      el.dataset.id = n.id;
      el.className =
        'editor-note ' +
        n.type +
        (n.side === 'right' ? ' right' : '') +
        (n.id === selected ? ' chosen' : '');
      el.style.left = (n.at / 1000) * scale + 'px';
      el.style.width =
        n.type === 'hold'
          ? Math.max(14, ((n.end - n.at) / 1000) * scale) + 'px'
          : '24px';
      el.textContent =
        n.type === 'jump'
          ? '左右'
          : (n.side === 'right' ? '右' : '左') +
            (n.type === 'hold' ? '·保持' : '');
      el.setAttribute('aria-pressed', String(n.id === selected));
      el.setAttribute(
        'aria-label',
        [
          n.type === 'jump' ? '双侧' : n.side === 'right' ? '右' : '左',
          n.type === 'hold'
            ? '长条'
            : n.type === 'jump'
              ? '连跳'
              : '普通音块',
          (n.at / 1000).toFixed(3) + '秒',
        ].join(' '),
      );
      for (const edge of ['left', 'right']) {
        const handle = document.createElement('span');
        handle.className = 'editor-edge ' + edge;
        handle.dataset.edge = edge;
        handle.setAttribute('aria-hidden', 'true');
        el.append(handle);
      }
      layer.append(el);
    }
    $('[data-count]').textContent =
      doc.events.length + ' 个音块' + (dirty ? ' · 未保存' : ' · 已保存');
    scroll.classList.toggle('drag-enabled', field('drag').checked);
    const result = validateChart(doc);
    say(result.ok ? '谱面有效' : result.errors.join('；'));
    if (!drag) drawWave();
    position();
  }
  function position() {
    timeline.dataset.selectedSide = field('side').value;
    const x = audio.currentTime * Number(field('zoom').value);
    $('.editor-playhead').style.left = x + 'px';
    drawPreview();
  }
  function drawWave() {
    const canvas = $('.editor-waveform');
    if (!waveform) return;
    canvas.width = Math.min(
      4096,
      Math.max(
        1,
        Math.round((doc.duration / 1000) * Number(field('zoom').value)),
      ),
    );
    canvas.height = 30;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, 30);
    ctx.strokeStyle = '#9ed6cb';
    ctx.beginPath();
    for (let i = 0; i < canvas.width; i++) {
      const value =
        waveform[
          Math.min(
            waveform.length - 1,
            Math.floor((i / canvas.width) * waveform.length),
          )
        ];
      ctx.moveTo(i, 15 - value * 14);
      ctx.lineTo(i, 15 + value * 14);
    }
    ctx.stroke();
  }
  async function loadWave(source) {
    const identity = source.musicId;
    waveform = null;
    let context;
    try {
      const bytes = await (await fetch(source.url)).arrayBuffer();
      context = new AudioContext();
      const decoded = await context.decodeAudioData(bytes);
      if (!doc || doc.musicId !== identity) return;
      const pcm = decoded.getChannelData(0),
        size = 2048,
        step = Math.max(1, Math.ceil(pcm.length / size)),
        values = [];
      for (let i = 0; i < pcm.length; i += step) {
        let peak = 0;
        for (let j = i; j < Math.min(pcm.length, i + step); j += 8)
          peak = Math.max(peak, Math.abs(pcm[j]));
        values.push(peak);
      }
      waveform = values;
      drawWave();
    } catch (error) {
      if (doc?.musicId === identity)
        say('波形暂不可用，仍可试听编辑：' + error.message);
    } finally {
      await context?.close();
    }
  }
  function drawPreview() {
    if (!previewJudge || $('.editor-preview').hidden) return;
    const layer = $('.editor-preview-notes');
    layer.replaceChildren();
    const now = audio.currentTime * 1000;
    for (const n of previewJudge.visible(now)) {
      const el = document.createElement('i');
      el.className =
        'preview-note ' + n.type + (n.side === 'right' ? ' right' : '');
      const head = (170 * (now - (n.at - 1800))) / 1800;
      el.style.top =
        (n.type === 'hold' ? (170 * (now - (n.end - 1800))) / 1800 : head) +
        'px';
      if (n.type === 'hold')
        el.style.height =
          Math.max(4, Math.min(174, head + 4) - parseFloat(el.style.top)) +
          'px';
      el.textContent =
        n.type === 'jump'
          ? '左右'
          : (n.side === 'right' ? '右' : '左') +
            (n.type === 'hold' ? '·保持' : '');
      layer.append(el);
    }
  }
  function animate() {
    position();
    if (!audio.paused) playingFrame = requestAnimationFrame(animate);
  }
  function stop() {
    audio.pause();
    cancelAnimationFrame(playingFrame);
    $('[data-action="play"]').textContent = '试听';
  }
  function persist() {
    const result = validateChart(doc);
    if (!result.ok) {
      say(result.errors.join('；'));
      return false;
    }
    try {
      saveChart(localStorage, key, doc);
      onSave(doc);
      dirty = false;
      draw();
      say('已保存 · 游戏将使用此谱面');
      return true;
    } catch (error) {
      say('保存失败：' + error.message);
      return false;
    }
  }
  function close() {
    if (dirty && !confirm('有未保存修改，确定关闭？')) return;
    stop();
    panel.hidden = true;
    onClose();
  }
  function entry() {
    const type = field('type').value,
      at =
        field('at').value.trim() === ''
          ? NaN
          : Number(field('at').value) * 1000;
    return {
      type,
      at,
      ...(type === 'jump' ? {} : { side: field('side').value }),
      ...(type === 'hold'
        ? {
            end:
              field('length').value.trim() === ''
                ? NaN
                : at + Number(field('length').value) * 1000,
          }
        : {}),
    };
  }
  panel.addEventListener('click', (e) => {
    if (
      e.target.closest('.editor-timeline') &&
      !e.target.closest('[data-id]')
    ) {
      selectTimeline(e);
      return;
    }
    const note = e.target.closest('[data-id]');
    if (note) {
      selected = note.dataset.id;
      syncSelection();
      draw();
      return;
    }
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'close') close();
    if (action === 'play') {
      if (audio.paused)
        audio
          .play()
          .then(() => {
            if (panel.hidden) {
              audio.pause();
              return;
            }
            $('[data-action="play"]').textContent = '暂停试听';
            animate();
          })
          .catch((error) => say('无法试听：' + error.message));
      else stop();
    }
    if (action === 'seek') {
      const t =
        field('seek').value.trim() === ''
          ? NaN
          : Number(field('seek').value);
      if (Number.isFinite(t) && t >= 0 && t <= doc.duration / 1000) {
        audio.currentTime = t;
        position();
        scroll.scrollLeft = Math.max(
          0,
          t * Number(field('zoom').value) - scroll.clientWidth / 2,
        );
      } else say('定位超出音乐范围');
    }
    if (action === 'undo' && undo.length) {
      redo.push(structuredClone(doc));
      doc = undo.pop();
      selected = null;
      mark();
    }
    if (action === 'redo' && redo.length) {
      undo.push(structuredClone(doc));
      doc = redo.pop();
      selected = null;
      mark();
    }
    if (action === 'add') {
      checkpoint();
      const n = { id: 'edit-' + Date.now() + '-' + serial++, ...entry() };
      doc.events.push(n);
      selected = n.id;
      mark();
    }
    if (action === 'update') {
      if (!selected) return say('请先选中音块');
      checkpoint();
      doc = updateEvent(doc, selected, entry());
      mark();
    }
    if (action === 'delete') {
      checkpoint();
      doc.events = doc.events.filter((n) => n.id !== selected);
      selected = null;
      mark();
    }
    if (action === 'preview') {
      const previewStart = Math.max(
        0,
        Math.min(
          doc.duration / 1000,
          Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
        ),
      );
      const result = validateChart(doc);
      if (!result.ok) return say(result.errors.join('；'));
      previewJudge = new (
        doc.inputMode === 'hand' ||
          ['handdance', 'handmove'].includes(doc.mode)
          ? HandChartJudge
          : SpecialJudge
      )(
        gameEvents(doc).filter(
          (n) =>
            n.at >= previewStart * 1000 ||
            (n.type === 'hold' && n.end > previewStart * 1000),
        ),
        { duration: doc.duration },
      );
      previewJudge.rate = audio.playbackRate;
      $('.editor-preview').hidden = false;
      stop();
      audio.currentTime = previewStart;
      position();
      audio
        .play()
        .then(() => {
          $('[data-action="play"]').textContent = '暂停试听';
          animate();
          $('.editor-preview').scrollIntoView({
            block: 'nearest',
            behavior: 'smooth',
          });
        })
        .catch((error) => say('预览音乐无法播放：' + error.message));
      say(
        '从 ' +
          previewStart.toFixed(3) +
          ' 秒开始预览 · 音乐与音块同步 · 不计分',
      );
    }
    if (
      action === 'reset-auto' &&
      confirm('恢复自动候选将删除本关已保存谱面，确定继续？')
    ) {
      stop();
      const source = getSource({ automatic: true });
      localStorage.removeItem('rhythm-chart:v1:' + key);
      localStorage.removeItem('rhythm-chart:v1:' + source.musicId);
      doc = createChart(source);
      selected = null;
      dirty = true;
      undo = [];
      redo = [];
      draw();
      say('已恢复自动候选 · 请保存后游玩');
    }
    if (action === 'save') persist();
    if (action === 'game' && persist()) close();
  });
  field('zoom').addEventListener('input', () => {
    const previous =
        parseFloat(timeline.style.getPropertyValue('--editor-second')) ||
        50,
      center = (scroll.scrollLeft + scroll.clientWidth / 2) / previous;
    draw();
    scroll.scrollLeft = Math.max(
      0,
      center * Number(field('zoom').value) - scroll.clientWidth / 2,
    );
  });
  field('drag').addEventListener('change', draw);

  function selectTimeline(event) {
    if (!doc) return;
    const point = timelineSelection(
      event.clientX,
      event.clientY,
      timeline.getBoundingClientRect(),
      Number(field('zoom').value),
      doc.duration,
    );
    audio.currentTime = point.at / 1000;
    field('at').value = point.at / 1000;
    field('seek').value = point.at / 1000;
    field('side').value = point.side;
    position();
  }
  function stopEdgeScroll() {
    cancelAnimationFrame(edgeScrollFrame);
    edgeScrollFrame = 0;
  }
  function moveDrag(clientX, clientY, scrollDelta = 0) {
    if (!drag || !doc) return;
    if (!drag.moved && Math.hypot(clientX - drag.x, clientY - drag.y) < 6)
      return;
    drag.moved = true;
    const scale = Number(field('zoom').value);
    const at = Math.max(
      0,
      Math.min(
        doc.duration -
          2025 -
          (drag.original.type === 'hold' && !drag.edge
            ? drag.end - drag.at
            : 0),
        Math.round(
          (drag.at + ((clientX - drag.x + scrollDelta) / scale) * 1000) /
            25,
        ) * 25,
      ),
    );
    const bounds = timeline.getBoundingClientRect(),
      n = doc.events.find((n) => n.id === drag.id);
    if (drag.edge) {
      Object.assign(
        n,
        resizeTimelineNote(
          drag.original,
          drag.edge,
          Math.round(
            (((clientX - drag.x + scrollDelta) / scale) * 1000) / 25,
          ) * 25,
          doc.duration,
          scale,
        ),
      );
      if (n.type === 'normal') delete n.end;
    } else {
      n.at = at;
      if (n.type === 'hold') n.end = at + (drag.end - drag.at);
      if (n.type !== 'jump')
        n.side = clientY - bounds.top > 120 ? 'right' : 'left';
    }
    selected = n.id;
    dirty = true;
    previewJudge = null;
    $('.editor-preview').hidden = true;
    syncSelection();
    draw();
  }
  function edgeScroll() {
    if (edgeScrollFrame) return;
    const step = () => {
      edgeScrollFrame = 0;
      if (!drag || !drag.moved) return;
      const rect = scroll.getBoundingClientRect(),
        x = drag.lastX;
      const threshold = Math.min(64, Math.max(36, rect.width * 0.12));
      let dir = 0,
        distance = 0;
      if (x < rect.left + threshold) {
        dir = -1;
        distance = rect.left + threshold - x;
      } else if (x > rect.right - threshold) {
        dir = 1;
        distance = x - (rect.right - threshold);
      }
      if (!dir) return;
      const speed = Math.min(22, 5 + distance * 0.45);
      const before = scroll.scrollLeft;
      scroll.scrollLeft = Math.max(
        0,
        Math.min(
          scroll.scrollWidth - scroll.clientWidth,
          before + dir * speed,
        ),
      );
      const actual = scroll.scrollLeft - before;
      if (!actual) return;
      drag.scrollDelta = (drag.scrollDelta || 0) + actual;
      moveDrag(drag.lastX, drag.lastY, drag.scrollDelta);
      if (drag) edgeScrollFrame = requestAnimationFrame(step);
    };
    edgeScrollFrame = requestAnimationFrame(step);
  }
  let scrubbing = false;
  scroll.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.editor-playhead,.editor-ruler')) return;
    scrubbing = true;
    stop();
    scroll.setPointerCapture(e.pointerId);
    e.preventDefault();
    selectTimeline(e);
  });
  scroll.addEventListener('pointermove', (e) => {
    if (scrubbing) {
      e.preventDefault();
      selectTimeline(e);
    }
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    scroll.addEventListener(name, (e) => {
      if (!scrubbing) return;
      scrubbing = false;
      if (scroll.hasPointerCapture(e.pointerId))
        scroll.releasePointerCapture(e.pointerId);
    });
  field('side').addEventListener('change', position);
  field('at').addEventListener('input', () => {
    const seconds = Number(field('at').value);
    if (Number.isFinite(seconds) && seconds >= 0) {
      audio.currentTime = Math.min(doc.duration / 1000, seconds);
      position();
    }
  });
  scroll.addEventListener('pointerdown', (e) => {
    const button = e.target.closest('[data-id]');
    if (!button || !field('drag').checked) return;
    const n = doc.events.find((n) => n.id === button.dataset.id);
    checkpoint();
    stopEdgeScroll();
    drag = {
      before: structuredClone(doc),
      moved: false,
      id: n.id,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      scrollDelta: 0,
      at: n.at,
      end: n.end,
      side: n.side,
      edge: e.target.closest('[data-edge]')?.dataset.edge,
      original: { ...n },
    };
    selected = n.id;
    syncSelection();
    scroll.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  scroll.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    if (
      !drag.moved &&
      Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6
    )
      return;
    moveDrag(e.clientX, e.clientY, drag.scrollDelta || 0);
    edgeScroll();
  });
  function endDrag(e) {
    if (!drag) return;
    stopEdgeScroll();
    if (e.type === 'pointercancel') {
      doc = drag.before;
      undo.pop();
      syncSelection();
      draw();
    } else if (!drag.moved) undo.pop();
    drag = null;
    if (scroll.hasPointerCapture(e.pointerId))
      scroll.releasePointerCapture(e.pointerId);
  }
  scroll.addEventListener('pointerup', endDrag);
  scroll.addEventListener('pointercancel', endDrag);
  scroll.addEventListener('dblclick', (e) => {
    if (e.target.closest('[data-id]') || !doc) return;
    const bounds = timeline.getBoundingClientRect();
    field('at').value = String(
      Math.max(
        0,
        Math.min(
          doc.duration - 2025,
          Math.round(
            (((e.clientX - bounds.left) / Number(field('zoom').value)) *
              1000) /
              25,
          ) * 25,
        ),
      ) / 1000,
    );
    field('side').value = e.clientY - bounds.top > 120 ? 'right' : 'left';
    checkpoint();
    const n = { id: 'edit-' + Date.now() + '-' + serial++, ...entry() };
    doc.events.push(n);
    selected = n.id;
    mark();
  });
  audio.addEventListener('ended', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  window.addEventListener('pagehide', stop);
  window.addEventListener('beforeunload', (event) => {
    if (dirty && !panel.hidden) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  return {
    open() {
      const source = getSource();
      if (!source?.url) return;
      key = source.mode + ':' + source.musicId;
      let stored,
        loadError = '';
      try {
        stored = loadMusicChart(localStorage, source.mode, source.musicId);
      } catch (error) {
        stored = null;
        loadError =
          '已保存谱面无法读取：' +
          error.message +
          '。原存储未更改；保存当前候选将覆盖原存储。';
      }
      doc = stored
        ? { ...stored, inputMode: source.inputMode || 'step' }
        : createChart(source);
      const allowedTypes =
        doc.inputMode === 'hand' ||
        ['custom', 'handdance', 'handmove'].includes(doc.mode)
          ? ['normal', 'hold', 'jump']
          : doc.mode === 'balance'
            ? ['normal', 'hold']
            : doc.mode === 'jump'
              ? ['normal', 'jump']
              : ['normal'];
      for (const option of field('type').options)
        option.disabled = !allowedTypes.includes(option.value);
      field('type').value = 'normal';
      previewJudge = null;
      $('.editor-preview').hidden = true;
      loadWave(source);
      selected = null;
      dirty = !stored;
      undo = [];
      redo = [];
      audio.src = source.url;
      setPracticeRate(audio, source.playbackRate ?? 1);
      audio.currentTime = 0;
      field('at').value = '0';
      field('side').value = 'left';
      panel.hidden = false;
      if (matchMedia('(max-width:720px)').matches)
        field('zoom').value = '100';
      $('[data-title]').textContent =
        source.title +
        (source.playbackRate && source.playbackRate !== 1
          ? ' · ' + source.practiceBpm + ' BPM · 时间轴按原曲秒数定位'
          : '');
      draw();
      if (loadError) say(loadError);
      panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
    },
    stop,
    element: panel,
  };
}
