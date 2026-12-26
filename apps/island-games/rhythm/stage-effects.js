// Visual-only spectrum banks; gameplay and camera state are never changed.
const track = document.getElementById('track');
if (track) {
  const banks = ['left', 'right'].map((side) => {
    const bank = document.createElement('div');
    bank.className = 'music-bank ' + side;
    bank.setAttribute('aria-hidden', 'true');
    const bars = Array.from({ length: 20 }, (_, i) => {
      const bar = document.createElement('i');
      bar.className = 'music-column';
      bar.style.top = (i / 20) * 92 + '%';
      bank.append(bar);
      return bar;
    });
    track.prepend(bank);
    return bars;
  });
  const heights = Array.from({ length: 2 }, () => Array(20).fill(0.06));
  document.addEventListener('rhythm-spectrum', ({ detail }) => {
    for (let side = 0; side < 2; side++)
      for (let i = 0; i < 20; i++) {
        const average =
            detail.spectrum.reduce((sum, v) => sum + v, 0) /
            Math.max(1, detail.spectrum.length),
          value = detail.playing
            ? (detail.spectrum[i] || 0) * 0.75 + average * 0.25
            : 0,
          target = 0.06 + Math.pow(value, 1.25) * 1.9;
        heights[side][i] += (target - heights[side][i]) * 0.28;
        const h = heights[side][i];
        banks[side][i].style.transform =
          'translateZ(3px) rotateX(-58deg) scaleY(' + h.toFixed(3) + ')';
        banks[side][i].style.opacity = String(
          0.35 + Math.min(0.65, h * 0.5),
        );
      }
  });
}

