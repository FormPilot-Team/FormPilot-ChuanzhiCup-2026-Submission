/** 常量、动作阈值与会话状态。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {}

export function initialize() {
  $game.$ = (id) => document.getElementById(id);

  $game.VW = 1280;

  $game.VH = 720;

  $game.BEAT = 0.6;

  $game.STEP = 0.15;

  $game.SONG_LEN = 101;

  $game.MP_VER = '0.10.14';

  $game.MP_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + $game.MP_VER;

  $game.MP_LOCAL_BASE = new URL('vendor/mediapipe', location.href).href;

  $game.MP_MODEL =
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

  $game.MP_MODEL_LOCAL = 'models/pose_landmarker_lite.task';

  $game.MP_WASM_LOCAL = 'vendor/mediapipe/wasm';

  $game.KP = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

  $game.SEGS = [
    {
      id: 'QISHI',
      from: 0,
      to: 12,
      name: '起势',
      drum: '起势鼓',
      hint: '听鼓伏身蓄力，再起身起势',
    },
    {
      id: 'XINGZHEN',
      from: 12,
      to: 33.6,
      name: '行阵·引阵',
      drum: '行阵鼓',
      hint: '按提示左右引阵，每次命中阵线收拢一档',
    },
    {
      id: 'FORK1',
      from: 33.6,
      to: 38.4,
      name: '岔路一·选阵',
      drum: '变阵鼓·钹进',
      hint: '左挥进长蛇道（红·窄阵），右挥进蝶翼道（蓝·宽阵）',
    },
    { id: 'BIANZHEN', from: 38.4, to: 59.4, name: '变阵·穿阵', drum: '变阵鼓', hint: '' },
    {
      id: 'FORK2',
      from: 59.4,
      to: 64.8,
      name: '岔路二·挂青台',
      drum: '变阵鼓·钹进',
      hint: '左挥选左台挂青，右挥选右台挂青',
    },
    {
      id: 'GUOMEN',
      from: 64.8,
      to: 74.4,
      name: '过门·移阵',
      drum: '过门鼓',
      hint: '队伍移向合阵位，准备上举',
    },
    {
      id: 'XUSHI',
      from: 74.4,
      to: 96.0,
      name: '合阵蓄势·极限',
      drum: '蓄势鼓·渐密',
      hint: '双臂上举并保持，锣响后释放',
    },
    { id: 'HEZHEN', from: 96.0, to: 99.0, name: '采青收束', drum: '合阵锣钹', hint: '' },
    { id: 'OUTRO', from: 99.0, to: $game.SONG_LEN, name: '收势', drum: '收尾鼓', hint: '演出完成' },
  ];

  $game.PARAMS = {
    std: {
      SQUAT: { enter: 0.12, exit: 0.06, confirm: 0.42, hold: 0.0, exitHold: 0.1, cooldown: 0.32 },
      SWING: { enter: 0.92, exit: 0.68, confirm: 0.14, hold: 0.0, exitHold: 0.06, cooldown: 0.32 },
      RAISE: { enter: 0.18, exit: 0.03, confirm: 0.58, hold: 0.0, exitHold: 0.12, cooldown: 0.32 },
    },
    low: {
      SQUAT: { enter: 0.08, exit: 0.04, confirm: 0.35, hold: 0.0, exitHold: 0.1, cooldown: 0.35 },
      SWING: { enter: 0.75, exit: 0.5, confirm: 0.2, hold: 0.0, exitHold: 0.06, cooldown: 0.4 },
      RAISE: { enter: 0.05, exit: -0.05, confirm: 0.45, hold: 0.0, exitHold: 0.12, cooldown: 0.4 },
    },
    // 动作教学专用：仅在 G.flow==='TUTORIAL' 时由 paramSet() 返回，不影响正式表演判定
    teachStd: {
      SQUAT: { enter: 0.12, exit: 0.06, confirm: 0.42, hold: 0.0, exitHold: 0.1, cooldown: 0.32 },
      SWING: { enter: 0.92, exit: 0.68, confirm: 0.14, hold: 0.0, exitHold: 0.06, cooldown: 0.32 },
      RAISE: { enter: 0.18, exit: 0.03, confirm: 0.58, hold: 0.0, exitHold: 0.12, cooldown: 0.32 },
    },
    teachLow: {
      SQUAT: { enter: 0.08, exit: 0.04, confirm: 0.35, hold: 0.0, exitHold: 0.1, cooldown: 0.35 },
      SWING: { enter: 0.75, exit: 0.5, confirm: 0.2, hold: 0.0, exitHold: 0.05, cooldown: 0.4 },
      RAISE: { enter: 0.05, exit: -0.05, confirm: 0.45, hold: 0.0, exitHold: 0.12, cooldown: 0.4 },
    },
  };

  $game.G = {
    flow: 'ENTRY',
    lowImpact: false,
    wantCam: false,
    inputMode: 'SIMULATED_INPUT',
    perfModes: new Set(),
    paused: false,
    lost: false,
    lostSim: false,
    lostSince: 0,
    okSince: null,
    lock: null,
    songStart: 0,
    P: null,
    tut: null,
    calib: null,
    calibResult: '未校准',
    debug: new URLSearchParams(location.search).get('debug') === '1',
    rt: 0,
    fps: 60,
    cam: { x: 0, tx: 0, zoom: 1, tzoom: 1 },
    floorOff: 0,
    lastDrumRT: -9,
    lastCymRT: -9,
    lastBeatRT: -9,
    hitQ: [],
    particles: [],
    toastOnce: {},
    audioOffset: 0,
    videoOffset: 0,
    shake: 0,
    flash: 0,
    blur: 0,
    beatEnergy: 0,
    beatmap: [],
    highSens: false,
    errorVisualUntil: 0,
  };
}
