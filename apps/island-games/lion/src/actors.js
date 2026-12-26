/** 青狮与队列动画状态。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.greenX = function greenX() {
    const P = $game.G.P;
    return !P || !P.side ? 640 : P.side === 'L' ? 470 : 810;
  };

  $game.greenY = function greenY() {
    const P = $game.G.P;
    if (!P || !P.ending || $game.songT() < P.endStart || P.ending === 'HIGH') return 200;
    let e = $game.songT() - P.endStart - (P.ending === 'LOW_BREAK' ? 1.4 : 0);
    return 200 + $game.clamp(e / 1.0, 0, 1) * 290;
  };

  $game.updateLion = function updateLion(dt) {
    const L = $game.LION.L,
      P = $game.G.P,
      st = P ? $game.songT() : 0;
    let pose = 'idle',
      tx = 640,
      ty = 520,
      jump = 0,
      green = false,
      mouthOv = null;
    $game.LION.caption = '';
    if ($game.G.flow === 'INTRO') {
      tx = 860;
      const per = 1.8,
        tt = $game.G.rt - ($game.G.introT0 || 0),
        k = Math.floor(tt / per) % 5,
        ph = (tt % per) / per;
      pose = ['crouch', 'rise', 'charge', 'leap', 'lowpass'][k];
      $game.LION.caption = $game.POSE_NAME[pose];
      if (pose === 'leap') {
        jump = Math.sin(Math.min(1, ph / 0.6) * Math.PI) * 100;
        green = ph > 0.35;
      }
      if (pose === 'lowpass') {
        ty = 545;
        green = ph > 0.4;
      }
    } else if ($game.G.flow === 'PERFORMANCE' && P.ending && st >= P.endStart) {
      const e = st - P.endStart,
        gx = $game.greenX();
      if (P.ending === 'HIGH') {
        pose = 'leap';
        if (e < 1.3) {
          jump = Math.sin((e / 1.3) * Math.PI) * 120;
          tx = 640 + (gx - 640) * Math.min(1, e / 0.65);
          green = e > 0.62;
        } else {
          tx = 640 + (gx - 640) * Math.max(0, 1 - (e - 1.3) / 1.5);
          green = true;
          mouthOv = 0.4;
          jump = Math.abs(Math.sin(e * 3)) * 10;
        }
      } else {
        let e2 = e;
        if (P.ending === 'LOW_BREAK') {
          if (e < 1.4) {
            pose = 'breakout';
            tx = 640 + Math.sin(e * 14) * 30;
          }
          e2 = e - 1.4;
        }
        if (e2 >= 0) {
          pose = 'lowpass';
          const k = Math.min(1, e2 / 1.6);
          tx = 640 + (gx - 640) * k;
          ty = 520 + k * 40;
          green = e2 > 1.4;
          if (e2 > 4.5) {
            const k2 = Math.min(1, (e2 - 4.5) / 1.5);
            tx = $game.lerp(gx, 640, k2);
            ty = $game.lerp(560, 530, k2);
            if (e2 > 6) pose = 'rise';
            mouthOv = 0.45;
          }
        }
      }
    } else if ($game.G.flow === 'TUTORIAL' || $game.G.flow === 'PERFORMANCE') {
      const sR = $game.M.RAISE.state,
        sS = $game.M.SQUAT.state;
      if (sR === 'CONFIRMED' || sR === 'HOLDING') pose = 'charge';
      else if (sR === 'CANDIDATE') pose = 'rise';
      else if (sS === 'CANDIDATE' || sS === 'CONFIRMED' || sS === 'HOLDING') pose = 'crouch';
      else if ($game.LION.anim && $game.G.rt < $game.LION.anim.until) pose = $game.LION.anim.name;
    }
    const T = $game.POSES[pose],
      k = Math.min(1, dt * 9);
    L.pose = pose;
    for (const key of ['crouch', 'raise', 'low', 'shake']) L[key] += (T[key] - L[key]) * k;
    let mt = mouthOv !== null ? mouthOv : T.mouth;
    if (pose === 'idle') mt += Math.sin($game.G.rt * 2.2) * 0.12;
    L.mouth += (mt - L.mouth) * Math.min(1, dt * 12);
    if (pose === 'charge' && P && st > 74.4 && st < 96)
      L.shake = 0.3 + $game.clamp((st - 74.4) / 21.6, 0, 1) * 0.8;
    $game.LION.turnPulse *= Math.exp(-dt * 3.2);
    L.turn += ($game.LION.turnPulse - L.turn) * Math.min(1, dt * 14);
    L.jump += (jump - L.jump) * Math.min(1, dt * 16);
    L.x += (tx - L.x) * Math.min(1, dt * 4);
    L.y += (ty - L.y) * Math.min(1, dt * 4);
    L.hasGreen = green;
    // 毛边、眨眼与铃铛共用动画时钟；暂停/失去追踪时保持当前画面。
    L.animTime += dt;
  };

  $game.colPos = function colPos(side, j, gap) {
    const y = 360 + j * 48;
    return { x: 640 + side * gap * $game.persp(y) * 1.25, y };
  };

  $game.troupeReset = function troupeReset() {
    $game.TROUPE.forEach((m) => {
      const p = $game.colPos(m.side, m.j, 330);
      m.x = p.x;
      m.y = p.y;
      m.wait = 0;
    });
  };

  $game.troupeEnter = function troupeEnter(dir) {
    $game.TROUPE.forEach((m, k) => {
      m.x = dir === 'L' ? -80 - k * 25 : 1360 + k * 25;
      m.wait = k * 0.08;
    });
  };

  $game.troupeTarget = function troupeTarget(m, st, t) {
    const P = $game.G.P;
    if (!P) return $game.colPos(m.side, m.j, 330);
    if (P.ending && st >= P.endStart) {
      if (P.ending === 'HIGH') {
        const a = Math.PI * 0.85 + (m.i / 9) * Math.PI * 1.3;
        return { x: 640 + Math.cos(a) * 300, y: 470 + Math.sin(a) * 96 };
      } // 合阵：围成半环
      return { x: 640 + m.side * (440 + m.j * 28), y: 390 + m.j * 52 }; // 分流：让出通道
    }
    if (st >= 70) {
      if (P.route === 'L') {
        const a = Math.PI * 0.8 + (m.i / 9) * Math.PI * 1.4 + Math.sin(t * 0.8) * 0.05,
          r = 300 - m.i * 10;
        return { x: 640 + Math.cos(a) * r, y: 480 + Math.sin(a) * r * 0.32 };
      } // 蛇身盘绕
      const a = Math.PI + (m.i / 9) * Math.PI;
      return { x: 640 + Math.cos(a) * 340, y: 500 + Math.sin(a) * 130 }; // 双翼合拢成半圆
    }
    if (P.route === 'L') {
      const p = $game.colPos(m.side, m.j, 120);
      p.x += Math.sin(m.j * 0.9 - t * 3) * 30 * $game.persp(p.y);
      return p;
    } // 窄阵蛇行
    if (P.route === 'R') {
      const open = 1 + 0.15 * Math.sin((t * Math.PI) / 1.2);
      const p = $game.colPos(m.side, m.j, (300 + 70 * Math.sin(m.j * 0.8)) * open);
      return p;
    } // 宽阵展翼
    return $game.colPos(m.side, m.j, [330, 290, 250, 215, 185][P.level]);
  };

  $game.updateTroupe = function updateTroupe(dt) {
    const st = $game.G.P ? $game.songT() : 0;
    for (const m of $game.TROUPE) {
      if (m.wait > 0) {
        if (!$game.G.paused && !$game.G.lost) m.wait -= dt;
        continue;
      }
      const p = $game.troupeTarget(m, st, $game.G.rt),
        k = Math.min(1, dt * 4);
      m.x += (p.x - m.x) * k;
      m.y += (p.y - m.y) * k;
    }
  };
}

export function initialize() {
  $game.POSES = {
    idle: { crouch: 0, raise: 0, mouth: 0.25, low: 0, shake: 0 },
    crouch: { crouch: 1, raise: 0, mouth: 0.1, low: 0, shake: 0 }, // 伏身
    rise: { crouch: 0, raise: 0.45, mouth: 0.85, low: 0, shake: 0 }, // 起势
    charge: { crouch: 0.2, raise: 1, mouth: 0.45, low: 0, shake: 0.5 }, // 蓄力·举狮
    leap: { crouch: 0.4, raise: 1, mouth: 1, low: 0, shake: 0 }, // 高姿采青
    lowpass: { crouch: 0.8, raise: 0, mouth: 0.5, low: 1, shake: 0 }, // 低姿穿出
    breakout: { crouch: 0.3, raise: 0.2, mouth: 0.7, low: 0, shake: 1 }, // 突围
  };

  $game.POSE_NAME = {
    crouch: '伏身',
    rise: '起势',
    charge: '蓄力·举狮',
    leap: '高姿采青',
    lowpass: '低姿穿出',
  };

  $game.LION = {
    L: null,
    turnPulse: 0,
    anim: null,
    artDemo: null,
    caption: '',
    reset() {
      this.L = {
        x: 640,
        y: 520,
        crouch: 0,
        raise: 0,
        mouth: 0.25,
        low: 0,
        shake: 0,
        turn: 0,
        jump: 0,
        hasGreen: false,
        animTime: 0,
      };
      this.turnPulse = 0;
      this.anim = null;
      this.artDemo = null;
    },
  };

  $game.LION.reset();

  $game.TROUPE = [];

  for (let i = 0; i < 10; i++)
    $game.TROUPE.push({ i, side: i < 5 ? -1 : 1, j: i % 5, x: 0, y: 0, wait: 0 });
}
