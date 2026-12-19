// Isolated artwork for the island skin. The simulation owns all timing, positions and scoring.
import * as THREE from 'three';

const art = {};
const ui = {};
const prefix = './neon/';
export async function loadIslandArt(files) {
  await Promise.all(files.filter(path => !path.startsWith('vehicles/')).map(async path => {
    const img = new Image();
    img.src = prefix + path;
    await img.decode();
    const key = path.split('/').pop().split('.')[0];
    if (path.startsWith('ui/') || key.startsWith('fx_')) ui[key.replace(/^ui_/, '')] = img;
    else art[key] = img;
  }));
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = './css/island-racing.css';
  document.head.appendChild(style);
  // The island keeps the race and its score card only; the PoseVerse agent, history and privacy pages stay out.
  for (const selector of ['#screen-report .decision-evidence-panel', '#screen-report .history-panel', '#agent-game-bubble']) {
    document.querySelector(selector)?.remove();
  }
  document.querySelector('#btn-home').textContent = '返回地图';
  const pauseExit = document.querySelector('#btn-pause-exit');
  if (pauseExit) pauseExit.textContent = '返回地图';
  return { hud, countdown, target, update, paper: ui.hud_card_frame, lettering };
}

function hud(game, { speed, progress, energy, lineName, sceneProfile, position, totalCars, lapSeconds, distance, palmState }) {
  const ctx = game.ctx;
  if (game.city.boost > 0 || speed > 98) {
    ctx.save();
    ctx.globalAlpha = Math.min(.85, game.city.boost + Math.max(0, speed - 98) / 48);
    ctx.drawImage(ui.fx_speed_lines, 0, 0, 1280, 720);
    ctx.restore();
  }
  const ink = '#563623';
  const text = (label, x, y, size, color = ink) => {
    ctx.font = '850 ' + size + 'px "Microsoft YaHei", system-ui';
    ctx.fillStyle = color;
    ctx.fillText(label, x, y);
  };
  const card = (x, y, w, h) => ctx.drawImage(ui.hud_card_frame, x, y, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  card(22, 18, 198, 91);
  text(sceneProfile.competition ? 'P' + position + ' / ' + totalCars : sceneProfile.label, 121, 51, 25, '#9d4230');
  text(distance + ' m', 121, 80, 17);
  card(898, 18, 152, 75);
  text(Math.floor(lapSeconds / 60) + ':' + String(lapSeconds % 60).padStart(2, '0'), 974, 55, 30);
  card(464, 20, 352, 55);
  text((palmState || lineName) + '   ·   能量 ' + energy + '%', 640, 48, 17);
  if (sceneProfile.circuit) game._drawRacingMiniMap();
  ctx.drawImage(ui.hud_speedometer_bg, 1066, 484, 192, 148);
  text(speed, 1162, 568, 38);
  text('KM/H   G' + (game.city.powertrain?.gear || 1), 1162, 600, 16, '#245b55');
  const x = 360, y = 692, w = 560;
  ctx.lineCap = 'round';
  for (const [color, width, ratio] of [[ink, 20, 1], ['#ffebc9', 15, 1], ['#469e99', 9, progress]]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * ratio, y);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x + w * progress, y);
  ctx.scale(-1, 1);
  ctx.drawImage(ui.progress_kart_icon, -40, -42, 80, 38);
  ctx.restore();
}

function countdown(game, stage, isGo, scale) {
  const ctx = game.ctx;
  ctx.save();
  ctx.translate(640, 214);
  ctx.scale(scale, scale);
  const size = isGo ? 230 : 131;
  ctx.drawImage(ui[isGo ? 'countdown_go' : 'countdown_' + (4 - stage)], -size / 2, -90, size, 132);
  for (let i = 0; i < 3; i++) {
    ctx.filter = (isGo || i < stage) ? 'none' : 'brightness(0.38)';
    ctx.drawImage(isGo ? ui.start_lights_green : ui.start_lights_red, (i - 1) * 52 - 22, 53, 44, 44);
  }
  ctx.restore();
}

import { getRacingVehicleTransform } from './racing-world-motion.js';
import { RACING_TRACK_LENGTH } from './racing-track-path.js';

const textures = new Map();
function texture(key) {
  if (!textures.has(key)) {
    const map = new THREE.Texture(art[key]);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    map.needsUpdate = true;
    textures.set(key, map);
  }
  return textures.get(key);
}

