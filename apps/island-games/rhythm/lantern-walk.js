// Visual adapter. The native level picker owns the selection and side effects.
const element = (id) => document.getElementById(id);
const two = (n) => String(n).padStart(2, '0');

export function mountLanternWalk() {
  const select = element('level');
  const main = document.querySelector('main');
  const aside = main.querySelector('aside');
  const tabs = main.querySelectorAll('nav button[data-mode]');
  for (const tab of tabs) {
    tab.dataset.shortName = tab.textContent
      .replace(/^\d+\s*\/\s*/, '')
      .split(' · ')[0];
  }
  const track = element('musicPlayer');
  const pace = element('tempoValue');
  const deck = document.createElement('section');
  deck.id = 'lanternWalk';
  deck.setAttribute('aria-label', '灯笼栈道选关');
  deck.innerHTML = /* HTML */ `
    <div id="handBooks" role="group" aria-label="手势关卡分类" hidden>
      <button type="button" data-book="daily">日常游玩</button>
      <button type="button" data-book="minzheng">闽筝曲</button>
    </div>
    <div id="lanternRail" role="group" aria-label="选择关卡">
      <svg
        viewBox="0 0 1000 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M0 0Q500 180 1000 0"
          stroke="#482736"
          stroke-width="5"
        />
        <path
          d="M0 0Q500 180 1000 0"
          stroke="#f6bd71"
          stroke-width="1"
        />
      </svg>
      <div id="lanternLights"></div>
    </div>
    <div class="walk-controls">
      <button class="prev" type="button" aria-label="上一关"></button>
      <span id="walkCounter"></span>
      <button class="next" type="button" aria-label="下一关"></button>
    </div>
  `;
  main.querySelector('.layout').before(deck);
  const books = element('handBooks');
  for (const button of books.children) {
    button.onclick = () => document.dispatchEvent(
      new CustomEvent('rhythm-hand-collection', { detail: button.dataset.book }),
    );
  }
  const rail = element('lanternRail');
  const lights = element('lanternLights');
  const counter = element('walkCounter');
  const title = document.createElement('div');
  title.className = 'walk-detail';
  title.setAttribute('aria-live', 'polite');
  title.innerHTML = /* HTML */ `
    <div class="walk-meta"></div>
    <h2></h2>
  `;
  title.append(element('intro'));
  aside.prepend(title);
  const meta = title.querySelector('.walk-meta');
  const heading = title.querySelector('h2');
  const previous = deck.querySelector('.prev');
  const next = deck.querySelector('.next');
  const compact = matchMedia('(max-width: 680px)');
  const options = () => Array.from(select.options);
  const current = () => select.selectedIndex;
  const editor = main.querySelector('.chart-editor');
  const active = () =>
    document.body.dataset.v2Stage === 'select' &&
    (!editor || editor.hidden);
  let signature,
    selection,
    lamps = [],
    drag,
    blockClick = false;
  const visibleName = (text) =>
    text.replace(/^\d+\s*·\s*/, '').replace(/^手势(张合|移动) · /, '');
  const lessMotion = () =>
    document.body.classList.contains('reduce-feedback') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  function updateMeta() {
    const duration = Number(track.dataset.durationMs) / 1000;
    const time =
      Math.min(duration || Infinity, track.duration) / track.playbackRate;
    const length =
      Number.isFinite(time) && time > 0 && track.readyState
        ? '  ·  ' +
          Math.floor(time / 60) +
          ':' +
          two(Math.floor(time % 60))
        : '';
    const label = lamps[current()]?.querySelector('strong');
    if (label) label.dataset.caption = pace.textContent + length;
    meta.textContent = deck.dataset.empty
      ? '音乐工坊'
      : '第 ' + two(current() + 1) + ' 关' + length;
  }
  function arrange(offset = 0) {
    const count = lamps.length;
    const small = compact.matches;
    lamps.forEach((lamp, i) => {
      let d = i - current();
      if (d > count / 2) d -= count;
      if (d < -count / 2) d += count;
      const visible = Math.abs(d) <= 1;
      const position = d + offset;
      const u = position * (small ? 0.315 : 0.265);
      const size = 1 / (1 + Math.abs(position) * (small ? 0.64 : 0.38));
      const css = lamp.style;
      css.setProperty('--x', (50 + u * 100).toFixed(2) + '%');
      css.setProperty('--drop', Math.max(0, 90 - 360 * u * u) + '%');
      css.setProperty('--size', size.toFixed(3));
      css.zIndex = 5 - Math.abs(d);
      lamp.hidden = !visible;
      lamp.tabIndex = d ? -1 : 0;
      lamp.setAttribute('aria-pressed', String(!d));
      lamp.classList.toggle('walk-wrap', lamp.dataset.side * d < -1);
      lamp.dataset.side = d;
    });
  }
  function sync() {
    if (!active() || current() < 0) return;
    const { activeMode, collection } = document.body.dataset;
    books.hidden = !['handdance', 'handmove'].includes(activeMode);
    for (const button of books.children)
      button.setAttribute('aria-pressed', String(button.dataset.book === collection));
    const entries = options().map((o) => o.text);
    const key = JSON.stringify([
      document.body.dataset.activeMode,
      !!track.getAttribute('src'),
      entries,
    ]);
    const empty =
      document.body.dataset.activeMode === 'custom' &&
      entries.length === 1 &&
      !track.getAttribute('src');
    if (key !== signature) {
      delete deck.dataset.focused;
      signature = key;
      if (empty) deck.dataset.empty = '1';
      else delete deck.dataset.empty;
      lamps = entries.map((text, i) => {
        const lamp = document.createElement('button');
        lamp.type = 'button';
        lamp.className = 'walk-lamp';
        lamp.setAttribute('aria-label', empty ? '导入我的音乐' : text);
        lamp.innerHTML = '<span><b></b></span><strong></strong>';
        lamp.querySelector('b').textContent = empty
          ? '+'
          : two(i + 1);
        lamp.querySelector('strong').textContent = empty
          ? '导入音乐'
          : visibleName(text);
        lamp.onclick = () => {
          if (blockClick) return;
          if (empty) element('audio').click();
          else choose(i, true);
        };
        return lamp;
      });
      lights.replaceChildren(...lamps);
    }
    counter.textContent =
      two(current() + 1) + ' / ' + two(lamps.length);
    previous.disabled = next.disabled = lamps.length < 2;
    deck.classList.toggle('single', lamps.length < 2);
    heading.textContent = empty
      ? '点亮第一盏灯'
      : visibleName(entries[current()]);
    heading.title = heading.textContent;
    updateMeta();
    arrange();
    if (selection !== key + current()) {
      selection = key + current();
      reveal();
    }
  }
  function reveal() {
    if (lessMotion() || !title.animate) return;
    title.getAnimations().forEach((animation) => animation.cancel());
    title.animate(
      [
        { opacity: 0.2, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 300, easing: 'ease-out' },
    );
  }
  function choose(i, focus = false) {
    if (!active() || !lamps.length) return;
    const to = (i + lamps.length) % lamps.length;
    if (to !== current()) {
      select.selectedIndex = to;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } else reveal();
    sync();
    if (focus) {
      deck.dataset.focused = '1';
      lamps[current()]?.focus({ preventScroll: true });
    }
  }
  previous.onclick = () => choose(current() - 1);
  next.onclick = () => choose(current() + 1);
  rail.onkeydown = (e) => {
    const dest = {
      ArrowRight: current() + 1,
      ArrowLeft: current() - 1,
      Home: 0,
      End: lamps.length - 1,
    }[e.key];
    if (dest !== undefined) {
      e.preventDefault();
      choose(dest, true);
    }
    if (e.key === 'Enter' || e.key === ' ') blockClick = false;
  };
  let lastWheel = -Infinity;
  rail.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || !active() || lamps.length < 2) return;
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!dx && main.scrollHeight > innerHeight + 2) return;
      const delta = dx ? e.deltaX : e.deltaY;
      if (!delta) return;
      e.preventDefault();
      if (performance.now() - lastWheel < 320) return;
      lastWheel = performance.now();
      choose(current() + Math.sign(delta));
    },
    { passive: false },
  );
  rail.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return;
    blockClick = false;
    if (lamps.length < 2) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, delta: 0 };
  };
  rail.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    if (!blockClick) {
      if (
        Math.abs(dx) < 9 ||
        Math.abs(dx) < Math.abs(e.clientY - drag.y)
      )
        return;
      rail.setPointerCapture(e.pointerId);
      blockClick = true;
      rail.classList.add('dragging');
    }
    const span = rail.clientWidth * (compact.matches ? 0.315 : 0.265);
    drag.delta = Math.max(-1, Math.min(1, dx / span));
    arrange(drag.delta);
  };
  function finish(e) {
    // Touch initially belongs to the number or label. Its capture loss
    // bubbles when the rail takes over and must not end the swipe.
    if (e.type === 'lostpointercapture' && e.target !== rail) return;
    if (e.pointerId !== drag?.id) return;
    const delta = drag.delta;
    drag = null;
    rail.classList.remove('dragging');
    if (!blockClick) return;
    if (e.type === 'pointerup' && Math.abs(delta) >= 0.22)
      choose(current() - Math.sign(delta));
    else arrange();
    setTimeout(() => {
      if (!drag) blockClick = false;
    }, 0);
  }
  rail.onpointerup =
    rail.onpointercancel =
    rail.onlostpointercapture =
      finish;
  rail.addEventListener('pointerleave', (e) => {
    if (drag && !blockClick && e.pointerType === 'mouse') drag = null;
  });
  const watch = new MutationObserver(sync);
  watch.observe(track, { attributes: true, attributeFilter: ['src'] });
  new MutationObserver(updateMeta).observe(pace, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  watch.observe(select, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  watch.observe(element('song'), { childList: true, subtree: true });
  watch.observe(document.body, {
    attributes: true,
    attributeFilter: ['data-v2-stage', 'data-active-mode'],
  });
  if (editor)
    watch.observe(editor, {
      attributes: true,
      attributeFilter: ['hidden'],
    });
  select.addEventListener('change', sync);
  compact.addEventListener('change', sync);
  track.addEventListener('ratechange', updateMeta);
  track.addEventListener('loadedmetadata', updateMeta);
  track.addEventListener('emptied', updateMeta);
  sync();
}
