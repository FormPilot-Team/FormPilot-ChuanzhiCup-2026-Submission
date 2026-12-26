// Lens 1.1.0-showcase.1, MIT: see lens/LICENSE.txt.
// Material only: native inputs and existing game event handlers remain in charge.
import { GlassRenderer } from './lens/internal/renderer.js';
import { JellyController } from './lens/internal/jelly.js';

const renderers = [];
const cleanups = [];
function artwork(ctx, { width: w, height: h }) {
  ctx.fillStyle = '#211b2b';
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createLinearGradient(0, h, w, 0);
  glow.addColorStop(0, '#493653');
  glow.addColorStop(0.48, '#292033');
  glow.addColorStop(1, '#5c4256');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#d5c0ee1c';
  const pitch = 28;
  for (let x = 0; x < w; x += pitch) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += pitch) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(12, h * 0.13);
  ctx.strokeStyle = '#d3bdf02a';
  ctx.beginPath();
  ctx.moveTo(-w * 0.1, h * 0.8);
  ctx.bezierCurveTo(w * 0.2, -h * 0.3, w * 0.65, h * 1.4, w * 1.1, h * 0.1);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#ecdfff26';
  ctx.stroke();
}
function mountGlass(host, selector, { masked = false } = {}) {
  if (!host) return;
  const canvas = document.createElement('canvas');
  canvas.className = masked
    ? 'liquid-glass-control-canvas'
    : 'liquid-glass-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  host.classList.add(
    masked ? 'liquid-glass-control-host' : 'liquid-glass-host',
  );
  host
    .querySelectorAll(selector)
    .forEach(
      (el) =>
        (el.dataset.glass = el.matches('.glass-range-thumb')
          ? 'slider-thumb'
          : el.matches('button[data-mode]')
            ? 'tab'
            : 'small'),
    );
  let renderer,
    frame = 0,
    lastMask = '';
  const sync = () => {
    frame = 0;
    const input = host.querySelector('#tempo'),
      thumb = host.querySelector('.glass-range-thumb');
    if (input && thumb) {
      const fraction = Math.max(
        0,
        Math.min(
          1,
          (Number(input.value) - Number(input.min)) /
            (Number(input.max) - Number(input.min)),
        ),
      );
      const left = (input.clientWidth - 24) * fraction;
      const position = left + 'px';
      if (thumb.style.left !== position) thumb.style.left = position;
      const fill = fraction * 100 + '%';
      if (input.style.getPropertyValue('--glass-fill') !== fill)
        input.style.setProperty('--glass-fill', fill);
    }
    if (!masked) return;
    const bounds = host.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const rects = [...host.querySelectorAll(selector)]
      .filter((el) => el.getClientRects().length && !el.closest('[hidden]'))
      .map((el) => {
        const r = el.getBoundingClientRect(),
          radius = Math.min(
            parseFloat(getComputedStyle(el).borderTopLeftRadius) || 14,
            r.width / 2,
            r.height / 2,
          );
        return (
          '<rect x="' +
          (r.left - bounds.left).toFixed(2) +
          '" y="' +
          (r.top - bounds.top).toFixed(2) +
          '" width="' +
          r.width.toFixed(2) +
          '" height="' +
          r.height.toFixed(2) +
          '" rx="' +
          radius +
          '" fill="white"/>'
        );
      })
      .join('');
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      bounds.width +
      '" height="' +
      bounds.height +
      '" viewBox="0 0 ' +
      bounds.width +
      ' ' +
      bounds.height +
      '">' +
      rects +
      '</svg>';
    if (svg !== lastMask) {
      lastMask = svg;
      const mask =
        'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
      canvas.style.maskImage = mask;
      canvas.style.webkitMaskImage = mask;
      canvas.style.width = bounds.width + 'px';
      canvas.style.height = bounds.height + 'px';
      canvas.style.left = -host.clientLeft + 'px';
      canvas.style.top = -host.clientTop + 'px';
      renderer?.invalidate(200);
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(sync);
  };
  // The compositor samples only its own artwork. A rounded mask confines it to
  // the actual controls, leaving cover artwork, lane geometry and text untouched.
  if (masked) {
    const resize = new ResizeObserver(schedule);
    resize.observe(host);
    const mutation = new MutationObserver(schedule);
    mutation.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'class', 'style', 'disabled'],
    });
    host.addEventListener('input', schedule);
    host.addEventListener('change', schedule);
    cleanups.push(() => {
      resize.disconnect();
      mutation.disconnect();
      host.removeEventListener('input', schedule);
      host.removeEventListener('change', schedule);
      cancelAnimationFrame(frame);
    });
    sync();
  }
  try {
    renderer = new GlassRenderer(canvas, host, {
      motion: false,
      brightness: 1,
      refraction: 0.9,
      blur: 0.24,
      dispersion: 0.65,
      artwork,
    });
    renderers.push(renderer);
    const jelly = new JellyController(host, renderer, { intensity: 0.55 });
    renderer.setMotionSource(jelly);
    host.querySelectorAll(selector).forEach((el) => {
      const source = el.matches('.glass-range-thumb')
        ? host.querySelector('#tempo')
        : el;
      jelly.register(el, { source, mode: 'press', maxTravel: 5 });
      if (el.matches('select'))
        el.addEventListener('change', () => jelly.pulse(el, 0.45));
      if (el.matches('button,.upload'))
        el.addEventListener('click', (event) => {
          if (!el.matches('.upload') || event.target === el)
            jelly.pulse(el, 0.3);
        });
    });
    cleanups.push(() => jelly.destroy());
  } catch (error) {
    canvas.hidden = true;
    host.classList.add('fallback');
    console.warn('Liquid glass fallback', error);
  }
  schedule();
}
const tempo = document.getElementById('tempo');
if (tempo && !tempo.closest('.glass-range')) {
  const wrap = document.createElement('span');
  wrap.className = 'glass-range';
  tempo.before(wrap);
  wrap.append(tempo);
  const thumb = document.createElement('span');
  thumb.className = 'glass-range-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  wrap.append(thumb);
}
mountGlass(document.querySelector('nav[aria-label="游玩模式"]'), 'button');
mountGlass(
  document.querySelector('.layout aside'),
  'select, #start, .upload, .glass-range-thumb',
  { masked: true },
);
mountGlass(document.querySelector('.pads'), 'button', { masked: true });
mountGlass(document.querySelector('.stage footer'), 'button', {
  masked: true,
});
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    cleanups.forEach((cleanup) => cleanup());
    renderers.forEach((renderer) => renderer.destroy());
  }
});