const foot = { olive: .07, flowers: .25, fence: .22, rocks: .19, boat: .014 };
function cutout(key, span, center = false) {
  const material = new THREE.SpriteMaterial({
    map: texture(key), alphaTest: 0.12, toneMapped: false, fog: false,
  });
  const item = new THREE.Sprite(material);
  item.name = key;
  if (!center) item.center.set(.5, foot[key] || 0);
  item.scale.set(span, span * art[key].height / art[key].width, 1);
  return item;
}

function target(type, kind) {
  if (type === 'coin') return cutout('coin', .62, true);
  if (type === 'boost') return surface('prop_boost_pad', 1.28, 1.8);
  if (type === 'sign' || type === 'curve' || kind === 'sign') return cutout('arrow', 1.1, true);
  return kind === 'barrier' ? cutout('fence', 1.18) : cutout('cone', .6, true);
}

function surface(key, width, length, repeats = 1) {
  const map = texture(key).clone();
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.y = repeats;
  map.needsUpdate = true;
  const mat = new THREE.MeshBasicMaterial({ map, transparent: false, alphaTest: .15, toneMapped: false, fog: false });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
  plane.rotation.x = -Math.PI / 2;
  return plane;
}

function coast(scene) {
  const root = new THREE.Group();
  scene.scene.add(root);
  const road = surface('road_asphalt_tile', 5.1, 120, 15);
  road.position.set(0, 0, -48);
  root.add(road);
  const verge = surface('verge', 19, 120, 15);
  verge.position.set(-5, -.025, -48);
  verge.material.map.wrapS = THREE.MirroredRepeatWrapping;
  verge.material.map.repeat.x = 2;
  root.add(verge);
  const placements = [];
  function add(key, x, d, span) {
    const item = cutout(key, span);
    root.add(item);
    placements.push({ item, x, d });
  }
  for (let i = 0; i < 14; i++) {
    const d = 6 * i;
    const [key, width] = [['olive',4],['house',5],['cypress',5],['olive',4.6],['parasol',2.4],['house',4.4],['cypress',4.3]][i % 7];
    add(key, -4.7 - width * .3, d, width);
    add(i % 2 ? 'rocks' : 'flowers', -3.6, d + 1.7, 1.5);
    add('fence', 3.65, d, 1.95);
    if (i % 3 !== 1) add('rocks', 4.9, d + 2.5, 1.9 + i % 4 * .35);
    if (i === 2) add('lighthouse', 11, d + 10, 6.5);
    if (i % 7 === 5) add('boat', 12, d + 4, 2.5);
    if (i % 4 === 2) add('arrow', -3.2, d + 3, 1.9);
  }
  const curbs = [-1, 1].map(sign => {
    const curb = surface('road_curb_tile', .32, 120, 30);
    curb.position.set(2.71 * sign, 0, -48);
    root.add(curb);
    return curb;
  });
  const line = surface('track_start_finish_line', 5.1, .64);
  root.add(line);
  const gate = cutout('gantry', 7.9);
  root.add(gate);
  return { root, line, curbs, gate, road, verge, placements, ...environment(root) };
}

function update(scene, state) {
  const circuit = scene.isRacingCircuitActive();
  const { root, line, curbs, gate, panorama, hills, sea, road, verge, placements } = scene.islandScenery ??= coast(scene);
  panorama.position.copy(scene.camera.position);
  hills.position.copy(scene.camera.position);
  hills.position.y += 16;
  sea.position.x = scene.camera.position.x;
  sea.position.z = scene.camera.position.z;
  for (const object of [scene.skyDome, scene.shadow, scene.carContactShadow, scene.cityTrackRoot, scene.cyberBuildings, scene.neonFloorGrid, scene.citySceneryRoot,
    scene.racingUnderpassRoot, scene.speedTunnel, scene.speedTrail, scene.racingRain, scene.speedParticles?.particles]) {
    if (object) object.visible = false;
  }
  for (const ad of scene.hologramBillboards || []) ad.mesh.visible = false;
  const distance = circuit ? state.trackDistance || 0 : (state.distance || 0) * 1.18;
  // The straight is timed. Display a finish line on the final approach without changing the clock.
  const gateZ = state.secondsLeft < 3 && distance > 20
    ? -1 - state.secondsLeft * Math.max(12, state.forwardPace * 1.18)
    : distance - 12;
  if (circuit) scene.islandCircuit ??= circuitView(scene, root);
  if (scene.islandCircuit) scene.islandCircuit.visible = circuit;
  gate.visible = circuit || gateZ < 2;
  line.visible = !circuit && gate.visible;
  line.position.set(0, .01, gateZ);
  for (const curb of curbs) {
    curb.visible = !circuit;
    curb.material.map.offset.y = -(distance / 4) % 1;
  }
  if (circuit) {
    gate.position.copy(getRacingVehicleTransform(0).position);
    gate.scale.set(20, 12, 1);
  } else {
    gate.position.set(0, -.12, gateZ);
    gate.scale.set(7.9, 4.6, 1);
  }
  road.visible = verge.visible = !circuit;
  verge.material.map.offset.y = -(distance / 8) % 1;
  road.material.map.offset.y = -(distance / 8) % 1;
  for (const { item, x, d } of placements) {
    const ahead = (d - distance % 84 + 168 + 4) % 84 - 4;
    if (!circuit) {
      item.position.set(x, x > 5 ? -.5 : 0, -ahead);
    } else {
      const pos = getRacingVehicleTransform((state.trackDistance || 0) + ahead, Math.sign(x) * Math.min(18, Math.abs(x * 3))).position;
      item.position.copy(pos);
    }
  }
}

