/** 场景、角色、地面提示与特效渲染。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.rnd = function rnd() {
    $game.seed = ($game.seed * 16807) % 2147483647;
    return $game.seed / 2147483647;
  };

  $game.drawBackdrop = function drawBackdrop(c) {
    const im = $game.ART.backdrop;
    if (im.complete && im.naturalWidth) {
      const sh = im.naturalHeight,
        sw = Math.min(im.naturalWidth, (sh * $game.VW) / $game.VH),
        sx = (im.naturalWidth - sw) / 2;
      c.drawImage(im, sx, 0, sw, sh, 0, 0, $game.VW, $game.VH);
    } else c.drawImage($game.BG, -100, 0);
  };

  $game.drawDancer = function drawDancer(c, x, y, s, state, t) {
    const im = $game.ART[state] || $game.ART.idle;
    if (!im || !im.complete || !im.naturalWidth) {
      $game.drawFigure(c, x, y, s, {
        sash: '#d8302a',
        weapon: state === 'flag' ? 'flag' : state === 'drum' ? 'drummer' : 'staff',
        flag: '#d8302a',
        up: state === 'celebrate',
      });
      return;
    }
    const h = 102 * s,
      w = (h * im.naturalWidth) / im.naturalHeight;
    c.save();
    c.translate(x + Math.sin(t * 2 + x * 0.01) * 1.5, y);
    c.globalAlpha = 0.92;
    c.drawImage(im, -w / 2, -h, w, h);
    c.restore();
  };

  $game.ell = function ell(c, x, y, rx, ry, rot) {
    c.beginPath();
    c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, Math.PI * 2);
  };

  $game.prerenderBG = function prerenderBG() {
    const c = $game.BG.getContext('2d');
    c.save();
    c.translate(100, 0);
    // 天空（节庆夜）
    let g = c.createLinearGradient(0, 0, 0, 300);
    g.addColorStop(0, '#5fb8ec');
    g.addColorStop(0.55, '#a9dcf5');
    g.addColorStop(0.85, '#fff0cc');
    g.addColorStop(1, '#ffd49a');
    c.fillStyle = g;
    c.fillRect(-100, 0, 1480, 300);
    $game.seed = 11;
    c.fillStyle = 'rgba(255,255,255,0)';
    for (let i = 0; i < 70; i++) {
      c.fillRect(-100 + $game.rnd() * 1480, $game.rnd() * 150, 1.6, 1.6);
    }
    g = c.createRadialGradient(1100, 80, 10, 1100, 80, 110);
    g.addColorStop(0, 'rgba(255,236,160,.75)');
    g.addColorStop(1, 'rgba(255,236,160,0)');
    c.fillStyle = g;
    c.fillRect(960, 0, 280, 200);
    c.fillStyle = '#ffe27a';
    $game.ell(c, 1100, 80, 28, 28);
    c.fill();
    // 海
    g = c.createLinearGradient(0, 240, 0, 310);
    g.addColorStop(0, '#4fc3e0');
    g.addColorStop(1, '#1d88b0');
    c.fillStyle = g;
    c.fillRect(-100, 240, 1480, 80);
    c.strokeStyle = 'rgba(255,220,170,.35)';
    c.lineWidth = 1.5;
    for (let i = 0; i < 40; i++) {
      const x = -100 + $game.rnd() * 1480,
        y = 248 + $game.rnd() * 50;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 10 + $game.rnd() * 20, y);
      c.stroke();
    }
    // 远岛与灯塔
    c.fillStyle = '#7fae7a';
    c.beginPath();
    c.moveTo(-100, 250);
    c.quadraticCurveTo(80, 170, 260, 232);
    c.quadraticCurveTo(330, 215, 420, 250);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(930, 250);
    c.quadraticCurveTo(1120, 160, 1380, 240);
    c.lineTo(1380, 250);
    c.closePath();
    c.fill();
    c.fillStyle = '#f2eee4';
    c.fillRect(1218, 150, 16, 50);
    c.fillStyle = '#c8322a';
    c.fillRect(1218, 162, 16, 8);
    c.fillRect(1218, 182, 16, 8);
    c.fillStyle = '#ffe9a0';
    c.fillRect(1214, 140, 24, 10);
    // 海上帆船
    for (const [bx, by, sc] of [
      [150, 272, 1],
      [460, 262, 0.7],
      [860, 282, 1.1],
      [1240, 268, 0.8],
    ]) {
      c.fillStyle = '#fff8ea';
      c.beginPath();
      c.moveTo(bx - 14 * sc, by);
      c.lineTo(bx + 16 * sc, by);
      c.lineTo(bx + 10 * sc, by + 5 * sc);
      c.lineTo(bx - 10 * sc, by + 5 * sc);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(bx, by);
      c.lineTo(bx, by - 26 * sc);
      c.lineTo(bx + 12 * sc, by - 4 * sc);
      c.closePath();
      c.fill();
      c.fillStyle = '#d8302a';
      c.beginPath();
      c.moveTo(bx, by - 24 * sc);
      c.lineTo(bx + 7 * sc, by - 18 * sc);
      c.lineTo(bx, by - 14 * sc);
      c.closePath();
      c.fill();
    }
    // 海岛小镇石屋
    $game.seed = 3;
    for (let x = -90; x < 1380; x += 88 + $game.rnd() * 20) {
      const w = 66 + $game.rnd() * 24,
        h = 46 + $game.rnd() * 34,
        by = 318 - $game.rnd() * 10;
      c.fillStyle = ['#f3e3c0', '#f7ead0', '#e9d6ae'][Math.floor($game.rnd() * 3)];
      c.fillRect(x, by - h, w, h);
      c.strokeStyle = 'rgba(140,100,60,.35)';
      c.lineWidth = 1;
      for (let yy = by - h + 8; yy < by; yy += 9) {
        c.beginPath();
        c.moveTo(x, yy);
        c.lineTo(x + w, yy);
        c.stroke();
      }
      c.fillStyle = $game.rnd() > 0.5 ? '#c4553a' : '#2f8fb8';
      c.beginPath();
      c.moveTo(x - 6, by - h);
      c.lineTo(x + w / 2, by - h - 22 - $game.rnd() * 8);
      c.lineTo(x + w + 6, by - h);
      c.closePath();
      c.fill();
      c.fillStyle = '#ffd27a';
      c.fillRect(x + w * 0.2, by - h * 0.6, 9, 11);
      if (w > 78) c.fillRect(x + w * 0.65, by - h * 0.6, 9, 11);
    }
    // 闽南节庆层：红砖墙 + 出砖入石 + 白石基座
    const wall = (x0, x1) => {
      const top = 262,
        bot = 345;
      c.fillStyle = '#a83a28';
      c.fillRect(x0, top, x1 - x0, bot - top);
      for (let y = top; y < bot - 14; y += 9) {
        const off = ((y - top) / 9) % 2 ? 12 : 0;
        for (let x = x0 - off; x < x1; x += 24) {
          c.fillStyle = ['#b8432f', '#c24e36', '#a53a27', '#b04030'][Math.floor($game.rnd() * 4)];
          c.fillRect(Math.max(x0, x) + 1, y + 1, Math.min(22, x1 - Math.max(x0, x) - 1), 7);
        }
      }
      for (let k = 0; k < (x1 - x0) / 26; k++) {
        // 出砖入石：石块与凸出的砖块交错
        const x = x0 + $game.rnd() * (x1 - x0 - 40),
          y = top + 10 + $game.rnd() * 45,
          w = 18 + $game.rnd() * 26,
          h = 10 + $game.rnd() * 14;
        c.fillStyle = ['#cfc7b8', '#bdb5a6', '#d9d2c4'][Math.floor($game.rnd() * 3)];
        c.fillRect(x, y, w, h);
        c.strokeStyle = 'rgba(80,60,50,.5)';
        c.strokeRect(x, y, w, h);
      }
      c.fillStyle = '#e6e0d3';
      c.fillRect(x0, bot - 14, x1 - x0, 14);
      c.fillStyle = '#c9c2b2';
      for (let x = x0; x < x1; x += 40) c.fillRect(x, bot - 14, 1.5, 14);
      c.fillStyle = '#5a2a22';
      c.fillRect(x0 - 4, top - 8, x1 - x0 + 8, 9);
    };
    wall(-100, 500);
    wall(780, 1380);
    // 牌楼 + 燕尾脊
    c.fillStyle = '#e8e2d5';
    c.fillRect(548, 200, 30, 145);
    c.fillRect(702, 200, 30, 145);
    c.fillStyle = '#b8432f';
    c.fillRect(540, 186, 200, 30);
    c.fillStyle = '#9c2a1e';
    c.fillRect(592, 216, 96, 32);
    c.strokeStyle = '#f2c230';
    c.lineWidth = 2;
    c.strokeRect(594, 218, 92, 28);
    c.fillStyle = '#f2c230';
    c.font = 'bold 20px "Microsoft YaHei",sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('狮 阵', 640, 233);
    c.fillStyle = '#4a2620';
    c.beginPath();
    c.moveTo(510, 190);
    c.lineTo(770, 190);
    c.lineTo(748, 166);
    c.lineTo(532, 166);
    c.closePath();
    c.fill();
    c.strokeStyle = '#2e1612';
    c.lineWidth = 1.2;
    for (let x = 536; x < 746; x += 8) {
      c.beginPath();
      c.moveTo(x, 168);
      c.lineTo(x - (x - 640) * 0.08, 189);
      c.stroke();
    }
    c.strokeStyle = '#5a2a22';
    c.lineWidth = 6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(540, 166);
    c.quadraticCurveTo(640, 172, 740, 166);
    c.stroke();
    for (const sd of [-1, 1]) {
      // 燕尾：屋脊两端高翘并分叉
      const ex = 640 + sd * 100;
      c.beginPath();
      c.moveTo(ex, 166);
      c.quadraticCurveTo(ex + sd * 22, 164, ex + sd * 36, 138);
      c.stroke();
      c.beginPath();
      c.moveTo(ex + sd * 8, 165);
      c.quadraticCurveTo(ex + sd * 30, 160, ex + sd * 44, 146);
      c.stroke();
    }
    c.lineCap = 'butt';
    // 广场地面
    g = c.createLinearGradient(0, 345, 0, 720);
    g.addColorStop(0, '#f0d59a');
    g.addColorStop(1, '#c9a06a');
    c.fillStyle = g;
    c.fillRect(-100, 345, 1480, 375);
    c.strokeStyle = 'rgba(30,25,20,.35)';
    c.lineWidth = 1.2;
    for (let k = -14; k <= 14; k++) {
      c.beginPath();
      c.moveTo(640 + k * 20, 345);
      c.lineTo(640 + k * 120, 720);
      c.stroke();
    }
    c.fillStyle = 'rgba(150,30,25,.55)';
    c.beginPath();
    c.moveTo(610, 345);
    c.lineTo(670, 345);
    c.lineTo(790, 720);
    c.lineTo(490, 720);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(242,194,48,.6)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(610, 345);
    c.lineTo(490, 720);
    c.moveTo(670, 345);
    c.lineTo(790, 720);
    c.stroke();
    c.restore();
  };

  $game.lanternColor = function lanternColor(i) {
    const P = $game.G.P;
    if (P && P.ending === 'HIGH' && $game.songT() >= P.endStart) return $game.LCOL.gold;
    if (P && P.route === 'L') return $game.LCOL.red;
    if (P && P.route === 'R') return $game.LCOL.blue;
    return i % 2 ? $game.LCOL.gold : $game.LCOL.red;
  };

  $game.drawLantern = function drawLantern(c, x, y, r, col, t, ph) {
    c.save();
    c.translate(x, y);
    c.rotate(Math.sin(t * 1.6 + ph) * 0.08);
    const g = c.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 2.3);
    g.addColorStop(0, col.glow);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(-r * 2.3, -r * 2.3, r * 4.6, r * 4.6);
    c.fillStyle = col.body;
    $game.ell(c, 0, 0, r, r * 0.85);
    c.fill();
    c.strokeStyle = col.rib;
    c.lineWidth = 1;
    $game.ell(c, 0, 0, r * 0.72, r * 0.85);
    c.stroke();
    for (const dx of [-0.42, 0, 0.42]) {
      c.beginPath();
      c.moveTo(dx * r, -r * 0.72);
      c.quadraticCurveTo(dx * r * 0.8, 0, dx * r, r * 0.72);
      c.stroke();
    }
    c.fillStyle = '#f2c230';
    c.fillRect(-r * 0.48, -r * 0.98, r * 0.96, r * 0.2);
    c.fillRect(-r * 0.48, r * 0.78, r * 0.96, r * 0.2);
    c.fillStyle = '#ffe6a1';
    $game.ell(c, 0, -r * 0.88, r * 0.16, r * 0.11);
    c.fill();
    c.strokeStyle = '#e8b020';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, r * 0.98);
    c.lineTo(0, r * 1.42);
    c.stroke();
    c.fillStyle = col.body;
    c.beginPath();
    c.moveTo(-r * 0.12, r * 1.4);
    c.lineTo(r * 0.12, r * 1.4);
    c.lineTo(0, r * 1.82);
    c.closePath();
    c.fill();
    c.restore();
  };

  $game.drawLanterns = function drawLanterns(c, t) {
    c.strokeStyle = 'rgba(40,20,10,.8)';
    c.lineWidth = 1.5;
    const strings = [
      [640, 186, -100, 150],
      [640, 186, 1380, 150],
      [-100, 300, 500, 262],
      [780, 262, 1380, 300],
    ];
    let idx = 0;
    strings.forEach(([x0, y0, x1, y1], si) => {
      c.beginPath();
      c.moveTo(x0, y0);
      c.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + 40, x1, y1);
      c.stroke();
      const n = si < 2 ? 7 : 5;
      for (let k = 1; k <= n; k++) {
        const u = k / (n + 1),
          x = (1 - u) * (1 - u) * x0 + (2 * u * (1 - u) * (x0 + x1)) / 2 + u * u * x1,
          y = (1 - u) * (1 - u) * y0 + 2 * u * (1 - u) * (Math.max(y0, y1) + 40) + u * u * y1;
        $game.drawLantern(
          c,
          x,
          y + 16,
          si < 2 ? 12 : 10,
          $game.lanternColor(idx++),
          t,
          k * 0.7 + si,
        );
      }
    });
    $game.drawLantern(c, 563, 222, 15, $game.lanternColor(1), t, 0);
    $game.drawLantern(c, 717, 222, 15, $game.lanternColor(2), t, 1);
  };

  $game.drawFloorLines = function drawFloorLines(c) {
    const P = $game.G.P,
      st = P ? $game.songT() : 0;
    const road =
      P && P.ending === 'HIGH' && st >= P.endStart
        ? 'rgba(255,220,120,.30)'
        : P && P.route === 'L'
          ? 'rgba(235,75,54,.25)'
          : P && P.route === 'R'
            ? 'rgba(76,145,255,.25)'
            : 'rgba(30,25,20,.3)';
    c.strokeStyle = road;
    c.lineWidth = 1.2;
    for (let k = 0; k < 14; k++) {
      const u = (k + $game.G.floorOff) / 14,
        y = 345 + 375 * u * u;
      c.beginPath();
      c.moveTo(-100, y);
      c.lineTo(1380, y);
      c.stroke();
    }
    // 透视石板横缝与边缘铜钉，让队伍脚下的广场有清晰尺度。
    c.strokeStyle = 'rgba(238,222,190,.16)';
    c.lineWidth = 1;
    for (let k = 1; k <= 12; k++) {
      const u = (k + $game.G.floorOff) / 13,
        y = 345 + 375 * u * u;
      c.beginPath();
      c.moveTo(-100, y);
      c.lineTo(1380, y);
      c.stroke();
    }
    c.fillStyle = 'rgba(255,220,150,.22)';
    for (const edge of [610, 670])
      for (let k = 1; k <= 8; k++) {
        const u = (k + $game.G.floorOff) / 9,
          y = 345 + 375 * u * u,
          x = 640 + (edge - 640) * (1 - u) + (edge - 640) * 2 * u;
        $game.ell(c, x, y, 2 + u * 2, 1 + u * 1.2);
        c.fill();
      }
  };

  $game.drawFestivalAir = function drawFestivalAir(c, t, st) {
    const playing = $game.G.flow === 'PERFORMANCE' && $game.G.P,
      progress = playing ? $game.clamp(st / $game.SONG_LEN, 0, 1) : 0;
    const P = $game.G.P,
      hue =
        P && P.ending === 'HIGH' && st >= P.endStart
          ? '255,207,95'
          : P && P.route === 'R'
            ? '94,157,255'
            : '255,126,75';
    const pulse = playing ? Math.max(0, 1 - ($game.G.rt - $game.G.lastBeatRT) / 0.34) : 0;
    c.save();
    c.globalCompositeOperation = 'screen';
    const light = c.createRadialGradient(640, 294, 20, 640, 330, 520);
    light.addColorStop(0, `rgba(${hue},${0.035 + progress * 0.055 + pulse * 0.045})`);
    light.addColorStop(1, 'rgba(255,150,90,0)');
    c.fillStyle = light;
    c.fillRect(80, 100, 1120, 560);
    // 灯火映出的细尘随节奏上浮；位置由时间确定，暂停时场景时钟冻结。
    for (let i = 0; i < 28; i++) {
      const phase = (t * (0.11 + progress * 0.16) + i * 0.137) % 1,
        x = 170 + ((i * 173) % 940) + Math.sin(t * 0.7 + i * 2.1) * 10;
      const y = 575 - phase * 420,
        a = (0.08 + progress * 0.14) * (0.5 + 0.5 * Math.sin(t * (2 + progress * 4) + i));
      c.fillStyle = `rgba(255,225,165,${a})`;
      $game.ell(c, x, y, 1.1 + progress * 0.7, 1.1 + progress * 0.7);
      c.fill();
    }
    c.restore();
  };

  $game.drawFigure = function drawFigure(c, x, y, s, o) {
    // 武师 / 鼓师 / 钹手
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.fillStyle = 'rgba(0,0,0,.3)';
    $game.ell(c, 0, 2, 18, 5);
    c.fill();
    c.strokeStyle = '#1b1b22';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-5, -40);
    c.lineTo(-9, -2);
    c.moveTo(5, -40);
    c.lineTo(9, -2);
    c.stroke();
    c.fillStyle = '#f4f1ea';
    c.beginPath();
    c.moveTo(-13, -78);
    c.lineTo(13, -78);
    c.lineTo(10, -40);
    c.lineTo(-10, -40);
    c.closePath();
    c.fill();
    c.fillStyle = o.sash;
    c.fillRect(-11, -46, 22, 6);
    c.fillStyle = '#e9b98f';
    $game.ell(c, 0, -88, 9, 9.5);
    c.fill();
    c.fillStyle = '#1b1b22';
    $game.ell(c, 0, -94, 8, 4);
    c.fill();
    $game.ell(c, 0, -99, 3.5, 3.5);
    c.fill();
    c.strokeStyle = '#f4f1ea';
    c.lineWidth = 5;
    if (o.weapon === 'drummer') {
      const a = o.hit ? -0.2 : -1.1;
      c.beginPath();
      c.moveTo(-10, -74);
      c.lineTo(-18, -60);
      c.moveTo(10, -74);
      c.lineTo(18, -60);
      c.stroke();
      c.strokeStyle = '#8a5a2b';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(18, -60);
      c.lineTo(18 + Math.cos(a) * 26, -60 + Math.sin(a) * 26);
      c.moveTo(-18, -60);
      c.lineTo(-18 - Math.cos(a) * 26, -60 + Math.sin(a) * 26);
      c.stroke();
    } else if (o.weapon === 'cymbal') {
      const sp = o.hit ? 6 : 20;
      c.beginPath();
      c.moveTo(-10, -74);
      c.lineTo(-sp, -62);
      c.moveTo(10, -74);
      c.lineTo(sp, -62);
      c.stroke();
      c.fillStyle = '#e0b840';
      $game.ell(c, -sp - 2, -62, 4, 13);
      c.fill();
      $game.ell(c, sp + 2, -62, 4, 13);
      c.fill();
      if (o.hit) {
        c.strokeStyle = 'rgba(255,90,60,.7)';
        c.lineWidth = 2;
        $game.ell(c, 0, -62, 26, 22);
        c.stroke();
      }
    } else if (o.up) {
      // 举械合围
      c.beginPath();
      c.moveTo(-10, -74);
      c.lineTo(-14, -104);
      c.moveTo(10, -74);
      c.lineTo(14, -104);
      c.stroke();
      c.strokeStyle = '#8a5a2b';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(-34, -106);
      c.lineTo(34, -102);
      c.stroke();
      if (o.weapon === 'flag') {
        c.fillStyle = o.flag;
        c.beginPath();
        c.moveTo(34, -102);
        c.lineTo(34, -130);
        c.lineTo(58, -116);
        c.closePath();
        c.fill();
      }
    } else {
      c.beginPath();
      c.moveTo(-10, -74);
      c.lineTo(-16, -50);
      c.moveTo(10, -74);
      c.lineTo(18, -60);
      c.stroke();
      c.strokeStyle = '#8a5a2b';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(20, -130);
      c.lineTo(20, -2);
      c.stroke();
      if (o.weapon === 'flag') {
        c.fillStyle = o.flag;
        c.beginPath();
        c.moveTo(20, -130);
        c.lineTo(52, -118);
        c.lineTo(20, -104);
        c.closePath();
        c.fill();
        c.strokeStyle = 'rgba(255,230,150,.8)';
        c.lineWidth = 1.5;
        c.stroke();
      } else {
        c.fillStyle = '#d8d8d8';
        c.beginPath();
        c.moveTo(20, -130);
        c.lineTo(24, -142);
        c.lineTo(16, -142);
        c.closePath();
        c.fill();
      }
    }
    c.restore();
  };

  $game.drawDrumStage = function drawDrumStage(c, t) {
    const ch = $game.G.rt - $game.G.lastCymRT < 0.12;
    // 鼓手使用用户提供的透明素材，站在背景鼓后方，只露出头、手臂和鼓槌。
    const drumArt = $game.ART.drumBehind;
    if (drumArt?.complete && drumArt.naturalWidth) {
      // Preserve the scale of the full source character; the upper-body crop stays
      // proportional to the troupe while the background drum hides the omitted lower body.
      const sourceScale = 94 / 1536,
        drumHeight = drumArt.naturalHeight * sourceScale,
        drumWidth = drumArt.naturalWidth * sourceScale;
      c.save();
      c.shadowColor = 'rgba(55, 32, 20, .58)';
      c.shadowBlur = 2;
      c.shadowOffsetY = 1;
      c.drawImage(drumArt, 300 - drumWidth / 2, 365 - drumHeight, drumWidth, drumHeight);
      c.restore();
    } else {
      $game.drawDancer(c, 300, 365, 0.92, 'drum', t);
    }
    const backdrop = $game.ART.backdrop;
    if (backdrop?.complete && backdrop.naturalWidth) {
      const sourceHeight = backdrop.naturalHeight;
      const sourceWidth = Math.min(backdrop.naturalWidth, (sourceHeight * $game.VW) / $game.VH);
      const sourceX = (backdrop.naturalWidth - sourceWidth) / 2;
      const scaleX = $game.VW / sourceWidth;
      const scaleY = $game.VH / sourceHeight;
      const sx = sourceX + 385,
        sy = 585,
        sw = 190,
        sh = 110;
      c.drawImage(
        backdrop,
        sx,
        sy,
        sw,
        sh,
        (sx - sourceX) * scaleX,
        sy * scaleY,
        sw * scaleX,
        sh * scaleY,
      );
    }
    // 钹手与鼓手使用相同尺寸，站在舞台两侧。
    const cymbalArt = ch ? $game.ART.cymbalHit : $game.ART.cymbal;
    if (cymbalArt?.complete && cymbalArt.naturalWidth) {
      c.drawImage(cymbalArt, 1102, 436, 65, 94);
    } else {
      $game.drawDancer(c, 1134, 530, 0.92, 'cymbal', t);
    }
    c.fillStyle = '#ffe9b0';
    c.font = '13px "Microsoft YaHei",sans-serif';
    c.textAlign = 'center';
    c.fillText('钹', 1135, 552);
  };

  $game.drawGreenBundle = function drawGreenBundle(c, x, y, s) {
    // “青”：青菜 + 红封
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.fillStyle = '#3fae3a';
    for (let k = -2; k <= 2; k++) {
      $game.ell(c, k * 7, -8 + Math.abs(k) * 3, 7, 15, k * 0.35);
      c.fill();
    }
    c.fillStyle = '#2a8a2a';
    $game.ell(c, 0, -4, 6, 12);
    c.fill();
    c.fillStyle = '#d8302a';
    c.fillRect(-9, 4, 18, 14);
    c.fillStyle = '#f2c230';
    c.fillRect(-3, 8, 6, 6);
    c.restore();
  };

  $game.drawPoles = function drawPoles(c, t) {
    const P = $game.G.P;
    if (!P) return;
    const st = $game.songT();
    if (st < 58.8) return;
    const sides = P.side ? [P.side] : ['L', 'R'];
    for (const sd of sides) {
      const x = sd === 'L' ? 470 : 810,
        dir = sd === 'L' ? -1 : 1;
      c.strokeStyle = '#a07a3a';
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(x + dir * 70, 430);
      c.lineTo(x + dir * 70, 150);
      c.lineTo(x, 150);
      c.stroke();
      c.strokeStyle = '#6d5428';
      c.lineWidth = 1.5;
      for (let yy = 170; yy < 430; yy += 30) {
        c.beginPath();
        c.moveTo(x + dir * 70 - 3, yy);
        c.lineTo(x + dir * 70 + 3, yy);
        c.stroke();
      }
      const showGreen =
        !$game.LION.L.hasGreen &&
        !(P.ending && st >= P.endStart && P.side === sd && $game.LION.L.hasGreen);
      const gy = P.side === sd ? $game.greenY() : 200;
      c.strokeStyle = '#ddd';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, 150);
      c.lineTo(x, gy - 14);
      c.stroke();
      if (showGreen) $game.drawGreenBundle(c, x, gy, 1.2);
      if (!P.side) {
        const pulse = 0.6 + 0.4 * Math.sin(t * 6);
        c.fillStyle = `rgba(255,230,140,${pulse})`;
        c.font = 'bold 18px "Microsoft YaHei",sans-serif';
        c.textAlign = 'center';
        c.fillText(sd === 'L' ? '← 左台挂青 (A)' : '右台挂青 (D) →', x, 128);
      }
    }
  };

  $game.drawGates = function drawGates(c, t) {
    const P = $game.G.P;
    if (!P) return;
    const st = $game.songT();
    if (st < 31.2 || st > 42) return;
    const chosen = P.route;
    [
      ['L', 400, '#d8302a', '长蛇道 · 窄阵', '← 左挥 A'],
      ['R', 880, '#2f6fd6', '蝶翼道 · 宽阵', '右挥 D →'],
    ].forEach(([d, x, col, nm, kh]) => {
      let a = 1;
      if (chosen)
        a = chosen === d ? Math.max(0, 1 - (st - 36.5) / 5) : Math.max(0, 0.5 - (st - 36) / 1.5);
      if (a <= 0) return;
      c.save();
      c.globalAlpha = a;
      const pulse = chosen ? 0 : Math.sin(t * 6) * 3;
      c.strokeStyle = col;
      c.lineWidth = 8 + pulse;
      c.beginPath();
      c.moveTo(x - 60, 440);
      c.lineTo(x - 60, 370);
      c.quadraticCurveTo(x, 320, x + 60, 370);
      c.lineTo(x + 60, 440);
      c.stroke();
      c.fillStyle = col;
      c.fillRect(x - 70, 360, 140, 10);
      c.fillStyle = '#fff';
      c.font = 'bold 18px "Microsoft YaHei",sans-serif';
      c.textAlign = 'center';
      c.fillText(nm, x, 345);
      if (!chosen) {
        c.fillStyle = '#ffe9a0';
        c.font = 'bold 16px "Microsoft YaHei",sans-serif';
        c.fillText(kh, x, 462);
      }
      c.restore();
    });
  };

  $game.lionFrameKey = function lionFrameKey(L) {
    const live = $game.G.flow === 'TUTORIAL' || $game.G.flow === 'PERFORMANCE';
    const ending =
      $game.G.flow === 'PERFORMANCE' &&
      $game.G.P &&
      $game.G.P.ending &&
      $game.songT() >= $game.G.P.endStart;
    if (live && !ending) {
      // Both keyboard and camera use these same action machines. Do not infer art from easing or turn pulses.
      const active = (m) =>
        m && (m.state === 'CANDIDATE' || m.state === 'CONFIRMED' || m.state === 'HOLDING');
      const frames = {
        RAISE: 'lionRise',
        SQUAT: 'lionCrouch',
        SWING_L: 'lionLeft',
        SWING_R: 'lionRight',
      };
      if (active($game.G.lock) && frames[$game.G.lock.name]) return frames[$game.G.lock.name];
      for (const name of ['RAISE', 'SQUAT', 'SWING_L', 'SWING_R'])
        if (active($game.M[name])) return frames[name];
      if (
        $game.G.flow === 'TUTORIAL' &&
        $game.LION.artDemo &&
        $game.G.rt < $game.LION.artDemo.until
      )
        return $game.LION.artDemo.key;
      return 'lionIdle';
    }
    // Intro and ending choreography have no live player action; keep their existing pose sequence.
    return (
      {
        charge: 'lionRise',
        leap: 'lionRise',
        crouch: 'lionCrouch',
        lowpass: 'lionCrouch',
        breakout: 'lionCrouch',
      }[L.pose] || 'lionIdle'
    );
  };

  $game.drawLion = function drawLion(c, L, t) {
    const turn = $game.clamp(L.turn, -1, 1),
      pose = L.pose || 'idle';
    const crouch = $game.clamp(L.crouch, 0, 1),
      raise = $game.clamp(L.raise, 0, 1),
      low = $game.clamp(L.low, 0, 1),
      depth = $game.persp(L.y) / $game.persp(520);
    const key = $game.lionFrameKey(L);
    const candidate = $game.ART[key],
      im = [candidate, $game.ART.lionIdle, $game.ART.lion].find(
        (img) => img?.complete && img?.naturalWidth,
      );
    if (!im || !im.complete || !im.naturalWidth || !im.naturalHeight) {
      $game.drawLionFallback(c);
      return;
    }
    const ringX = 640,
      ringY = 360,
      maxW = 210,
      maxH = 210;
    const scale = Math.min(maxW / im.naturalWidth, maxH / im.naturalHeight);
    const idleBob =
      crouch < 0.05 && raise < 0.05 && low < 0.05 ? Math.sin((L.animTime ?? t) * 2.2) * 1.0 : 0;
    const poseY = crouch * 6 + low * 4 - raise * 4,
      lean = turn * 0.024 + raise * 0.01 - crouch * 0.006;
    c.save();
    const fade = 1 - $game.clamp(L.jump / 190, 0, 0.72),
      shadowW = 58,
      shadowY = ringY + 103;
    const shadow = c.createRadialGradient(ringX, shadowY, 2, ringX, shadowY, shadowW);
    shadow.addColorStop(0, `rgba(42,35,29,${0.28 * fade})`);
    shadow.addColorStop(0.55, `rgba(61,46,34,${0.14 * fade})`);
    shadow.addColorStop(1, 'rgba(61,46,34,0)');
    c.fillStyle = shadow;
    $game.ell(c, ringX, shadowY, shadowW, 11);
    c.fill();
    c.translate(ringX + turn * 3, ringY + poseY - idleBob - L.jump);
    c.rotate(lean);
    c.scale(scale, scale);
    c.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2, im.naturalWidth, im.naturalHeight);
    c.restore();
  };

  $game.drawRing = function drawRing(c, t) {
    const P = $game.G.P,
      L = $game.LION.L,
      x = 640,
      y = 360;
    if ($game.G.flow !== 'PERFORMANCE' || !P) return;
    const st = $game.songT(),
      pulse = Math.max(1 - ($game.G.rt - $game.G.lastBeatRT) / 0.25, $game.G.beatEnergy * 0.65);
    c.strokeStyle = `rgba(242,194,48,${0.45 + pulse * 0.4})`;
    c.lineWidth = 3 + pulse * 3;
    $game.ell(c, x, y, 142, 142);
    c.stroke();
    const ev = $game.nextPromptEvent(st);
    if (!ev) return;
    const colMap = {
      squat: '#4fe09a',
      rise: '#9fffc8',
      swing: ev.dir === 'L' ? '#ff5a4a' : '#5aa0ff',
      fork1: '#d07aff',
      fork2: '#d07aff',
      raise: '#ffd24a',
      release: '#ffffff',
    };
    const col = colMap[ev.type] || '#fff',
      dt = ev.t - st;
    const inWin = st >= ev.t - $game.evPre(ev) && st <= ev.t + $game.evPost(ev);
    if (inWin) {
      c.fillStyle = 'rgba(255,240,170,.18)';
      $game.ell(c, x, y, 142, 142);
      c.fill();
    }
    const dense = ev.type === 'swing' && ev.t >= 86 && ev.t < 96;
    const cueStart = dense ? 1.45 : 2.4;
    if (dt > 0 && dt < cueStart) {
      // 末段先给出由大到小的节拍圈，临近鼓点才揭示方向。
      const k = 1 + $game.clamp(dt / cueStart, 0, 1) * 1.55;
      c.strokeStyle = col;
      c.lineWidth = dense ? 5 : 4;
      $game.ell(c, x, y, 142 * k, 142 * k);
      c.stroke();
    }
    if (ev.type === 'swing' && (!dense || dt <= 0.55 || inWin)) {
      const sx = ev.dir === 'L' ? x - 166 : x + 166;
      c.fillStyle = col;
      c.beginPath();
      if (ev.dir === 'L') {
        c.moveTo(sx - 20, y);
        c.lineTo(sx + 6, y - 14);
        c.lineTo(sx + 6, y + 14);
      } else {
        c.moveTo(sx + 20, y);
        c.lineTo(sx - 6, y - 14);
        c.lineTo(sx - 6, y + 14);
      }
      c.closePath();
      c.fill();
    }
  };

  $game.spawnRibbon = function spawnRibbon() {
    const cols = ['#f2c230', '#ff5a4a', '#5fd0a8', '#ffffff', '#ff9ad5'];
    $game.G.particles.push({
      x: 200 + Math.random() * 880,
      y: -20 - Math.random() * 200,
      vx: (Math.random() - 0.5) * 40,
      vy: 60 + Math.random() * 80,
      r: Math.random() * 6,
      vr: (Math.random() - 0.5) * 8,
      life: 6,
      col: cols[Math.floor(Math.random() * cols.length)],
      type: 'rib',
    });
  };

  $game.updateParticles = function updateParticles(dt) {
    for (const p of $game.G.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += (p.vr || 0) * dt;
      p.life -= dt;
      if (p.gravity) p.vy += p.gravity * dt;
      if (p.type === 'ring') p.rad += 260 * dt;
    }
    $game.G.particles = $game.G.particles.filter((p) => p.life > 0 && p.y < 760);
  };

  $game.spawnHitBurst = function spawnHitBurst() {
    $game.G.particles.push({
      x: 640,
      y: 420,
      vx: 0,
      vy: 0,
      rad: 18,
      life: 0.62,
      type: 'ring',
      col: '255,220,100',
    });
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2,
        speed = 75 + Math.random() * 145;
      $game.G.particles.push({
        x: 640,
        y: 420,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: 0.55 + Math.random() * 0.25,
        type: 'spark',
        col: i % 3 ? '#fff0aa' : '#56ffd0',
      });
    }
  };

  $game.spawnActionBurst = function spawnActionBurst(count = 8) {
    const L = $game.LION.L,
      colors = ['#ffd45a', '#ff715f', '#58e0c1', '#fff2dc', '#ff9dca'],
      ox = L?.x ?? 640,
      oy = (L?.y ?? 520) - 105;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.28,
        speed = 52 + Math.random() * 62;
      $game.G.particles.push({
        x: ox + (Math.random() - 0.5) * 12,
        y: oy + (Math.random() - 0.5) * 10,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 16,
        gravity: 92,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 8,
        life: 0.42 + Math.random() * 0.2,
        maxLife: 0.62,
        col: colors[i % colors.length],
        type: 'burstRibbon',
      });
    }
  };

  $game.cymbalFlash = function cymbalFlash() {
    // 低姿结尾：红色鼓钹收束
    for (const x of [380, 900])
      $game.G.particles.push({
        x,
        y: 420,
        vx: 0,
        vy: 0,
        rad: 20,
        life: 0.6,
        type: 'ring',
        col: '255,60,40',
      });
  };

  $game.drawParticles = function drawParticles(c) {
    for (const p of $game.G.particles) {
      if (p.type === 'rib') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.r);
        c.fillStyle = p.col;
        c.fillRect(-3, -8, 6, 16);
        c.restore();
      } else if (p.type === 'burstRibbon') {
        c.save();
        c.globalAlpha = Math.min(1, p.life / 0.16, p.life / (p.maxLife || 0.6));
        c.translate(p.x, p.y);
        c.rotate(p.r);
        c.fillStyle = p.col;
        c.fillRect(-1.8, -5, 3.6, 10);
        c.restore();
      } else if (p.type === 'spark') {
        c.save();
        c.globalAlpha = Math.min(1, p.life * 2);
        c.strokeStyle = p.col;
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
        c.stroke();
        c.restore();
      } else if (p.type === 'ring') {
        c.strokeStyle = `rgba(${p.col},${p.life / 0.6})`;
        c.lineWidth = 6;
        $game.ell(c, p.x, p.y, p.rad, p.rad * 0.5);
        c.stroke();
        c.fillStyle = `rgba(${p.col},${p.life / 1.2})`;
        $game.ell(c, p.x, p.y, 24, 8);
        c.fill();
      }
    }
  };

  $game.drawPressureFX = function drawPressureFX(c, st) {
    const d = $game.difficultyAt(Math.max(0, st)),
      p = d.pressure;
    if ($game.G.flow !== 'PERFORMANCE' || !$game.G.P) return;
    if ($game.G.rt < $game.G.errorVisualUntil) return;
    if (p > 0.42) {
      c.fillStyle = `rgba(150,16,20,${(p - 0.42) * 0.16})`;
      c.fillRect(0, 0, $game.VW, $game.VH);
      const count = Math.floor(4 + p * 18);
      c.save();
      c.globalAlpha = 0.1 + p * 0.12;
      c.strokeStyle = '#ff5548';
      c.lineWidth = 2;
      for (let i = 0; i < count; i++) {
        const x = (i * 193 + st * 170 * (i % 2 ? 1 : -1)) % $game.VW,
          y = (i * 97 + st * 90) % $game.VH;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + (i % 2 ? 1 : -1) * 70, y - 25);
        c.stroke();
      }
      c.restore();
    }
    const beat = Math.max(
      0,
      1 - ($game.G.rt - $game.G.lastBeatRT) / Math.max(0.08, $game.beatIntervalAt(st) * 0.9),
    );
    if (beat > 0) {
      c.save();
      c.globalAlpha = 0.12 + beat * 0.16;
      c.strokeStyle = p > 0.7 ? '#ff6b58' : '#ffd77a';
      c.lineWidth = 2 + beat * 4;
      c.strokeRect(
        18 + beat * 10,
        18 + beat * 10,
        $game.VW - 36 - beat * 20,
        $game.VH - 36 - beat * 20,
      );
      c.restore();
    }
  };

  $game.render = function render() {
    const c = $game.ctx,
      t = $game.G.rt;
    $game.cv.style.filter = 'none';
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#0b1020';
    c.fillRect(0, 0, $game.cv.width, $game.cv.height);
    c.setTransform(
      $game.VS * $game.DPR,
      0,
      0,
      $game.VS * $game.DPR,
      $game.VOX * $game.DPR,
      $game.VOY * $game.DPR,
    );
    c.save();
    c.beginPath();
    c.rect(0, 0, $game.VW, $game.VH);
    c.clip();
    c.save();
    // 固定机位：不随路线平移、不推拉缩放，也不叠加随机震屏。
    $game.drawBackdrop(c);
    const P = $game.G.P,
      st = P ? $game.songT() : 0;
    $game.drawFestivalAir(c, t, st);
    if ($game.G.flow !== 'ENTRY') $game.drawDrumStage(c, t);
    $game.drawRing(c, t);
    const sash =
      P && P.ending === 'HIGH' && st >= P.endStart
        ? '#f2c230'
        : P && P.route === 'R'
          ? '#2f6fd6'
          : '#d8302a';
    const up =
      (P &&
        st > 70 &&
        st < 96 &&
        ($game.M.RAISE.state === 'CONFIRMED' || $game.M.RAISE.state === 'HOLDING')) ||
      (P && P.ending === 'HIGH' && st >= P.endStart);
    // Keep the entrance stage clear; the new lion and troupe appear once the show begins.
    if ($game.G.flow !== 'ENTRY') {
      const actors = $game.TROUPE.map((m) => ({
        y: m.y,
        f: () => {
          const marching = P && st > 12 && st < 70 && !$game.G.paused && !$game.G.lost;
          const bob = marching ? Math.abs(Math.sin((st * Math.PI) / $game.BEAT)) * 4 : 0;
          const poseArt = !P
            ? 'idle'
            : st > 96 || (P.ending && st >= P.endStart)
              ? 'celebrate'
              : st >= 70
                ? up
                  ? 'flag'
                  : 'celebrate'
                : m.i % 3 === 0
                  ? 'drum'
                  : P.route === 'R'
                    ? 'flag'
                    : 'idle';
          $game.drawDancer(c, m.x, m.y - bob, $game.persp(m.y) * 0.95, poseArt, t);
        },
      }));
      actors.push({ y: $game.LION.L.y + 1, f: () => $game.drawLion(c, $game.LION.L, t) });
      actors.sort((a, b) => a.y - b.y).forEach((a) => a.f());
    }
    $game.drawParticles(c);
    $game.drawPressureFX(c, st);
    c.restore();
    if ($game.G.flow === 'INTRO' && $game.LION.caption) {
      c.fillStyle = 'rgba(0,0,0,.55)';
      c.fillRect(760, 600, 200, 40);
      c.fillStyle = '#ffd77a';
      c.font = 'bold 22px "Microsoft YaHei",sans-serif';
      c.textAlign = 'center';
      c.fillText('姿态：' + $game.LION.caption, 860, 628);
    }
    if ($game.G.flow === 'CALIB' && $game.G.inputMode === 'REAL_CAMERA') {
      /* 镜像摄像图已移除，仅保留骨架与提示 */
    } else if ($game.G.inputMode === 'REAL_CAMERA' && $game.G.flow === 'PERFORMANCE') {
      /* 镜像摄像图已移除 */
    }
    if ($game.G.lost) {
      c.fillStyle = 'rgba(0,0,0,.25)';
      c.fillRect(0, 0, $game.VW, $game.VH);
    }
    c.restore();
    if ($game.G.flash > 0) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = `rgba(255,245,190,${Math.min(0.34, $game.G.flash * 0.34)})`;
      c.fillRect(0, 0, $game.cv.width, $game.cv.height);
    }
  };
}

