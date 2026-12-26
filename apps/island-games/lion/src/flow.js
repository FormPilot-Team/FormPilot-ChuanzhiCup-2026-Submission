/** 游戏流程、暂停、恢复与追踪保护。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.setFlow = function setFlow(f) {
    $game.G.flow = f;
    $game.G.paused = false;
    $game.hideOverlay();
    document.body.classList.toggle('menu', f === 'TITLE' || f === 'ENTRY');
    if (f === 'ENTRY') {
      $game.G.lost = false;
      $game.G.lostSim = false;
      $game.simClear();
      $game.resetMachines();
      $game.stopScheduler();
      $game.G.P = null;
      $game.G.cam.tx = 0;
      $game.troupeReset();
      $game.LION.reset();
      $game.G.teachRec = null;
    }
    if (f === 'TITLE') {
      $game.stopScheduler();
      $game.G.P = null;
      $game.LION.reset();
    }
    if (f === 'INTRO') {
      $game.G.introT0 = $game.G.rt;
    }
    if (f === 'CALIB') {
      $game.G.calib = { t: 0, total: 0, stable: 0, samples: [] };
      $game.resetCameraMotion();
    }
    if (f === 'TUTORIAL') {
      $game.initTeach();
    }
    if (f === 'RESULT') {
      $game.G.cam.tx = 0;
      const banner = $game.$('banner');
      banner.classList.remove('show');
      $game.$('bn1').textContent = '';
      $game.$('bn2').textContent = '';
    }
    const inPlay = f === 'TUTORIAL' || f === 'PERFORMANCE';
    $game.$('btnPause').style.display = inPlay ? '' : 'none';
    $game.$('btnRecalibrate').style.display =
      $game.G.wantCam && ['INTRO', 'CALIB', 'TUTORIAL', 'PERFORMANCE'].includes(f) ? '' : 'none';
    $game.$('btnRestart').style.display = f === 'PERFORMANCE' ? '' : 'none';
    $game.$('tbScore').style.display = f === 'PERFORMANCE' ? '' : 'none';
    $game.$('prompt').style.display = 'none';
    $game.$('topbar').style.display = f === 'TITLE' ? 'none' : '';
    $game.renderScreen();
  };

  $game.startPerformance = function startPerformance() {
    if (!$game.ASSETS_READY) {
      $game.showResourceGate();
      return;
    }
    $game.G.paused = false;
    $game.G.lost = false;
    $game.hideOverlay();
    $game.resumeAudio();
    $game.ensureAudio();
    $game.resetMachines();
    $game.simClear();
    $game.resetCameraMotion();
    $game.G.particles = [];
    $game.G.hitQ = [];
    const ao = document.getElementById('optAudioOffset'),
      vo = document.getElementById('optVideoOffset');
    if (ao) $game.G.audioOffset = Number(ao.value || 0) / 1000;
    if (vo) $game.G.videoOffset = Number(vo.value || 0) / 1000;
    $game.G.P = {
      route: null,
      side: null,
      level: 0,
      events: $game.buildEvents(),
      beatmap: $game.generateBeatmap(0, $game.SONG_LEN),
      combo: 0,
      maxCombo: 0,
      points: 0,
      stats: { perfect: 0, good: 0, miss: 0 },
      health: 100,
      fatigue: 0,
      mistakes: 0,
      holdAcc: 0,
      holdRatio: 0,
      releaseDone: false,
      releaseRes: null,
      ending: null,
      endStart: 999,
      endReason: '',
      endFx: false,
      seg: null,
      lastSt: -1.2,
      graceUntil: -1,
      forcedRoute: false,
      forcedSide: false,
      log: [],
      rate: 0,
      score: 0,
      grade: '-',
    };
    $game.G.perfModes = new Set([$game.G.inputMode]);
    $game.G.cueFired = null;
    $game.G.beatmap = $game.G.P.beatmap;
    $game.G.shake = 0;
    $game.G.flash = 0;
    $game.G.blur = 0;
    $game.G.errorVisualUntil = 0;
    $game.G.beatEnergy = 0;
    $game.G.songStart = $game.AC.currentTime + 1.2;
    $game.troupeReset();
    $game.LION.reset();
    $game.G.cam.tx = 0;
    $game.setFlow('PERFORMANCE');
    $game.startScheduler();
    $game.showBanner('鼓声将起', '跟着鼓点表演 · 约 ' + $game.SONG_LEN + ' 秒');
  };

  $game.startFromEntry = function startFromEntry() {
    if (!$game.ASSETS_READY) {
      $game.showResourceGate();
      return false;
    }
    $game.G.lowImpact = $game.$('optLow').checked;
    $game.G.wantCam = document.querySelector('input[name=inm]:checked').value === 'CAM';
    $game.ensureAudio();
    if ($game.G.wantCam) {
      if ($game.CAM.status === 'ready') $game.setInputMode('REAL_CAMERA');
      else $game.initCamera();
    } else $game.switchToKeyboard();
    $game.updateTopbar();
    $game.setFlow('INTRO');
  };

  $game.togglePause = function togglePause() {
    if ($game.G.lost) return;
    if ($game.G.flow !== 'PERFORMANCE' && $game.G.flow !== 'TUTORIAL') return;
    if (!$game.G.paused) {
      $game.G.paused = true;
      $game.simClear();
      if ($game.AC) $game.AC.suspend();
      $game.BGM.pause();
      $game.showOverlay(
        '<h2>已暂停</h2><p>鼓乐与判定时钟已冻结。</p><div class="center" style="margin-top:12px">' +
          '<button id="ovResume">继续 (P)</button> <button class="ghost" id="ovRestart">重新开始</button> <button class="ghost" id="ovEntry">返回入口</button></div>',
      );
      $game.$('ovResume').onclick = $game.togglePause;
      $game.$('ovRestart').onclick = $game.restartRun;
      $game.$('ovEntry').onclick = () => {
        $game.resumeAudio();
        $game.setFlow('ENTRY');
      };
    } else {
      $game.G.paused = false;
      $game.hideOverlay();
      $game.resumeAudio();
      if ($game.G.P) $game.G.P.graceUntil = $game.songT() + 0.6;
    }
  };

  $game.resumeAudio = function resumeAudio() {
    if ($game.AC && $game.AC.state !== 'running') $game.AC.resume();
    if ($game.BGM.paused && !$game.G.paused && !$game.G.lost) $game.BGM.play().catch(() => {});
  };

  $game.restartRun = function restartRun() {
    $game.G.paused = false;
    $game.G.lost = false;
    $game.G.lostSim = false;
    $game.hideOverlay();
    $game.resumeAudio();
    if ($game.G.flow === 'TUTORIAL') $game.setFlow('TUTORIAL');
    else $game.startPerformance();
  };

  $game.enterLost = function enterLost(simulated) {
    if ($game.G.lost || $game.G.paused) return;
    $game.G.lost = true;
    $game.G.lostSim = simulated;
    $game.G.lostSince = $game.G.rt;
    $game.G.okSince = null;
    $game.simClear();
    if ($game.AC) $game.AC.suspend();
    $game.BGM.pause();
    $game.renderLostOverlay();
  };

  $game.renderLostOverlay = function renderLostOverlay() {
    const sim = $game.G.lostSim;
    $game.showOverlay(
      '<h2>' +
        (sim ? '模拟追踪丢失' : '追踪丢失 · 安全暂停') +
        '</h2>' +
        (sim
          ? '<p><span class="tag sim">SIMULATED_INPUT 测试用</span> 这是按 T 触发的模拟事件，不是真实摄像头事件。再按 T 恢复。</p>'
          : '<p>未看清你的身体，已暂停，不会扣分。请回到取景框内，检测稳定 0.6 秒后自动继续。</p>') +
        '<p id="lostTimer" class="note"></p><div class="center" style="margin-top:10px">' +
        (sim ? '<button id="ovRecover">恢复 (T)</button> ' : '') +
        '<button class="ghost" id="ovKb">切换为键盘游玩</button> <button class="ghost" id="ovRestart">重新开始</button> <button class="ghost" id="ovEntry">返回入口</button></div>',
    );
    if ($game.$('ovRecover')) $game.$('ovRecover').onclick = $game.exitLost;
    $game.$('ovKb').onclick = () => {
      $game.switchToKeyboard();
      $game.exitLost();
      $game.toast('已切换为键盘游玩', 4000);
    };
    $game.$('ovRestart').onclick = $game.restartRun;
    $game.$('ovEntry').onclick = () => {
      $game.G.lost = false;
      $game.resumeAudio();
      $game.setFlow('ENTRY');
    };
  };

  $game.exitLost = function exitLost() {
    if (!$game.G.lost) return;
    $game.G.lost = false;
    $game.G.lostSim = false;
    $game.hideOverlay();
    $game.resumeAudio();
    if ($game.G.P) $game.G.P.graceUntil = $game.songT() + 0.6; // 恢复后 600ms 宽限
    if ($game.G.flow === 'TUTORIAL' && $game.G.tut) {
      $game.resetMachines();
      $game.simClear();
      $game.G.tut.doneAt = null;
      $game.G.tut.msg = '追踪已恢复：请重新做本步动作';
    }
  };

  $game.checkTracking = function checkTracking() {
    if (
      $game.G.inputMode !== 'REAL_CAMERA' ||
      !($game.G.flow === 'TUTORIAL' || $game.G.flow === 'PERFORMANCE') ||
      $game.G.paused
    )
      return;
    if (!$game.G.lost) {
      if ($game.CAM.bad >= 8) $game.enterLost(false);
    } else if (!$game.G.lostSim) {
      if ($game.CAM.bad === 0 && $game.CAM.F.valid) {
        if ($game.G.okSince === null) $game.G.okSince = $game.G.rt;
        if ($game.G.rt - $game.G.okSince >= 0.6) $game.exitLost();
      } else $game.G.okSince = null;
      const el = $game.$('lostTimer');
      if (el) {
        const s = $game.G.rt - $game.G.lostSince;
        el.textContent =
          '已丢失 ' +
          s.toFixed(1) +
          ' 秒' +
          (s > 8 ? ' · 长时间未恢复：建议检查光线/距离，或切换为键盘游玩' : '');
      }
    }
  };
}

export function initialize() {
  $game.FLOW_NAME = {
    ENTRY: '节庆广场入口',
    INTRO: '青狮展示',
    CALIB: '校准',
    TUTORIAL: '动作教学',
    PERFORMANCE: '正式表演',
    RESULT: '结算',
  };
}