function environment(root) {
  const panorama = new THREE.Mesh(new THREE.SphereGeometry(245, 64, 32),
    new THREE.MeshBasicMaterial({ map: texture('sky_coastal_day_2to1'), side: THREE.BackSide,
      fog: false, toneMapped: false, depthWrite: false }));
  panorama.renderOrder = -5;
  const strip = texture('sky_backdrop_horizon_strip');
  strip.wrapS = THREE.MirroredRepeatWrapping;
  strip.repeat.x = 4;
  const hills = new THREE.Mesh(new THREE.CylinderGeometry(110, 110, 43, 96, 1, true),
    new THREE.MeshBasicMaterial({ map: strip, side: THREE.BackSide, transparent: true, alphaTest: .1,
      fog: false, toneMapped: false, depthWrite: false }));
  hills.renderOrder = -4;
  root.add(panorama, hills);
  const sea = surface('sky_coastal_day_2to1', 400, 400);
  sea.material.map.repeat.set(5, .38);
  sea.material.map.wrapS = THREE.MirroredRepeatWrapping;
  sea.position.y = -.52;
  root.add(sea);
  return { panorama, hills, sea };
}

// Sample the existing banked track for a visual overlay. No independent lane, collision or motion model.
function circuitStrip(root, key, left, right, repeats, length = RACING_TRACK_LENGTH, rise = 0) {
  const steps = Math.ceil(length / 1.25);
  const vertices = [], uv = [], indices = [];
  for (let i = 0; i <= steps; i++) {
    const fraction = i / steps;
    for (const lateral of [left, right]) {
      const p = getRacingVehicleTransform(length * fraction, lateral).position;
      vertices.push(p.x, p.y + rise, p.z);
      uv.push(lateral === left ? 0 : 1, fraction * repeats);
    }
    const j = i * 2;
    if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const map = texture(key);
  map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  const strip = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map, side: THREE.DoubleSide, toneMapped: false, fog: false,
  }));
  root.add(strip);
}

function circuitView(scene, root) {
  const track = new THREE.Group();
  root.add(track);
  circuitStrip(track, 'road_asphalt_tile', -7.5, 7.5, Math.round(RACING_TRACK_LENGTH / 18));
  circuitStrip(track, 'track_start_finish_line', -7.5, 7.5, 1, 1.88, .015);
  for (const sign of [-1, 1]) {
    circuitStrip(track, 'road_curb_tile', 7.5 * sign, 8.3 * sign, Math.round(RACING_TRACK_LENGTH / 6));
    circuitStrip(track, 'verge', 8.3 * sign, 22 * sign, Math.round(RACING_TRACK_LENGTH / 14));
  }
  for (const object of scene.raceCircuitRoot.children) {
    if (object !== scene.racingRivalsRoot) object.visible = false;
  }
  return track;
}

// Keep the arcade labels legible against both sky and asphalt.
function lettering(ctx, text, x, y, opacity) {
  const energy = text === '+能量';
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(energy ? -.09 : -.045);
  ctx.globalAlpha = Math.min(1, opacity * 3);
  ctx.font = '1000 40px "KaiTi", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const label = energy ? text : '碰撞！';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#fff5d6';
  ctx.strokeText(label, 0, 1);
  ctx.lineWidth = 9;
  ctx.strokeStyle = energy ? '#183c36' : '#561b16';
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = energy ? '#ffe662' : '#fff4ea';
  ctx.fillText(label, 0, 0);
  ctx.restore();
}
