// Replay only our entrance effects, preserving particle and dot-text state.
const running = new WeakMap();
export function revealScreen(root, screen, { reduced = false } = {}) {
  const selector =
    screen === 'home'
      ? '.page-intro .intro-kicker,.page-intro h1,.homepage-model'
      : screen === 'setup'
        ? 'aside .eyebrow,aside h1,aside #intro'
        : '';
  if (!selector) return;
  root.querySelectorAll(selector).forEach((element, index) => {
    running.get(element)?.cancel();
    running.delete(element);
    if (reduced || typeof element.animate !== 'function') return;
    const animation = element.animate(
      [
        { opacity: 0, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      {
        duration: 700,
        delay: index * 75,
        easing: 'cubic-bezier(.2,.65,.3,1)',
        fill: 'backwards',
      },
    );
    running.set(element, animation);
  });
}
