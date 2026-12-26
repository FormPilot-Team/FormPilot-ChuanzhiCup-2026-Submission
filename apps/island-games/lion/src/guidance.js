/** 动作预告轨、帮助与重新校准。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.beatsUntil = function beatsUntil(from, to) {
    if (to <= from) return 0;
    let beats = 0;
    for (let t = from; t < to;) {
      const end = Math.min(t + 0.1, to);
      beats += (end - t) / $game.beatIntervalAt((t + end) / 2);
      t = end;
    }
    return beats;
  };

  $game.cueArt = function cueArt(ev) {
    const pose =
      { squat: 'crouch', rise: 'idle', raise: 'rise', release: 'idle' }[ev.type] ||
      (ev.dir === 'R' ? 'right' : 'left');
    return 'assets/lion-pose-' + pose + '.webp';
  };

  $game.updateCueTrack = function updateCueTrack() {
    const root = $game.$('cueTrack');
    root.hidden = $game.G.flow !== 'PERFORMANCE' || !$game.G.P;
    if (root.hidden) return;
    const st = $game.songT(),
      candidates = $game
        .activeEvents()
        .filter(
          (ev) => !ev.done && ev.t + $game.evPost(ev) >= st && $game.beatsUntil(st, ev.t) <= 4,
        )
        .sort((a, b) => a.t - b.t)
        .slice(0, 4);
    const signature = candidates.map((e) => e.id).join(',');
    if (root.dataset.signature !== signature) {
      root.dataset.signature = signature;
      root.innerHTML =
        '<div class="cue-heading">接下来 · 提前看动作</div><div class="cue-items">' +
        candidates
          .map((ev) => {
            const choice = ev.type.startsWith('fork'),
              decoy = ev.type === 'decoy';
            const image = choice
              ? '<img src="assets/lion-pose-left.webp" alt="左挥"><img src="assets/lion-pose-right.webp" alt="右挥">'
              : `<img src="${$game.cueArt(ev)}" alt="${ev.label}">`;
            return `<article class="cue-card${decoy ? ' avoid' : ''}" data-event="${ev.id}"><div class="cue-art">${image}${decoy ? '<b class="cue-cross">×</b>' : ''}</div><strong>${choice ? '左右任选' : ev.label}</strong><span class="cue-count"></span></article>`;
          })
          .join('') +
        '</div>';
    }
    for (const ev of candidates) {
      const card = root.querySelector(`[data-event="${ev.id}"]`),
        beats = $game.beatsUntil(st, ev.t),
        active = st >= ev.t - $game.evPre(ev);
      card.classList.toggle('now', active);
      card.classList.toggle('two-beats', beats <= 2);
      card.querySelector('.cue-count').textContent = active
        ? ev.type === 'decoy'
          ? '不要做此动作'
          : '跟上鼓点'
        : beats.toFixed(1) + ' 拍后';
    }
  };

  $game.showHelp = function showHelp() {
    if ($game.G.lost || $game.G.paused) return;
    const inRun = $game.G.flow === 'PERFORMANCE' || $game.G.flow === 'TUTORIAL';
    if (inRun) {
      $game.G.paused = true;
      $game.simClear();
      if ($game.AC) $game.AC.suspend();
      $game.BGM.pause();
    }
    $game.showOverlay(
      '<h2>跟着青狮穿阵</h2><p>看上方动作图，跟鼓点伏身、左右挥臂、上举，最后听锣释放。岔路左右挥臂任选；带红叉的动作不要做。</p><p>键盘：S 按住再松开 · A 左挥 · D 右挥 · W 上举 · 空格释放。P / Esc 暂停，K 切换键盘。</p><p>摄像头：以自己的左右为准。小窗仅在本机处理，站稳后再做动作。低冲击模式无需跳跃；不适时停止。</p><button id="helpClose">' +
        (inRun ? '继续游戏' : '知道了') +
        '</button>',
    );
    $game.$('helpClose').onclick = () => {
      $game.hideOverlay();
      if (inRun) {
        $game.G.paused = false;
        $game.resumeAudio();
        if ($game.G.P) $game.G.P.graceUntil = $game.songT() + 0.6;
      }
    };
  };

  $game.requestRecalibration = function requestRecalibration() {
    if ($game.G.lost || $game.G.paused) return;
    const inRun = $game.G.flow === 'PERFORMANCE' || $game.G.flow === 'TUTORIAL';
    if (inRun) {
      $game.G.paused = true;
      $game.simClear();
      if ($game.AC) $game.AC.suspend();
      $game.BGM.pause();
    }
    $game.showOverlay(
      '<h2>重新校准</h2><p>将结束当前表演，重新采集自然站姿并进行教学。请确认有足够的活动空间。</p><button id="recalibrateGo">重新校准并重开</button> <button class="ghost" id="recalibrateCancel">返回</button>',
    );
    $game.$('recalibrateCancel').onclick = () => {
      $game.hideOverlay();
      if (inRun) {
        $game.G.paused = false;
        $game.resumeAudio();
      }
    };
    $game.$('recalibrateGo').onclick = () => {
      $game.G.paused = false;
      $game.G.lost = false;
      $game.stopScheduler();
      $game.G.P = null;
      $game.G.teachRec = null;
      $game.resetMachines();
      $game.simClear();
      $game.CAM.base = null;
      $game.resumeAudio();
      $game.setFlow('CALIB');
    };
  };
}

export function initialize() {
  $game.$('btnHelp').onclick = $game.showHelp;

  $game.$('btnRecalibrate').onclick = $game.requestRecalibration;

  addEventListener('beforeunload', () => {
    $game.stopCameraStream();
    $game.stopScheduler();
  });

  $game.BGM.addEventListener('error', () =>
    $game.toast('背景音乐未能加载，鼓点和音效仍可使用，请检查 assets/audio', 5000),
  );
}
