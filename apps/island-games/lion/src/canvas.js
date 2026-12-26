/** 画布适配、坐标与动态节奏曲线。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.resize = function resize() {
    $game.DPR = Math.min(2, window.devicePixelRatio || 1);
    $game.cv.width = Math.floor(innerWidth * $game.DPR);
    $game.cv.height = Math.floor(innerHeight * $game.DPR);
    $game.VS = Math.min(innerWidth / $game.VW, innerHeight / $game.VH);
    $game.VOX = (innerWidth - $game.VW * $game.VS) / 2;
    $game.VOY = (innerHeight - $game.VH * $game.VS) / 2;
  };

  $game.persp = function persp(y) {
    return 0.45 + ((y - 340) / 380) * 0.75;
  };

  $game.difficultyAt = function difficultyAt(st) {
    const t = Math.max(0, st);
    if (t < 30)
      return {
        stage: 1,
        name: '热身',
        bpm: 80 + (t / 30) * 20,
        pressure: 0.08 + (t / 30) * 0.14,
        window: 1.0,
        spawn: 0.9,
      };
    if (t < 60)
      return {
        stage: 2,
        name: '加速',
        bpm: 100 + ((t - 30) / 30) * 40,
        pressure: 0.24 + ((t - 30) / 30) * 0.22,
        window: 0.82,
        spawn: 1.25,
      };
    if (t < 90)
      return {
        stage: 3,
        name: '混乱',
        bpm: 140 + ((t - 60) / 30) * 40,
        pressure: 0.48 + ((t - 60) / 30) * 0.28,
        window: 0.66,
        spawn: 1.7,
      };
    return {
      stage: 4,
      name: '极限',
      bpm: 180 + Math.min(22, (t - 90) * 1.1),
      pressure: 0.78 + Math.min(0.22, (t - 90) / 45),
      window: 0.52,
      spawn: 2.2,
    };
  };

  $game.bpmAt = function bpmAt(st) {
    return $game.difficultyAt(st).bpm;
  };

  $game.beatIntervalAt = function beatIntervalAt(st) {
    return 60 / Math.max(60, $game.bpmAt(st));
  };
}

export function initialize() {
  $game.cv = $game.$('cv');

  $game.ctx = $game.cv.getContext('2d');

  $game.DPR = 1;

  $game.VS = 1;

  $game.VOX = 0;

  $game.VOY = 0;

  addEventListener('resize', $game.resize);

  $game.resize();

  $game.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  $game.lerp = (a, b, k) => a + (b - a) * k;
}