export function initialize() {
  $game.seed = 7;

  $game.BG = document.createElement('canvas');

  $game.BG.width = 1480;

  $game.BG.height = 720;

  $game.ART = {};

  for (const [key, file] of Object.entries({
    backdrop: 'background-festival-clean.webp',
    lion: 'player-lion.webp',
    lionIdle: 'lion-pose-idle.webp',
    lionLeft: 'lion-pose-left.webp',
    lionRight: 'lion-pose-right.webp',
    lionRise: 'lion-pose-rise.webp',
    lionCrouch: 'lion-pose-crouch.webp',
    idle: 'dancer-idle.webp',
    flag: 'dancer-flag.webp',
    drum: 'dancer-drum.webp',
    drumBehind: 'dancer-drum-behind.webp',
    drumRest: 'dancer-drum-rest.webp',
    drumHit: 'dancer-drum-hit.webp',
    cymbal: 'dancer-cymbal.webp',
    cymbalHit: 'dancer-cymbal-hit.webp',
    celebrate: 'dancer-celebrate.webp',
  })) {
    $game.ART[key] = new Image();
    $game.ART[key].src =
      'assets/' +
      file +
      (key.startsWith('lion') && key !== 'lion' ? '?v=20261216-five-actions' : '');
  }

  $game.prerenderBG();

  $game.LCOL = {
    red: { body: '#d8302a', rib: '#8c1410', glow: 'rgba(255,90,60,.35)' },
    blue: { body: '#2f6fd6', rib: '#163d80', glow: 'rgba(90,160,255,.38)' },
    gold: { body: '#f2c230', rib: '#a07810', glow: 'rgba(255,215,90,.5)' },
  };
}
