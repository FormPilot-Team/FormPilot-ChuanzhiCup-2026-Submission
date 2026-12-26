/** 六关菜单与解锁导航。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {}

export function initialize() {
  (() => {
    'use strict';
    const asset = 'assets/level-select/',
      names = ['醒狮初鸣', '踏浪巡滩', '瑞狮游厝', '狮跃云汀', '雄狮破阵', '南狮撼潮'];

    const params = new URLSearchParams(location.search),
      stage = $game.stage || 1,
      key = 'lionDanceUnlockedStage';
    let unlocked = 1;
    try {
      unlocked = Math.max(
        1,
        Math.min(
          6,
          Math.max(Number(localStorage.getItem(key)) || 1, Number(params.get('unlocked')) || 1),
        ),
      );
    } catch {
      unlocked = Math.max(1, Math.min(6, Number(params.get('unlocked')) || 1));
    }
    const persist = () => {
      try {
        localStorage.setItem(key, String(unlocked));
      } catch {}
    };
    persist();
    const style = document.createElement('style');
    style.textContent = `
  body.level-select #topbar{display:none!important}#levelSelect{position:fixed;inset:0;z-index:60;overflow:hidden;background:#101820}
  #levelBoard{position:absolute;left:50%;top:50%;width:2048px;height:1152px;transform-origin:center center;overflow:hidden;isolation:isolate;box-shadow:0 22px 80px #0009}
  #levelBoard>.scene{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;filter:saturate(1.23) brightness(1.09);pointer-events:none}
  .pick-card{position:absolute;z-index:var(--z);left:var(--x);top:var(--y);width:var(--w);height:var(--h);padding:0;border:0;background:transparent;clip-path:polygon(var(--shape));cursor:pointer;transform:translateZ(0) scale(1);transform-origin:center;transition:transform .16s cubic-bezier(.2,.8,.2,1),filter .18s;touch-action:manipulation}
  .pick-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;pointer-events:none;user-select:none;-webkit-user-drag:none}
  .pick-card.locked img{filter:grayscale(1) saturate(.08) brightness(.72) contrast(.92)}
  .pick-card:hover,.pick-card:focus-visible{z-index:40!important;transform:translateZ(0) scale(1.045);filter:drop-shadow(0 12px 12px #2b100b66)}
  .pick-card:focus-visible{outline:5px solid #fff1ba;outline-offset:8px;clip-path:none}
  .pick-card .lock-chip{position:absolute;top:12%;left:50%;width:68px;height:68px;transform:translate(-50%,-50%);display:none;place-items:center;border:3px solid #f3d78c;border-radius:50%;background:radial-gradient(circle at 35% 25%,#53657a,#1b2c3f 72%);box-shadow:0 7px 20px #09121ccc,inset 0 0 0 3px #ffffff20}
  .pick-card.locked .lock-chip{display:grid}.lock-chip svg{width:36px;height:36px;filter:drop-shadow(0 2px 2px #1119)}
  #levelToast{position:absolute;z-index:50;left:50%;top:190px;transform:translateX(-50%);padding:12px 24px;border:1px solid #f2d891;border-radius:999px;background:#281a15eb;color:#fff2cb;font:700 22px/1.2 'Microsoft YaHei',sans-serif;box-shadow:0 8px 25px #0008;opacity:0;pointer-events:none;transition:opacity .2s}#levelToast.show{opacity:1}
  #levelBack{position:absolute;z-index:45;left:50px;top:55px;width:190px;height:80px;padding:0;border:0;border-radius:30px;background:transparent;opacity:0;cursor:pointer}
  #resultNav{margin-top:12px;display:flex;justify-content:center;gap:10px;flex-wrap:wrap}#resultNav button{padding:10px 18px;border:1px solid #f0d590;border-radius:999px;background:linear-gradient(180deg,#d85832,#8e261d);color:#fff5d8;font-weight:700}#resultNav button.secondary{background:linear-gradient(180deg,#526374,#273747)}
  `;
    document.head.append(style);
    const geo = [
      [97, 627, 390, 460, 11, '38% 0,96% 0,68% 100%,0 100%'],
      [407, 538, 370, 474, 12, '35% 0,97% 0,69% 99%,0 100%'],
      [720, 448, 380, 478, 13, '40% 0,95% 0,68% 100%,0 100%'],
      [1008, 355, 380, 480, 14, '37% 0,96% 0,65% 100%,0 100%'],
      [1312, 269, 363, 488, 15, '44% 0,96% 0,69% 100%,0 100%'],
      [1599, 186, 374, 522, 16, '41% 0,95% 0,63% 100%,0 100%'],
    ];
    function fit() {
      const b = document.getElementById('levelBoard');
      if (b) {
        const s = Math.min(innerWidth / 2048, innerHeight / 1152);
        b.style.transform = `translate(-50%,-50%) scale(${s})`;
      }
    }
    function route(i) {
      const q = new URLSearchParams({
        stage: String(i),
        quickstart: '1',
        unlocked: String(unlocked),
        low: $game.G.lowImpact ? '1' : '0',
        cam: $game.G.wantCam ? '1' : '0',
      });
      if ($game.G.debug) q.set('debug', '1');
      location.href = 'index.html?' + q;
    }
    const lock =
      '<svg viewBox="0 0 48 48" fill="none"><path d="M14 21v-6a10 10 0 0 1 20 0v6" stroke="#f6e7bd" stroke-width="4" stroke-linecap="round"/><rect x="9" y="20" width="30" height="23" rx="5" fill="#e4bd65" stroke="#fff1c8" stroke-width="2"/><circle cx="24" cy="30" r="3" fill="#70401e"/><path d="M24 32v5" stroke="#70401e" stroke-width="2.5" stroke-linecap="round"/></svg>';
    let toastTimer;
    function toast(msg) {
      const t = document.querySelector('#levelToast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
    }
    function renderSelect() {
      document.body.classList.add('level-select');
      document.getElementById('screen').innerHTML = '';
      document.getElementById('screen').style.pointerEvents = 'none';
      const wrap = document.createElement('section');
      wrap.id = 'levelSelect';
      wrap.innerHTML = `<main id="levelBoard"><img class="scene" src="${asset}background.webp" alt=""><button id="levelBack" aria-label="返回入口"></button><div id="levelToast"></div></main>`;
      document.body.append(wrap);
      const b = wrap.querySelector('#levelBoard');
      geo.forEach((g, i) => {
        const e = document.createElement('button'),
          locked = i + 1 > unlocked;
        e.type = 'button';
        e.className = 'pick-card' + (locked ? ' locked' : '');
        e.setAttribute(
          'aria-label',
          `第${i + 1}关 ${names[i]}${locked ? '，已锁定' : '，开始游玩'}`,
        );
        e.style.cssText = `--x:${g[0]}px;--y:${g[1]}px;--w:${g[2]}px;--h:${g[3]}px;--z:${g[4]};--shape:${g[5]}`;
        e.innerHTML = `<img src="${asset}card-${i + 1}.webp" alt=""><span class="lock-chip">${lock}</span>`;
        e.onclick = () => {
          if (locked) {
            toast('完成前一关并达到 C 级或以上即可解锁');
            return;
          }
          if (i + 1 === stage) $game.setFlow('INTRO');
          else route(i + 1);
        };
        b.append(e);
      });
      wrap.querySelector('#levelBack').onclick = () => {
        document.body.classList.remove('level-select');
        wrap.remove();
        $game.setFlow('ENTRY');
      };
      fit();
    }
    const oldRender = $game.renderScreen;
    $game.renderScreen = function () {
      document.body.classList.remove('level-select');
      document.getElementById('levelSelect')?.remove();
      if ($game.G.flow === 'LEVEL_SELECT') {
        renderSelect();
        return;
      }
      oldRender();
      if ($game.G.flow === 'RESULT') resultButtons();
    };
    function resultButtons() {
      const P = $game.G.P;
      if (!P) return;
      const eligible = ['S', 'A', 'B', 'C'].includes(P.grade);
      if (eligible && stage < 6 && unlocked < stage + 1) {
        unlocked = stage + 1;
        persist();
      }
      const c = document.querySelector('#screen .card .center');
      if (!c) return;
      document.getElementById('resultNav')?.remove();
      const nav = document.createElement('div');
      nav.id = 'resultNav';
      if (eligible && stage < 6) {
        const n = document.createElement('button');
        n.textContent = `下一关 · ${names[stage]}`;
        n.onclick = () => route(stage + 1);
        nav.append(n);
      }
      const back = document.createElement('button');
      back.className = 'secondary';
      back.textContent = '返回关卡选择';
      back.onclick = () => $game.setFlow('LEVEL_SELECT');
      nav.append(back);
      c.append(nav);
      const replay = document.getElementById('btnReplay');
      if (replay)
        replay.onclick = () => {
          $game.hideOverlay();
          $game.G.paused = false;
          $game.G.lost = false;
          $game.resumeAudio();
          $game.startPerformance();
        };
      const entry = document.getElementById('btnEntry');
      if (entry) entry.onclick = () => $game.setFlow('LEVEL_SELECT');
    }
    addEventListener('resize', fit, { passive: true });
    const startBase = $game.startFromEntry;
    $game.startFromEntry = function () {
      if (startBase() !== false) $game.setFlow('LEVEL_SELECT');
    };
    document.getElementById('btnStart').onclick = $game.startFromEntry;
    if (params.has('low')) $game.G.lowImpact = params.get('low') === '1';
    if (params.has('cam')) $game.G.wantCam = params.get('cam') === '1';
    if (params.get('quickstart') === '1') {
      document.body.classList.remove('opening');
      const o = document.getElementById('opening');
      if (o) {
        o.hidden = true;
        o.dataset.state = 'bypassed-for-level-navigation';
      }
      if ($game.G.wantCam && $game.CAM.status !== 'ready' && $game.CAM.status !== 'loading')
        $game.initCamera();
      $game.setFlow('INTRO');
    } else if (params.get('levelSelect') === '1') {
      document.body.classList.remove('opening');
      const o = document.getElementById('opening');
      if (o) {
        o.hidden = true;
        o.dataset.state = 'bypassed-to-level-selection';
      }
      $game.setFlow('LEVEL_SELECT');
    } else if (stage > 1) $game.setFlow('LEVEL_SELECT');
  })();
}
