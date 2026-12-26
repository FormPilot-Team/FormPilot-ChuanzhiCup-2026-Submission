export const clampCameraScale = (value) =>
  Math.min(1.6, Math.max(0.28, Number.isFinite(value) ? value : 1));
export function mountCameraPanel(card) {
  if (!card) return;
  let scale = 1,
    gesture = null;
  const pointers = new Map();
  const docked = () => getComputedStyle(card).position === 'static';
  const tools = document.createElement('div');
  tools.className = 'camera-size-controls';
  tools.innerHTML = /* HTML */ `
    <span>拖动移动 · 双指/滚轮缩放</span>
    <button type="button" data-size="down" aria-label="缩小整个摄像头面板">
      −
    </button>
    <button type="button" data-size="up" aria-label="放大整个摄像头面板">
      ＋
    </button>
    <button type="button" data-size="reset">重置</button>
  `;
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'camera-resize-handle';
  handle.setAttribute('aria-label', '拖动缩放整个摄像头面板');
  handle.textContent = '↘';
  card.prepend(tools);
  card.append(handle);
  function apply(value) {
    // Hidden (display:none) or docked cards have a zero rect. Writing
    // left/top then strands them at 0,0 when the camera opens.
    if (
      docked() ||
      !card.getClientRects().length ||
      !card.offsetWidth ||
      !card.offsetHeight
    )
      return;
    const rect = card.getBoundingClientRect();
    scale = clampCameraScale(value);
    card.style.transform = 'scale(' + scale + ')';
    card.style.transformOrigin = 'top left';
    card.style.right = 'auto';
    card.style.bottom = 'auto';
    card.style.left =
      Math.max(
        0,
        Math.min(rect.left, innerWidth - card.offsetWidth * scale),
      ) + 'px';
    card.style.top =
      Math.max(
        0,
        Math.min(
          rect.top,
          innerHeight - Math.min(card.offsetHeight * scale, innerHeight),
        ),
      ) + 'px';
  }
  function rebase() {
    const list = [...pointers.values()],
      rect = card.getBoundingClientRect();
    gesture =
      list.length >= 2
        ? {
            type: 'pinch',
            distance: Math.hypot(
              list[0].x - list[1].x,
              list[0].y - list[1].y,
            ),
            scale,
          }
        : list.length
          ? {
              type: list[0].resize ? 'resize' : 'move',
              x: list[0].x,
              y: list[0].y,
              left: rect.left,
              top: rect.top,
              scale,
            }
          : null;
  }
  tools.addEventListener('click', (e) => {
    if (docked()) return;
    const size = e.target.closest('[data-size]')?.dataset.size;
    if (size)
      apply(
        size === 'reset' ? 1 : scale * (size === 'up' ? 1.15 : 1 / 1.15),
      );
  });
  card.addEventListener(
    'wheel',
    (e) => {
      if (docked()) return;
      if (card.scrollHeight > card.clientHeight && !e.ctrlKey) return;
      e.preventDefault();
      apply(scale * Math.exp(-e.deltaY * 0.002));
    },
    { passive: false },
  );
  card.addEventListener('pointerdown', (e) => {
    if (docked()) return;
    const resize = e.target === handle;
    if (
      e.pointerType === 'touch' &&
      !resize &&
      !e.target.closest('.camera-viewport,.camera-size-controls')
    )
      return;
    if (e.target.closest('button,input,select') && !resize) return;
    e.preventDefault();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, resize });
    card.setPointerCapture(e.pointerId);
    rebase();
  });
  card.addEventListener('pointermove', (e) => {
    if (docked() || !pointers.has(e.pointerId) || !gesture) return;
    e.preventDefault();
    pointers.set(e.pointerId, {
      ...pointers.get(e.pointerId),
      x: e.clientX,
      y: e.clientY,
    });
    const list = [...pointers.values()];
    if (gesture.type === 'pinch' && list.length >= 2) {
      const distance = Math.hypot(
        list[0].x - list[1].x,
        list[0].y - list[1].y,
      );
      if (gesture.distance > 5)
        apply((gesture.scale * distance) / gesture.distance);
    } else if (gesture.type === 'resize')
      apply(gesture.scale + (e.clientX - gesture.x) / card.offsetWidth);
    else {
      card.style.left =
        Math.max(
          0,
          Math.min(
            innerWidth - card.offsetWidth * scale,
            gesture.left + e.clientX - gesture.x,
          ),
        ) + 'px';
      card.style.top =
        Math.max(
          0,
          Math.min(innerHeight - 40, gesture.top + e.clientY - gesture.y),
        ) + 'px';
    }
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    card.addEventListener(name, (e) => {
      pointers.delete(e.pointerId);
      rebase();
    });
  addEventListener('resize', () => {
    if (!docked()) apply(scale);
  });
}
