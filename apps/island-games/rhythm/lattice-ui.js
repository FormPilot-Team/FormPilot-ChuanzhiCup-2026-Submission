import { AUDIO_CHARTS } from './level-charts.js';
// Visual adapters only: original game values are read, never changed.
const L = window.Lattice;
if (L) {
  L.sound.enabled = false;
  L.mountCursor();
  for (const el of document.querySelectorAll(
    '.intro-kicker,.eyebrow,.stats div:has(#combo)>small',
  )) {
    L.mountDotText(el, { pitch: 2, color: '--hot' });
    el.setAttribute('role', 'img');
  }
  const original = document.getElementById('progress'),
    host = original.parentElement;
  const dots = document.createElement('div');
  dots.className = 'lattice-progress';
  dots.setAttribute('aria-label', '关卡进度');
  host.append(dots);
  const progress = L.mountProgress(dots);
  host.classList.add('has-dot-progress');
  let previousProgress = 0;
  const syncProgress = () => {
    const value = (parseFloat(original.style.width) || 0) / 100;
    progress.set(value);
    previousProgress = value;
  };
  new MutationObserver(syncProgress).observe(original, {
    attributes: true,
    attributeFilter: ['style'],
  });
  syncProgress();
  const frame = document.querySelector('.lattice-hero iframe');
  frame.addEventListener('pointerenter', () =>
    document.body.classList.add('over-particle'),
  );
  frame.addEventListener('pointerleave', () =>
    document.body.classList.remove('over-particle'),
  );
  let lastTheme = '';
  const send = () => {
    const selected = document.querySelector(
        '[data-mode].active, [data-mode].selected',
      ),
      mode = selected?.dataset.mode || 'daily',
      level = Number(document.getElementById('level').value) || 0,
      key = mode + ':' + level;
    if (key === lastTheme) return;
    lastTheme = key;
    frame.contentWindow?.postMessage(
      { type: 'rhythm-theme', mode, level },
      location.origin === 'null' ? '*' : location.origin,
    );
  };
  const mainPlayer = document.getElementById('musicPlayer');
  let player = mainPlayer;
  document.addEventListener('rhythm-result-audio', (event) => {
    player = event.detail || mainPlayer;
    connectAudio();
    if (event.detail && !event.detail.dataset.visualConnected) {
      const source = audioContext.createMediaElementSource(event.detail);
      source.connect(analyser);
      event.detail.dataset.visualConnected = '1';
    }
    previousTime = 0;
    previousEnergy = 0;
    lastAttack = 0;
  });
  let previousTime = 0,
    audioContext,
    analyser,
    samples,
    previousEnergy = 0,
    lastAttack = 0;
  const connectAudio = () => {
    try {
      if (!audioContext) {
        audioContext = new AudioContext();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.15;
        samples = new Uint8Array(analyser.frequencyBinCount);
        const source = audioContext.createMediaElementSource(mainPlayer);
        source.connect(analyser);
        analyser.connect(audioContext.destination);
      }
      if (audioContext.state === 'suspended')
        audioContext.resume().catch(() => {});
    } catch (error) {
      console.warn('Music visualizer unavailable', error);
    }
  };
  document.addEventListener('pointerdown', connectAudio, { once: true });
  player.addEventListener('play', connectAudio);
  const pulseFrame = () => {
    let spectrum = [];
    if (analyser && audioContext.state === 'running') {
      analyser.getByteFrequencyData(samples);
      spectrum = Array.from({ length: 20 }, (_, i) => {
        let v = 0;
        const lo = Math.max(1, Math.floor(180 ** (i / 20))),
          hi = Math.max(lo + 1, Math.ceil(180 ** ((i + 1) / 20)));
        for (let j = lo; j < hi; j++) v += samples[j] || 0;
        return v / ((hi - lo) * 255);
      });
    }
    document.dispatchEvent(
      new CustomEvent('rhythm-spectrum', {
        detail: {
          spectrum,
          playing: !player.paused && !player.ended,
          time: player.currentTime,
        },
      }),
    );
    const now = player.currentTime * 1000;
    const match = Number(player.dataset.level)
        ? [null, player.dataset.level]
        : null,
      chart = match ? AUDIO_CHARTS[Number(match[1])] : null;
    if (
      !player.paused &&
      !player.ended &&
      now >= previousTime &&
      now - previousTime < 250
    ) {
      const hit = chart?.notes.find(
        (n) => n[0] > previousTime && n[0] <= now,
      );
      if (hit)
        frame.contentWindow?.postMessage(
          { type: 'rhythm-pulse', strength: hit[2] },
          location.origin === 'null' ? '*' : location.origin,
        );
      else if (!chart && analyser && audioContext.state === 'running') {
        analyser.getByteFrequencyData(samples);
        let energy = 0;
        for (let i = 1; i < Math.min(100, samples.length); i++)
          energy += samples[i];
        energy /= 99 * 255;
        if (
          energy > previousEnergy * 1.16 &&
          energy > 0.06 &&
          now - lastAttack > 280
        ) {
          frame.contentWindow?.postMessage(
            { type: 'rhythm-pulse', strength: Math.min(1, energy * 2) },
            location.origin === 'null' ? '*' : location.origin,
          );
          lastAttack = now;
        }
        previousEnergy = previousEnergy * 0.65 + energy * 0.35;
      }
    }
    previousTime = now;
    requestAnimationFrame(pulseFrame);
  };
  requestAnimationFrame(pulseFrame);
  frame.addEventListener('load', () => {
    lastTheme = '';
    send();
  });
  document.getElementById('level').addEventListener('change', send);
  send();
  new MutationObserver(send).observe(
    document.querySelector('[aria-label="游玩模式"]'),
    { subtree: true, attributes: true, attributeFilter: ['class'] },
  );
  const visibility = new IntersectionObserver((entries) =>
    frame.contentWindow?.postMessage(
      {
        type: 'rhythm-visibility',
        visible: entries[0].isIntersecting && !document.hidden,
      },
      location.origin === 'null' ? '*' : location.origin,
    ),
  );
  visibility.observe(frame);
  document.addEventListener('visibilitychange', () =>
    frame.contentWindow?.postMessage(
      {
        type: 'rhythm-visibility',
        visible: !document.hidden && !!frame.getClientRects().length,
      },
      location.origin === 'null' ? '*' : location.origin,
    ),
  );
  document.querySelectorAll('.cover').forEach((el) => {
    el.style.setProperty('--lattice-cover', '1');
  });
}
