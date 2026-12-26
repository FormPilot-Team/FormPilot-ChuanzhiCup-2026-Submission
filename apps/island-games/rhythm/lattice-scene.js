// Original Lattice Stage and Field: GPU spring simulation, ABC flow and pointer field.
const { Stage, Field, sets, WORLDS, reducedMotion } = window.Lattice;
const canvas = document.getElementById('field');
let stage,
  field,
  mode = 'daily',
  formation = 0,
  externalPaused = false,
  contextLost = false;
let pulse = 0,
  pulseCount = 0;
const styles = {
  daily: { hot: '#c4b5fd', ink: '#c9c0dc', name: 'RHYTHM / 律动之环' },
  minzheng: { hot: '#f3c28e', ink: '#dac9b5', name: 'STRINGS / 弦与流' },
  custom: { hot: '#f4a9d0', ink: '#d8b6cd', name: 'YOUR MUSIC / 自由星球' },
};
function morph() {
  if (!field) return;
  const palette = styles[mode];
  stage.setWorld({
    ...WORLDS.night,
    bg: '#000000',
    hot: palette.hot,
    ink: palette.ink,
    gridAlpha: 0,
    bloom: 0.12,
    dotGain: 0.55,
  });
  const shape = formation % 3;
  field.keep((L) => L.shape(sets.torusKnot(field.N, 2, 3, 1.8)), {
    is3d: true,
    dur: 1.8,
    alpha: 0.26,
    lit: 1.1,
    flow: 2.2 + formation * 0.13,
  });
  field.spin.auto = 0.12 + formation * 0.004;
  document.body.dataset.mode = mode;
  document.body.dataset.formation = String(shape);
}
try {
  stage = new Stage(
    canvas,
    [{ id: 'hero', el: '#hero', pos: [0, 0, 10], look: [0, 0, 0] }],
    WORLDS.night,
  );
  stage.maxDpr = stage.dpr = 1.25;
  stage.resize();
  field = new Field(stage, { size: 96, cols: 72 });
  field.useSets(sets);
  stage.add(field);
  field.onResize(stage);
  field.spin.auto = 0.16;
  const resizeField = field.onResize.bind(field);
  field.onResize = (host) => {
    resizeField(host);
    field.du.uSize.value = 1.0;
  };
  field.du.uSize.value = 1.0;
  morph();
  document.body.classList.add('ready');
  document.body.dataset.renderer = 'gpu';
  document.body.dataset.particles = String(field.N);
  const originalFrame = stage._frame.bind(stage);
  let last = 0;
  stage._frame = (dt, t) => {
    if (externalPaused || contextLost) return;
    if (!reducedMotion() && t - last < 1 / 30) return;
    last = t;
    originalFrame(Math.min(dt, 0.05), t);
    const breath = 1 + pulse * 0.12;
    field.object.scale.setScalar(breath);
    field.object.position.y = Math.sin(t * 0.72) * 0.09;
    pulse *= Math.exp(-Math.min(dt, 0.1) * (2.6 + formation * 0.09));
  };
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    document.body.classList.remove('ready');
    document.body.dataset.renderer = 'fallback';
  });
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  canvas.addEventListener('pointerup', () => {
    document.body.dataset.interactions = String(
      Number(document.body.dataset.interactions || 0) + 1,
    );
  });
} catch (error) {
  stage && (stage.visible = false);
  document.body.dataset.renderer = 'fallback';
  console.warn('Lattice fallback', error);
}
addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.source !== parent) return;
  const data = event.data;
  if (data?.type === 'rhythm-theme' && styles[data.mode]) {
    mode = data.mode;
    formation = Number.isInteger(data.level) ? Math.max(0, data.level) : 0;
    morph();
  }
  if (data?.type === 'rhythm-pulse' && field && !externalPaused) {
    canvas.dataset.pulses = String(++pulseCount);
    pulse = Math.min(1, Number(data.strength) || 0.5);
    field.shock(
      field.lastHit.clone().set(0, 0, 0),
      2 + pulse * (mode === 'minzheng' ? 4 : 7),
    );
  }
  if (data?.type === 'rhythm-visibility') {
    externalPaused = !data.visible;
    if (stage) stage.tabHidden = externalPaused || document.hidden;
  }
});
addEventListener('pagehide', () => {
  if (stage) stage.visible = false;
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape')
    parent.postMessage(
      { type: 'rhythm-escape' },
      location.origin === 'null' ? '*' : location.origin,
    );
});
