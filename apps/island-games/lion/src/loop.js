/** 逐帧更新调度。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.frame = function frame(ts) {
    const dt = Math.min(0.05, (ts - $game.lastTs) / 1000);
    $game.lastTs = ts;
    $game.G.rt += dt;
    $game.fpsAcc += dt;
    $game.fpsN++;
    if ($game.fpsAcc >= 0.5) {
      $game.G.fps = $game.fpsN / $game.fpsAcc;
      $game.fpsAcc = 0;
      $game.fpsN = 0;
    }
    if ($game.G.rt - $game.ifpsT >= 1) {
      $game.CAM.ifps = $game.CAM.infer / ($game.G.rt - $game.ifpsT);
      $game.CAM.infer = 0;
      $game.ifpsT = $game.G.rt;
    }
    try {
      $game.updateAudioEnergy();
      $game.G.shake = Math.max(0, $game.G.shake - dt * 18);
      $game.G.flash = Math.max(0, $game.G.flash - dt * 2.8);
      $game.G.blur = Math.max(0, $game.G.blur - dt * 0.45);
      if ($game.CAM.ready && $game.G.inputMode === 'REAL_CAMERA') $game.processCamera();
      $game.drawPosePreview();
      $game.updateSim(dt);
      $game.checkTracking();
      if ($game.AC) {
        while ($game.G.hitQ.length && $game.G.hitQ[0].t <= $game.AC.currentTime) {
          const h = $game.G.hitQ.shift();
          if (h.kind === 'drum') $game.G.lastDrumRT = $game.G.rt;
          else if (h.kind === 'cym') {
            $game.G.lastCymRT = $game.G.rt;
            if (
              $game.G.P &&
              $game.G.P.ending &&
              $game.G.P.ending !== 'HIGH' &&
              $game.songT() >= $game.G.P.endStart
            )
              $game.cymbalFlash();
          } else $game.G.lastBeatRT = $game.G.rt;
        }
      }
      const active = !$game.G.paused && !$game.G.lost;
      if (active) {
        if ($game.G.flow === 'TUTORIAL') {
          $game.updateMachines();
          $game.updateTutorial();
        } else if ($game.G.flow === 'PERFORMANCE') {
          $game.updateMachines();
          $game.updatePerf();
        } else if ($game.G.flow === 'CALIB') $game.updateCalib(dt);
      }
      $game.G.cam.x = $game.G.cam.tx = 0;
      $game.G.cam.zoom = $game.G.cam.tzoom = 1;
      if ($game.G.flow === 'PERFORMANCE' && $game.G.P) {
        const P = $game.G.P,
          st = $game.songT(),
          ending = P.ending && st >= P.endStart;
        if (ending && P.ending === 'HIGH' && Math.random() < dt * 25) $game.spawnRibbon();
      }
      if (!$game.G.paused && !$game.G.lost) {
        $game.updateLion(dt);
        $game.updateTroupe(dt);
        $game.updateParticles(dt);
      }
      $game.render();
      $game.updatePrompt();
      $game.updateCueTrack();
      $game.updateTopbar();
      $game.updateDebug();
    } catch (err) {
      console.error(err);
      if (!$game.G.toastOnce.err) {
        $game.G.toastOnce.err = 1;
        $game.toast('运行出错已进入安全状态：' + err.message + '（可点“重新开始”或刷新）', 6000);
      }
    }
    requestAnimationFrame($game.frame);
  };
}

export function initialize() {
  $game.lastTs = performance.now();

  $game.fpsAcc = 0;

  $game.fpsN = 0;

  $game.ifpsT = 0;

  document.body.classList.toggle('debug-mode', $game.G.debug);

  $game.setFlow('ENTRY');

  $game.updatePreviewStatus();

  requestAnimationFrame($game.frame);

  $game.preloadResources();
}
