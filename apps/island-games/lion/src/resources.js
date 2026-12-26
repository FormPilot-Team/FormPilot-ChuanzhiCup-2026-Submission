/** 资源就绪检查与备用角色。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.preloadResources = async function preloadResources() {
    if ($game.RESOURCE_LOADING) return;
    $game.RESOURCE_LOADING = true;
    const result = await Promise.all(
      $game.RESOURCE_FILES.map(
        (file) =>
          new Promise((resolve) => {
            const image = new Image();
            let done = false;
            const finish = (ok) => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              resolve(ok ? null : file);
            };
            const timer = setTimeout(() => finish(false), 15000);
            image.onload = () => finish(image.naturalWidth > 0);
            image.onerror = () => finish(false);
            image.src = 'assets/' + file;
          }),
      ),
    );
    $game.ASSET_FAILURES = result.filter(Boolean);
    $game.ASSETS_READY = $game.ASSET_FAILURES.length === 0;
    $game.RESOURCE_LOADING = false;
    if ($game.ASSETS_READY) {
      if ($game.$('resourceRetry')) $game.hideOverlay();
    } else $game.showResourceGate();
  };

  $game.showResourceGate = function showResourceGate() {
    if ($game.RESOURCE_LOADING || !$game.ASSET_FAILURES.length) {
      $game.toast('正在准备青狮和场景图片，请稍候…', 2500);
      return;
    }
    $game.showOverlay(
      '<h2>部分图片未能加载</h2><p>请检查完整文件夹是否已复制。仍可使用备用角色画面体验。</p><ul class="resource-failures">' +
        $game.ASSET_FAILURES.map((f) => '<li>assets/' + f + '</li>').join('') +
        '</ul><button id="resourceRetry">重新加载</button> <button id="resourceContinue" class="ghost">使用备用画面继续</button>',
    );
    $game.$('resourceRetry').onclick = () => {
      $game.hideOverlay();
      for (const im of Object.values($game.ART)) {
        if (!im.naturalWidth) {
          const old = im.src;
          im.src = '';
          im.src = old;
        }
      }
      $game.preloadResources();
    };
    $game.$('resourceContinue').onclick = () => {
      $game.ASSETS_READY = true;
      $game.hideOverlay();
      $game.toast('正在使用备用画面；缺失文件请按提示补齐', 4000);
    };
  };

  $game.drawLionFallback = function drawLionFallback(c) {
    c.save();
    c.translate(640, 360);
    c.fillStyle = '#30856c';
    c.strokeStyle = '#fff0cf';
    c.lineWidth = 5;
    c.beginPath();
    c.ellipse(0, 25, 70, 55, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(0, -25, 58, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    for (const x of [-25, 25]) {
      c.fillStyle = '#fff0cf';
      c.beginPath();
      c.arc(x, -32, 17, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#33251c';
      c.beginPath();
      c.arc(x, -30, 8, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#ffdf99';
    c.font = '15px "Microsoft YaHei",sans-serif';
    c.textAlign = 'center';
    const fallbackLabel =
      $game.RESOURCE_LOADING && !$game.ASSET_FAILURES.length
        ? '正在加载青狮画面…'
        : '备用青狮 · 图片加载失败';
    c.fillText(fallbackLabel, 0, 108);
    c.restore();
  };
}

export function initialize() {
  $game.RESOURCE_FILES = [
    'background-festival-clean.webp',
    'player-lion.webp',
    'lion-pose-idle.webp',
    'lion-pose-left.webp',
    'lion-pose-right.webp',
    'lion-pose-rise.webp',
    'lion-pose-crouch.webp',
    'dancer-idle.webp',
    'dancer-flag.webp',
    'dancer-drum.webp',
    'dancer-drum-rest.webp',
    'dancer-drum-hit.webp',
    'dancer-cymbal.webp',
    'dancer-cymbal-hit.webp',
    'dancer-celebrate.webp',
    ...Array.from({ length: 6 }, (_, i) => `opening/scene-${i + 1}.webp`),
    'level-select/background.webp',
    ...Array.from({ length: 6 }, (_, i) => `level-select/card-${i + 1}.webp`),
  ];

  $game.ASSETS_READY = false;

  $game.ASSET_FAILURES = [];

  $game.RESOURCE_LOADING = false;
}