// Same 5x7 dot matrix as 下一段节奏, with an explicit ! glyph.
const combo = document.getElementById('combo');
if (combo && window.Lattice) {
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d');
  let label = combo.textContent.trim() || '00';
  combo.replaceChildren(canvas);
  combo.setAttribute('role', 'img');
  const paint = (value) => {
    label = String(value);
    const pitch = matchMedia('(max-width:720px)').matches ? 2.8 : 4,
      width = (label.length * 6 - 1) * pitch,
      height = 7 * pitch,
      dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = combo.style.color || '#d3c6e3';
    for (let k = 0; k < label.length; k++) {
      const glyph =
        label[k] === '!' ? null : Lattice.sets.matrixText(label[k], 1);
      for (let y = 0; y < 7; y++)
        for (let x = 0; x < 5; x++) {
          const on = glyph ? glyph.on(x, y) : x === 2 && (y < 4 || y === 6);
          if (on) {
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
    combo.setAttribute('aria-label', label);
  };
  combo._dottext = { set: paint };
  paint(label);
  addEventListener('resize', () => paint(label));
}

// Visual feedback only: scoring stays in game.js.
const hitEffects = new Map();
const scenery = document.createElement('div');
scenery.className = 'sea-air';
scenery.setAttribute('aria-hidden', 'true');
track?.prepend(scenery);
const gust = [0, 0];
const strength = [0, 0];
function respondToHit(detail, side) {
  const right = side === 'right';
  const x = right ? '85%' : '15%';
  const intensity = detail.combo >= 30 ? 3 : detail.combo >= 10 ? 2 : 1;
  impacts[Number(right)] = performance.now();
  if (detail.judgement !== 'GOOD') {
    for (const dx of [-24, 0, 24]) {
      const rise = dx ? -28 : -52;
      particle(scenery, 'sun-fleck', x, '61%', [
        { opacity: 0, transform: 'scale(.1)' },
        { opacity: 1, offset: .35,
          transform: 'translate(' + dx + 'px,-16px) scale(1)' },
        { opacity: 0,
          transform: 'translate(' + dx + 'px,' + rise + 'px) rotate(60deg)' },
      ], 580, dx ? 85 : 0);
    }
  }
  if (detail.judgement === 'PERFECT') {
    for (let i = 0; i < 2 + intensity; i++) {
      const drift = (right ? -1 : 1) * (18 + Math.random() * 78);
      particle(scenery, 'sea-petal', x, (28 + Math.random() * 18) + '%', [
        { opacity: 0, transform: 'scale(.3)' },
        { opacity: 1, offset: .25,
          transform: 'translate(' + drift + 'px,22px) rotate(85deg)' },
        { opacity: 0,
          transform: 'translate(' + (drift - 42) + 'px,26vh) rotate(310deg)' },
      ], 1220 + i * 85, i * 50);
    }
  }
  const lane = Number(right);
  gust[lane] = performance.now();
  strength[lane] = ({ GOOD: .55, GREAT: .78, PERFECT: 1 }[detail.judgement])
    * (1 + .18 * (intensity - 1));
}
function clearHitEffects() {
  for (const [node, animation] of hitEffects) {
    animation.cancel();
    node.remove();
  }
  hitEffects.clear();
  impacts.fill(-Infinity);
  gust.fill(-Infinity);
  strength.fill(0);
}
for (const name of [
  'rhythm-flow-navigate',
  'rhythm-result',
  'rhythm-flow-play',
  'rhythm-feedback-clear',
])
  document.addEventListener(name, clearHitEffects);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearHitEffects();
});
function particle(
  host,
  className,
  x,
  y,
  frames,
  duration,
  delay = 0,
  width = null,
  hue = 45,
) {
  if (hitEffects.size >= 150) return;
  const node = document.createElement('span');
  node.className = className;
  node.style.left = x;
  node.style.top = y;
  node.style.color = 'hsl(' + hue + ' 90% 76%)';
  if (width) node.style.width = width + 'px';
  host.append(node);
  const animation = node.animate(frames, {
    duration,
    delay,
    fill: 'backwards',
    easing: 'ease-out',
  });
  hitEffects.set(node, animation);
  animation.onfinish = () => {
    node.remove();
    hitEffects.delete(node);
  };
}
document.addEventListener('rhythm-note-hit', ({ detail }) => {
  if (
    !track ||
    !['GOOD', 'GREAT', 'PERFECT'].includes(detail?.judgement) ||
    document.hidden ||
    document.body.classList.contains('reduce-feedback') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;
  const rect = track.getBoundingClientRect();
  const line = track.querySelector('.line')?.getBoundingClientRect();
  const y = (line ? line.top - rect.top : rect.height * 0.85) + 'px';
  const note = track.querySelector('.note[data-note-id="' + detail.noteId + '"]');
  const noteWidth = note?.getBoundingClientRect().width || rect.width * 0.42;
  for (const splashSide of detail.type === 'jump'
    ? ['left', 'right']
    : [detail.side]) {
    respondToHit(detail, splashSide);
    const x = (splashSide === 'right' ? 68 : 32) + '%';
    particle(
      track,
      'water-ring',
      x,
      y,
      [
        { opacity: 0.9, transform: 'translate(-50%,-50%) scale(.2)' },
        { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' },
      ],
      380,
      0,
      noteWidth,
      detail.hue ?? 45,
    );
    const drops = { GOOD: 4, GREAT: 7, PERFECT: 9 }[detail.judgement];
    for (let i = 0; i < drops; i++) {
      const angle = Math.PI + (i / (drops - 1)) * Math.PI,
        dx = (Math.cos(angle) * noteWidth * 0.5) / 1.3,
        dy = Math.sin(angle) * (45 + Math.random() * 35);
      particle(
        track,
        'water-drop',
        x,
        y,
        [
          { opacity: 1, transform: 'translate(-50%,-50%) scale(.5)' },
          {
            offset: 0.55,
            opacity: 0.8,
            transform: 'translate(' + dx + 'px,' + dy + 'px) scale(1)',
          },
          {
            opacity: 0,
            transform:
              'translate(' + dx * 1.3 + 'px,' + (dy + 55) + 'px) scale(.2)',
          },
        ],
        600,
        0,
        null,
        detail.hue ?? 45,
      );
    }
  }
});

const moveCursors = track
  ? ['left', 'right'].map((side) => {
      const node = document.createElement('span');
      node.className = 'hand-move-cursor';
      node.textContent = '✦';
      node.setAttribute('aria-hidden', 'true');
      node.hidden = true;
      track.append(node);
      return node;
    })
  : [];
function hideMoveCursors() {
  moveCursors.forEach((node) => (node.hidden = true));
}
for (const name of [
  'rhythm-feedback-clear',
  'rhythm-flow-navigate',
  'rhythm-result',
])
  document.addEventListener(name, hideMoveCursors);
document.addEventListener('rhythm-hands', ({ detail }) => {
  if (
    document.body.dataset.activeMode !== 'handmove' ||
    document.body.dataset.flowScreen !== 'play'
  ) {
    hideMoveCursors();
    return;
  }
  ['left', 'right'].forEach((side, i) => {
    const points = detail.hands?.[side],
      node = moveCursors[i];
    if (!node) return;
    node.hidden = !points?.length;
    if (node.hidden) return;
    const x =
      1 -
      [0, 5, 9, 13, 17].reduce((sum, index) => sum + points[index].x, 0) /
        5;
    node.style.left = Math.max(2, Math.min(98, x * 100)) + '%';
    node.style.top = '85%';
  });
});


// Only the visible scene owns a timeline. Sample the original painted texture.
const motionPref = matchMedia('(prefers-reduced-motion: reduce)');
const coast = document.createElement('div');
coast.className = 'live-coast';
coast.setAttribute('aria-hidden', 'true');
// The 1254px atlas stays still. Clip foam in source coordinates.
const bank = '<div class="cloud-window"><div class="cloud-bank"></div></div>';
coast.innerHTML = '<div class="coast-frame">' + bank + bank +
  '<canvas></canvas></div>';
const surf = coast.querySelector('canvas');
surf.width = 1254;
surf.height = 130;
const brush = surf.getContext('2d');
const impacts = [-Infinity, -Infinity];
const pierWater = new Path2D(
  'M111 34H165V7H402V53H350V64H293V103L243 128H220L191 97H111Z ' +
  'M840 30H1100V38H1167V89H1100V126H972L955 110V60H895V82H848Z ' +
  'M563 10H690V60H563Z M451 11H478V48H451Z M763 12H788V46H763Z'
);
const pavilionWater = new Path2D(
  'M230 6H720V25H974V48H1090V60H870V86H401V62H230Z ' +
  'M980 39L1020 25H1080V60H980Z'
);
let painted = -Infinity;
function drawSurf() {
  const now = performance.now();
  if (!brush || now - painted < 33) return;
  painted = now;
  const t = now / 1000;
  const { collection, v2Stage } = document.body.dataset;
  const pavilion = collection === 'minzheng' && v2Stage !== 'landing';
  brush.clearRect(0, 0, 1254, 130);
  brush.save();
  brush.clip(pavilion ? pavilionWater : pierWater);
  brush.lineCap = 'round';
  brush.strokeStyle = '#fff8d8';
  for (let i = 0; i < 360; i++) {
    const phase = i * 3.71 + t * (1.3 + i % 5 * .21);
    const x = i * 137 % 1254 + 5 * Math.sin(phase * .55);
    const y = i * 47 % 128 + 1.4 * Math.cos(phase);
    const light = .5 + .5 * Math.sin(phase);
    brush.globalAlpha = light ** 3 * .46;
    brush.lineWidth = .65 + y / 110;
    brush.beginPath();
    brush.moveTo(x, y);
    brush.quadraticCurveTo(x + 4, y + 1.5, x + 3 + light * 12, y);
    brush.stroke();
  }
  function breaker(x, y, dir, side, scale) {
    const stamp = pavilion ? Math.max(...impacts) : impacts[side];
    const age = (now - stamp) / 1000;
    const pulse = age < 1.55;
    const phase = pulse ? age / 1.55 : ((t + side * 2) % 4.8) / 4.8;
    const lift = Math.sin(Math.PI * phase);
    const power = pulse ? 1 : .68;
    brush.save();
    brush.translate(x, y);
    const swell = scale * (pulse ? 1.28 : 1.18);
    brush.scale(dir * swell, swell);
    const edge = -65 * Math.max(0, 1 - phase * 2.6) ** 2;
    brush.fillStyle = '#fffceb';
    for (let i = 0; i < 125; i++) {
      const u = i / 125;
      const a = edge - u * (44 + 28 * phase) + 6 * Math.sin(i * 9);
      const b = 4 * Math.sin(u * 8 + phase * 4) + Math.sin(i * 5) * 2;
      brush.globalAlpha = power * lift * (1 - u) * .64;
      brush.beginPath();
      brush.ellipse(a, b + phase * 6, 1 + i % 5, .5 + i % 3, 0, 0, 7);
      brush.fill();
    }
    const k = (phase - .25) * 1.9;
    if (scale > .4 && k > 0 && k < 1) {
      const arc = 4 * k * (1 - k);
      brush.globalAlpha = .26 * arc * power;
      brush.fillStyle = '#255267';
      brush.beginPath();
      brush.ellipse(13, -3, 15, 5, -.32, 0, 7);
      brush.fill();
      brush.fillStyle = '#fffbea';
      for (let i = 0; i < 82; i++) {
        const dx = (i * 17 % 43 - 24) * k;
        const dy = -(4 + i * 13 % 25) * arc * power;
        brush.globalAlpha = power * arc * .82;
        brush.beginPath();
        brush.arc(dx, dy, .64 + i % 4 * .36, 0, 7);
        brush.fill();
      }
    }
    brush.restore();
  }
  if (pavilion) breaker(1036, 42, 1, 1, .48);
  else {
    // A cropped portrait view shows open water between the posts.
    if (surf.clientWidth > coast.clientWidth * 1.6) {
      breaker(615, 40, -1, 0, .38);
      breaker(656, 36, 1, 1, .38);
    }
    breaker(196, 114, -1, 0, .78);
    breaker(1047, 75, 1, 1, 1);
  }
  brush.restore();
}
// Source-space silhouettes. Row bounds exclude the rigid crossbars.
const atlas = new Image();
const fixtures = [];
const frame = coast.querySelector('.coast-frame');
// The rail and the lamps share a single coverage mask in atlas coordinates.
// Each row is [post foot x, foot y, half width, optional lamp depth].
const pierRails = [
  [[143,619,23,0],[344,480,16],[430,414,11,1],[469,384,8],
    [494,365,6,2],[512,353,5],[525,344,4,3],[536,337,3],
    [546,332,2.5,4],[555,327,2]],
  [[1115,612,23,0],[902,479,16],[815,412,11,1],[775,383,8],
    [748,364,6,2],[730,352,5],[719,344,4,3],[708,337,3],
    [700,332,2.5,4],[692,327,2]],
];
const boards = new Path2D(
  'M557 326 L692 326 L815 412 L902 479 L1110 626 L173 626 ' +
  'L230 566 L344 480 L430 414 L494 365 Z'
);
const floorShade = document.createElement('canvas');
floorShade.width = 1254;
floorShade.height = 306;
floorShade.className = 'pier-shadow';
Object.assign(floorShade.style, {
  top: 320 / 12.54 + '%', height: 306 / 12.54 + '%',
});
frame.append(floorShade);
const light = floorShade.getContext('2d');
const projections = [[],[]];
const dusk = light.createLinearGradient(0,0,0,306);
dusk.addColorStop(0,'rgba(83,50,62,.15)');
dusk.addColorStop(.36,'rgba(72,38,55,.31)');
dusk.addColorStop(1,'rgba(61,32,55,.38)');

// Use uninterrupted boards from the same plank row where the old painted
// railing fell. Feather only into the lit planks, never across the kerb.
function clearPaintedRail(ctx) {
  ctx.save();
  ctx.clip(boards);
  for (let y=326; y<626; y++) {
    const edge = 557 - (y-326)*1.39;
    const span = 39 + (y-326)*.79;
    const start = Math.floor(edge-10);
    const end = Math.ceil(edge+span);
    const source = Math.floor(596-(y-326)*.32);
    ctx.drawImage(atlas,source,y,end-start,1,start,y,end-start,1);
    for (let k=0;k<64;k++) {
      ctx.globalAlpha = .5+.5*Math.cos(k*Math.PI/64);
      ctx.drawImage(atlas,source+end-start+k,y,1,1,end+k,y,1,1);
    }
    ctx.globalAlpha = 1;
  }
  const warmth = ctx.createLinearGradient(340,455,630,565);
  warmth.addColorStop(0,'rgba(255,178,76,.24)');
  warmth.addColorStop(1,'rgba(255,182,85,0)');
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = warmth;
  ctx.fillRect(0,326,1254,300);
  ctx.restore();
}
function drawPierShade() {
  light.clearRect(0,0,1254,306);
  light.save();
  light.translate(0,-320);
  light.clip(boards);
  light.lineCap = 'round';
  function line(a,b,w) {
    light.lineWidth = w;
    light.beginPath();
    light.moveTo(...a);
    light.lineTo(...b);
    light.stroke();
  }
  // Project away from the painted sun (264,193). Perspective reduces
  // the projected height at the horizon; the right rail casts out to sea.
  for (const [lane,posts] of pierRails.entries()) {
    let previous;
    for (const [x,y,r,depth] of posts) {
      const dx = x-264, dy = y-193;
      const reach = Math.min(.46,(y-262)*.00165);
      const cast = h => [x+dx*reach*h,y+dy*reach*h];
      const foot = [x,y];
      line(foot,cast(.62),r*1.28);
      if (previous) {
        for (const level of [.22,.51]) {
          const a = previous.cast(level), b = cast(level);
          const mid = cast(level-.19), other = previous.cast(level-.19);
          light.beginPath();
          light.moveTo(...a);
          light.quadraticCurveTo((mid[0]+other[0])/2,(mid[1]+other[1])/2,...b);
          light.lineWidth = Math.max(1,r*.46);
          light.stroke();
        }
      }
      previous = { cast };
      const lamp = projections[lane][depth];
      if (!lamp) continue;
      const tip = cast(1.39);
      const length = r*3.25*(lane ? -1 : 1);
      const hook = [tip[0]+length,tip[1]];
      line(cast(.54),tip,r*.54);
      line(tip,[hook[0]+length*.13,hook[1]],r*.43);
      line(cast(1.14),[tip[0]+length*.42,tip[1]],r*.25);
      light.save();
      light.translate(...hook);
      const scale = r*4.35/lamp.sprite.height;
      light.transform(scale,0,-dx*reach*.68/lamp.sprite.height,
        -dy*reach*.68/lamp.sprite.height,0,0);
      light.rotate(lamp.angle);
      line([0,0],[0,lamp.sprite.height*.27],lamp.sprite.height*.056);
      light.drawImage(lamp.sprite,-lamp.pivot,0);
      light.restore();
    }
  }
  light.restore();
  light.globalCompositeOperation = 'source-in';
  light.fillStyle = dusk;
  light.fillRect(0,0,1254,306);
  light.globalCompositeOperation = 'source-over';
}
// Visible floor behind the zither, its legs, the sill and foreground petals.
const terrace = new Path2D(
  'M164 1156 H974 L966 1197 L980 1201 L989 1174 L1039 1172 ' +
  'L1045 1196 L1059 1194 L1050 1156 H1101 L1092 1181 L1108 1185 ' +
  'L1118 1184 L1112 1217 L1071 1234 L1063 1242 L1005 1254 ' +
  'H150 L165 1217 L175 1203 L163 1181 Z'
);
const lampsInHall = [];
// Portrait selection crops the outer bays. Hang the lamps from the visible
// beam and use the same attachment coordinates for their floor projection.
function positionHallLamps() {
  const width = frame.clientWidth;
  if (!width) return;
  const span = Math.min(1,coast.clientWidth/width);
  if (coast.parentNode === track)
    track.style.setProperty('--floor-depth', frame.clientHeight*.079 + 'px');
  for (const [lane,lamp] of lampsInHall.entries()) {
    if (!lamp) continue;
    const {canvas,pivot,sprite} = lamp;
    const side = lane ? 1 : -1;
    const openHeight = coast.clientHeight * 1254 / frame.clientHeight;
    const crop = Math.max(0,1254-openHeight);
    const hanging = Math.max(697,crop-4);
    const x = 627+side*Math.min(lane ? 487 : 472,span*477);
    const size = Math.min(1,span*1.57,openHeight*.00194);
    const tall = size*width/frame.clientHeight;
    canvas.style.top = hanging/12.54+'%';
    canvas.style.left = (x-pivot*size)/12.54+'%';
    canvas.style.width = sprite.width*size/12.54+'%';
    canvas.style.height = sprite.height*tall/12.54+'%';
    lamp.scale = size;
    const t = Math.min(1,Math.max(0,(span-.72)/.28));
    const inset = span*(lane ? 357 : -411);
    lamp.base = t*(lane ? 725 : 234)+(1-t)*((376+inset)/1.26+251);
  }
  restCoast();
}
function fitCoastSelection() {
  const body = document.body;
  if (body.dataset.v2Stage !== 'select') return;
  const panel = document.querySelector('main .layout aside');
  if (!panel || !panel.offsetHeight) return;
  const top = panel.getBoundingClientRect().top + scrollY;
  if (top > 150) body.style.setProperty('--scene-panel', Math.round(top)+'px');
}
const panelResize = new ResizeObserver(fitCoastSelection);
for (const el of document.querySelectorAll('main .layout,main .layout aside'))
  panelResize.observe(el);
window.addEventListener('resize',fitCoastSelection);
const hallResize = new ResizeObserver(positionHallLamps);
hallResize.observe(frame);
hallResize.observe(coast);
function terraceBoards(ctx) {
  ctx.save();
  ctx.clip(terrace);
  // Sample across uninterrupted board grain at the same height. Use
  // mirrored joins so the grain is continuous on either side of a seam.
  const clean = document.createElement('canvas');
  clean.width = 1254;
  clean.height = 100;
  const wood = clean.getContext('2d');
  for (let y=1156;y<1254;y++) {
    const start = y<1177 ? 564 : 512;
    const length = y<1177 ? 156 : 257;
    for (let k=-3;k<=4;k++) {
      const mirror = k%2 !== 0;
      wood.setTransform(mirror ? -1 : 1,0,0,1,
        start+(k+Number(mirror))*length,y-1156);
      wood.drawImage(atlas,start,y,length,1,0,0,length,1);
    }
  }
  wood.resetTransform();
  const sun = wood.createRadialGradient(249,30,0,249,30,245);
  sun.addColorStop(0,'rgba(255,184,73,.59)');
  sun.addColorStop(.42,'rgba(255,158,62,.32)');
  sun.addColorStop(1,'rgba(255,152,74,0)');
  wood.globalCompositeOperation = 'screen';
  wood.fillStyle = sun;
  wood.fillRect(0,0,1254,100);
  wood.globalCompositeOperation = 'destination-in';
  const blend = wood.createLinearGradient(150,0,1100,0);
  blend.addColorStop(0,'transparent');
  blend.addColorStop(.075,'black');
  blend.addColorStop(.91,'black');
  blend.addColorStop(1,'transparent');
  wood.fillStyle = blend;
  wood.fillRect(0,0,1254,100);
  ctx.drawImage(clean,0,1156);
  ctx.restore();
}
const hallInk = light.createLinearGradient(0,208,0,306);
hallInk.addColorStop(0,'rgba(62,28,42,.47)');
hallInk.addColorStop(.45,'rgba(74,34,55,.36)');
hallInk.addColorStop(1,'rgba(72,33,54,.26)');
function drawHallShade() {
  light.clearRect(0,0,1254,306);
  light.save();
  light.translate(0,-948);
  light.clip(terrace);
  // All elevated points follow the same ray away from the painted sun.
  const project = (x,y,h) => [x+(x-251)*h,y+(y-906)*h];
  const rail = (x,h) => project(x,1154,h);
  function bar(a,b,width) {
    light.lineWidth = width;
    light.beginPath();
    light.moveTo(...a);
    light.lineTo(...b);
    light.stroke();
  }
  light.lineCap = 'butt';
  for (const [x,w] of [[130,54],[374,33],[894,33],[1135,56]]) {
    const foot = w>40 ? 1170 : 1154;
    bar([x,foot],project(x,foot,w > 40 ? .43 : .22),w);
  }
  for (const h of [.025,.166]) bar(rail(135,h),rail(1090,h),h<.1?6:7);
  for (const x of [177,270,412,500,766,852,944]) {
    bar(rail(x,.025),rail(x,.166),6);
    bar(rail(x,.07),rail(x+43,.07),4);
    bar(rail(x+43,.07),rail(x+43,.119),4);
    bar(rail(x+43,.119),rail(x+18,.119),4);
  }
  // The eave and brackets stay fixed; silk and tassel pivot together.
  for (const [lane,lamp] of lampsInHall.entries()) {
    if (!lamp) continue;
    const base = lamp.base ?? (lane ? 725 : 234);
    const hook = rail(base,.312);
    const bracket = lane ? 1140 : 90;
    bar([bracket,hook[1]],hook,8);
    bar([bracket,hook[1]-26],[(bracket+hook[0])/2,hook[1]],5);
    const h = lamp.sprite.height;
    light.save();
    light.translate(...hook);
    const size = lamp.scale ?? 1;
    light.transform(.59*size,0,-(base-251)*.185*size/h,-248*.185*size/h,0,0);
    light.rotate(lamp.angle);
    bar([0,0],[0,36],5);
    light.drawImage(lamp.sprite,-lamp.pivot,0);
    light.restore();
  }
  light.restore();
  light.globalCompositeOperation = 'source-in';
  light.fillStyle = hallInk;
  light.fillRect(0,0,1254,306);
  light.globalCompositeOperation = 'source-over';
}
function fixture(x, top, lane, depth, rows) {
  const bottom = rows.at(-1)[0];
  const pad = Math.ceil((bottom - top) * .25) + 2;
  const left = Math.min(...rows.map(r => r[1])) - pad;
  const width = Math.max(...rows.map(r => r[2])) + pad - left;
  const height = bottom - top + 8;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const css = canvas.style;
  css.left = left / 12.54 + '%';
  css.top = top / 12.54 + '%';
  css.width = width / 12.54 + '%';
  css.height = height / 12.54 + '%';
  canvas.className = 'wind-lamp';
  frame.append(canvas);
  const cut = canvas.cloneNode();
  const paint = cut.getContext('2d');
  // The clean plate remains stationary behind this transparent sprite.
  for (let j = 1; j < rows.length; j++) {
    const [a, l, r] = rows[j - 1];
    const [b, endL, endR] = rows[j];
    for (let y = a; y < b; y++) {
      const u = (y - a) / (b - a);
      const start = Math.round(l + u * (endL - l));
      const end = Math.round(r + u * (endR - r));
      paint.drawImage(atlas, start, y, end - start, 1,
        start - left, y - top, end - start, 1);
    }
  }
  // Subpixel coverage softens the contour without blurring the silk.
  paint.globalCompositeOperation = 'destination-in';
  paint.beginPath();
  for (const [y,l] of rows) paint.lineTo(l-left+.45,y-top);
  for (const [y,,r] of rows.slice().reverse()) paint.lineTo(r-left-.45,y-top);
  paint.closePath();
  paint.fill();
  const projection = {sprite:cut,pivot:x-left,angle:0,canvas};
  if (top > 627) lampsInHall[lane] = projection;
  else projections[lane][depth] = projection;
  const ctx = canvas.getContext('2d');
  fixtures.push({ lane, depth, pavilion: top > 627, canvas,
    render(angle, glow) {
      ctx.clearRect(0, 0, width, height);
      projection.angle = angle;
      ctx.save();
      ctx.translate(x - left, 0);
      ctx.rotate(angle);
      ctx.drawImage(cut, left - x, 0);
      if (glow > .01) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(.65, glow * .55);
        ctx.drawImage(cut, left - x, 0);
      }
      ctx.restore();
    },
  });
}
// Stationary scenery is drawn once. Moving sprites never sample previous frames.
function backdrop(posts) {
  const plate = document.createElement('canvas');
  plate.width = plate.height = 1254;
  plate.className = 'still-coast';
  const ctx = plate.getContext('2d');
  ctx.drawImage(atlas, 0, 0);
  function patch(x,y,w,h,from,soft=5) {
    const tile = document.createElement('canvas');
    tile.width = w;
    tile.height = h;
    const c = tile.getContext('2d');
    c.drawImage(atlas,from,y,w,h,0,0,w,h);
    c.globalCompositeOperation = 'destination-in';
    for (const horizontal of [true,false]) {
      const size = horizontal ? w : h;
      const fade = c.createLinearGradient(0,0,horizontal?w:0,horizontal?0:h);
      fade.addColorStop(0,'transparent');
      fade.addColorStop(soft/size,'black');
      fade.addColorStop(1-soft/size,'black');
      fade.addColorStop(1,'transparent');
      c.fillStyle = fade;
      c.fillRect(0,0,w,h);
    }
    ctx.drawImage(tile,x,y);
  }
  // Fill only the silhouette plus its painted fringe. Sample matching
  // material on the same scanline, with a feathered contour, never a box.
  function restore(rows, donor, feather = 4) {
    for (let n = 1; n < rows.length; n++) {
      const [a,l,r] = rows[n-1];
      const [b,L,R] = rows[n];
      for (let y = a; y < b; y++) {
        const t = (y-a)/(b-a);
        const x = Math.round(l+(L-l)*t);
        const w = Math.round(r+(R-r)*t)-x;
        const [sx,sy] = donor(x,y);
        const distance = Math.min(y-rows[0][0],rows.at(-1)[0]-y);
        const opacity = Math.min(1,distance/feather);
        ctx.globalAlpha = opacity;
        ctx.drawImage(atlas,sx,sy,w,1,x,y,w,1);
        for (let k = 1; k < feather; k++) {
          ctx.globalAlpha = opacity * (1-k/feather);
          ctx.drawImage(atlas,sx-k,sy,1,1,x-k,y,1,1);
          ctx.drawImage(atlas,sx+w+k-1,sy,1,1,x+w+k-1,y,1,1);
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  const beside = dx => (x,y) => [x+dx,y];
  restore([[109,148,155],[127,145,158],[130,130,174],[142,126,179],
    [151,113,190],[191,111,191],[211,116,187],[220,130,174],
    [232,130,174],[236,146,156],[246,146,157],[289,139,158],
    [296,139,158]], (x,y) => [x+(y<234?197:54),y], 4);
  restore([[108,1130,1139],[127,1129,1140],[129,1113,1156],
    [141,1104,1166],[158,1095,1175],[201,1095,1175],[219,1110,1159],
    [231,1114,1156],[234,1130,1140],[289,1126,1147],[296,1126,1147]],
    beside(-94),4);
  for (const [x,y,b,r] of posts) {
    restore([[y,x-2,x+2],[y+r,x-r,x+r],[b-r-3,x-r,x+r],
      [b-r,x-2,x+2],[b+2,x-2,x+2]], beside(x<627?32:-32),2);
  }
  // Continue the horizon across the narrow opening behind each fringe.
  // Reflect the adjacent texture and crossfade the two shores.
  function join(x,y,w,h) {
    const bank = document.createElement('canvas');
    bank.width = w;
    bank.height = h;
    const c = bank.getContext('2d');
    for (let k=0; k<w; k++) {
      const mix = k/(w-1);
      c.globalAlpha = 1;
      c.drawImage(atlas,x-1-Math.floor(k*.55),y,1,h,k,0,1,h);
      c.globalAlpha = mix*mix*(3-2*mix);
      c.drawImage(atlas,x+w+Math.floor((w-1-k)*.55),y,1,h,k,0,1,h);
    }
    for (let j=0; j<h; j++) {
      ctx.globalAlpha = Math.min(1,j/5,(h-j)/5);
      ctx.drawImage(bank,0,j,w,1,x,y+j,w,1);
    }
    ctx.globalAlpha = 1;
  }
  join(133,232,32,68);
  join(1120,232,32,68);
  // A pillar is a vertical surface: continue its grain from the clean
  // section immediately below the tassel and keep its outer edge fixed.
  for (const [x,edge,dir] of [[155,157,1],[1114,1110,-1]]) {
    restore([[696,x-3,x+3],[726,x-4,x+4],[730,x-23,x+23],
      [740,x-23,x+23],[754,x-42,x+42],[800,x-42,x+42],
      [816,x-25,x+25],[836,x-25,x+25],[845,x-16,x+16],
      [912,x-17,x+17],[918,x-17,x+17]], (start,y) => {
        if (y<726) return [start-dir*12,y];
        return [start+dir*(y<840?94:45),y];
      }, 3);
    const left = dir===1 ? 107 : edge;
    const right = dir===1 ? edge : 1156;
    for (let y=720; y<923; y++) {
      const sy = 918 + Math.round(Math.abs(918-y)*.12);
      ctx.globalAlpha = Math.min(1,(y-720)/12,(923-y)/10);
      ctx.drawImage(atlas,left,sy,right-left,1,left,y,right-left,1);
    }
    ctx.globalAlpha = 1;
    const shade = ctx.createLinearGradient(0,696,0,845);
    shade.addColorStop(0,'#32100bc9');
    shade.addColorStop(1,'#32100b00');
    ctx.fillStyle = shade;
    ctx.fillRect(left,720,right-left,125);
  }
  // Reveal more timber below the left spray and open the sky at its tip.
  function timber(x,y,w,h) {
    const layer = document.createElement('canvas');
    layer.width = w;
    layer.height = h;
    const c = layer.getContext('2d');
    c.translate(w,0);
    c.scale(-1,1);
    c.drawImage(atlas,1254-x-w,y,w,h,0,0,w,h);
    c.setTransform(1,0,0,1,0,0);
    c.globalCompositeOperation = 'destination-in';
    const fade = c.createLinearGradient(0,0,0,h);
    fade.addColorStop(0,'transparent');
    fade.addColorStop(.26,'black');
    fade.addColorStop(.86,'black');
    fade.addColorStop(1,'transparent');
    c.fillStyle = fade;
    c.fillRect(0,0,w,h);
    const edge = c.createLinearGradient(0,0,w,0);
    edge.addColorStop(.68,'black');
    edge.addColorStop(1,'transparent');
    c.fillStyle = edge;
    c.fillRect(0,0,w,h);
    ctx.drawImage(layer,x,y);
  }
  timber(0,389,157,181);

  patch(249,-30,221,108,595,29);
  clearPaintedRail(ctx);
  terraceBoards(ctx);
  frame.prepend(plate);
}
atlas.onload = () => {
  fixture(151, 117, 0, 0, [
    [117,147,156],[130,147,156],[132,132,172],[141,132,172],
    [149,116,186],[164,111,191],
    [198,112,190],[219,131,172],[231,131,172],[232,147,156],[243,148,155],
    [288,141,156],[290,143,154],
  ]);
  fixture(1135, 114, 1, 0, [
    [114,1131,1139],[129,1131,1139],[130,1114,1155],[142,1102,1168],[166,1096,1175],
    [200,1098,1173],[219,1115,1155],[231,1115,1155],
    [232,1131,1139],[244,1131,1139],
    [288,1129,1145],[290,1131,1143],
  ]);
  fixture(155, 697, 0, 0, [
    [697,153,158],[726,152,159],[729,133,178],[740,133,178],
    [746,117,191],[756,112,197],[800,112,197],[817,131,179],
    [834,131,179],[841,142,166],[911,136,169],
  ]);
  fixture(1114, 697, 1, 0, [
    [697,1111,1117],[726,1110,1118],[730,1091,1136],[739,1091,1136],
    [746,1079,1149],[756,1072,1155],[800,1072,1155],[817,1090,1137],
    [834,1090,1137],[841,1103,1129],[911,1100,1131],
  ]);
  positionHallLamps();
  const posts = [
    [439,242,297,12],[807,241,298,12],[496,273,301,7],[745,273,301,7],
    [525,287,305,5],[718,287,305,5],[548,296,309,3],[701,296,309,3],
  ];
  backdrop(posts);
  posts.forEach(([x,y,b,r], i) => {
    fixture(x,y,i % 2,1 + Math.floor(i / 2),[
      [y,x-1,x+1],[y+r,x-r,x+r],[b-r-6,x-r,x+r],
      [b-r,x-2,x+2],[b,x-1,x+1],
    ]);
  });
  restCoast();
};
function restCoast() {
  if (!coast.isConnected) return;
  const pavilion = document.body.dataset.collection === 'minzheng';
  if (!motionPref.matches && !document.body.classList.contains('reduce-feedback'))
    return;
  if (document.body.dataset.v2Stage === 'landing') return;
  brush?.clearRect(0,0,1254,130);
  for (const f of fixtures) {
    f.canvas.hidden = f.pavilion !== pavilion;
    if (!f.canvas.hidden) f.render(0,0);
  }
  const offset = pavilion ? 948 : 320;
  floorShade.style.top = offset/12.54+'%';
  floorShade.dataset.offset = String(offset);
  if (pavilion) drawHallShade();
  else drawPierShade();
}
let lastBreeze = -Infinity;
function breeze() {
  const now = performance.now();
  if (now - lastBreeze < 32) return;
  lastBreeze = now;
  const { collection, v2Stage } = document.body.dataset;
  const pavilion = collection === 'minzheng' && v2Stage !== 'landing';
  function swing(lane, depth, render) {
    const phase = now / 1000 - depth * .23 - lane * .56;
    const wind = .064 * Math.sin(phase * 1.45) + .023 * Math.sin(phase * 2.2);
    const t = (now - gust[lane]) / 1000 - depth * .075;
    const hit = t >= 0 && t < 2 ? strength[lane] * Math.exp(-2.4 * t) : 0;
    const kick = hit ? hit * Math.sin(t * 9) * (lane ? -1 : 1) : 0;
    render(wind + kick * .16, hit);
  }
  for (const f of fixtures) {
    f.canvas.hidden = f.pavilion !== pavilion;
    if (!f.canvas.hidden) swing(f.lane, f.depth, f.render);
  }
  const offset = pavilion ? 948 : 320;
  if (floorShade.dataset.offset !== String(offset)) {
    floorShade.dataset.offset = String(offset);
    floorShade.style.top = offset / 12.54 + '%';
  }
  if (pavilion) drawHallShade();
  else drawPierShade();
}
let atlasStarted = false;
let weather;
function syncCoast() {
  const body = document.body;
  const stage = body.dataset.v2Stage;
  const quiet = motionPref.matches || body.classList.contains('reduce-feedback');
  if (quiet) clearHitEffects();
  const host = {
    landing: document.querySelector('.v2-landing-art'),
    select: body,
    play: track,
  }[stage];
  const still = quiet && stage !== 'landing';
  if (!host || (quiet && !still) || document.hidden || !window.gsap) {
    window.gsap?.ticker.remove(drawSurf);
    window.gsap?.ticker.remove(breeze);
    weather?.kill();
    weather = null;
    coast.remove();
    return;
  }
  if (coast.parentNode !== host) host.prepend(coast);
  if (stage === 'select') requestAnimationFrame(fitCoastSelection);
  if (stage !== 'landing') requestAnimationFrame(positionHallLamps);
  if (still) {
    window.gsap.ticker.remove(drawSurf);
    window.gsap.ticker.remove(breeze);
    weather?.kill();
    weather = null;
  }
  if (weather) return;
  if (!atlasStarted) {
    atlasStarted = true;
    const url = getComputedStyle(coast.querySelector('.cloud-bank')).backgroundImage;
    atlas.src = url.slice(5, -2);
  }
  if (still) {
    restCoast();
    return;
  }
  window.gsap.ticker.add(breeze);
  window.gsap.ticker.add(drawSurf);
  // Each fixed stencil has clearance for the full travel on both sides.
  weather = window.gsap.timeline();
  coast.querySelectorAll('.cloud-bank').forEach((layer, index) => {
    const drift = index ? 1.35 : 1.12;
    weather.fromTo(layer, { xPercent: -drift }, {
      xPercent: drift, duration: index ? 16 : 12,
      repeat: -1, yoyo: true, ease: 'sine.inOut',
    }, 0);
  });
}
new MutationObserver(syncCoast).observe(document.body, {
  attributes: true, attributeFilter: ['class','data-v2-stage','data-collection'],
});
motionPref.addEventListener('change', syncCoast);
document.addEventListener('visibilitychange', syncCoast);
window.addEventListener('load', syncCoast);
syncCoast();
