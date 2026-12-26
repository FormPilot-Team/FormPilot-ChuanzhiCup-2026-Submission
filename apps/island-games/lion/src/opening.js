/** 六幕开场与无缝音乐。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {}

export function initialize() {
  (() => {
    'use strict';
    const scenes = [
      {
        title: '第一幕｜海岸古山',
        image: 'assets/opening/scene-1.webp',
        lines: ['海风拂过古山，今夜小镇张灯结彩。', '拳藏于巷，阵立于野，武不是争强，是守护。'],
      },
      {
        title: '第二幕｜狮头开眼',
        image: 'assets/opening/scene-2.webp',
        lines: ['青狮开眼，锣鼓渐响。', '狮形是表，拳势是骨，一抬一扑皆是功夫。'],
      },
      {
        title: '第三幕｜列阵演武',
        image: 'assets/opening/scene-3.webp',
        lines: ['旗定方位，鼓掌节奏，拳脚藏在狮舞之间。', '守住节奏，跟随青狮进入阵中。'],
      },
      {
        title: '第四幕｜少年立阵前',
        image: 'assets/opening/scene-4.webp',
        lines: ['从前习武的弟子，入阵练身、练心。', '今日，换你来站在这阵前。'],
      },
      {
        title: '第五幕｜身动狮随（体感）',
        image: 'assets/opening/scene-5.webp',
        lines: ['抬手即是起势，落脚便是扎马。', '你的一动一式，都化作狮阵里的武姿。'],
      },
      {
        title: '第六幕｜入阵',
        image: 'assets/opening/scene-6.webp',
        lines: ['鼓鸣阵开，武风相传。', '入阵吧——'],
        final: true,
      },
    ];
    const root = document.getElementById('opening');
    if (root.hidden) return;
    const $ = (id) => document.getElementById('opening-' + id);
    const layers = [$('scene-a'), $('scene-b')],
      images = [$('art-a'), $('art-b')];
    const lines = [$('line1'), $('line2')],
      hint = $('hint'),
      enter = $('enter');
    const dots = [...$('dots').children];
    let current = -1,
      layer = 1,
      ready = false,
      finished = false,
      timers = [];
    const clearTimers = () => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    const later = (fn, ms) =>
      timers.push(
        setTimeout(() => {
          if (!finished) fn();
        }, ms),
      );
    function showScene(i) {
      clearTimers();
      ready = false;
      current = i;
      const d = scenes[i];
      root.dataset.scene = String(i + 1);
      root.classList.toggle('final', !!d.final);
      lines.forEach((el) => el.classList.remove('show'));
      hint.classList.remove('show');
      enter.classList.remove('show');
      $('title').textContent = d.title;
      lines.forEach((el, n) => (el.textContent = d.lines[n]));
      dots.forEach((el, n) => el.classList.toggle('on', n === i));
      layers[layer].classList.remove('active');
      layer = 1 - layer;
      images[layer].src = d.image;
      void layers[layer].offsetWidth;
      layers[layer].classList.add('active');
      later(() => lines[0].classList.add('show'), 500);
      later(() => lines[1].classList.add('show'), 1450);
      later(() => {
        ready = true;
        if (d.final) enter.classList.add('show');
        else hint.classList.add('show');
      }, 2300);
    }
    function finish(reason) {
      if (finished) return;
      // Never pause, replace, seek, or recreate the background music during this transition.
      $game.startBGM();
      finished = true;
      clearTimers();
      root.dataset.state = reason;
      root.dataset.musicEnd = String($game.BGM.currentTime);
      root.dataset.musicPaused = String($game.BGM.paused);
      root.hidden = true;
      document.body.classList.remove('opening');
      $game.setFlow('ENTRY');
      // Returning to ENTRY clears overlays; re-show any preload failure that
      // occurred while the cinematic was covering the page.
      if ($game.ASSET_FAILURES.length) $game.showResourceGate();
      document.getElementById('btnStart')?.focus({ preventScroll: true });
    }
    function advance() {
      if (ready && !finished) {
        scenes[current].final ? finish('completed') : showScene(current + 1);
      }
    }
    $('skip').addEventListener('click', (e) => {
      e.stopPropagation();
      finish('skipped');
    });
    enter.addEventListener('click', (e) => {
      e.stopPropagation();
      finish('completed');
    });
    root.addEventListener('click', (e) => {
      if (e.target === root) advance();
    });
    root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.code === 'Escape') {
        e.preventDefault();
        finish('skipped');
        return;
      }
      if (e.code === 'Enter' || e.code === 'Space') {
        // Explicitly unlock the same BGM for keyboard activation, too.
        e.preventDefault();
        if (e.repeat) return;
        $game.startBGM();
        advance();
      }
    });
    root.dataset.state = 'playing';
    $game.startBGM(); // Browser autoplay may reject this; the first scene click retries via the existing BGM element.
    showScene(0);
  })();
}
