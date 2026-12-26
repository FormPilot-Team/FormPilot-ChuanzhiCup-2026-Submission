/** 逐动作教学及完成记录。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.initTeach = function initTeach() {
    if (!$game.G.teachRec)
      $game.G.teachRec = { completed: false, skipped: false, modes: new Set(), wrongDir: 0 };
    $game.G.teachRec.completed = false;
    $game.G.introOkSince = null;
    $game.G.teachRec.modes.add($game.G.inputMode);
    $game.G.tut = {
      state: 'TEACH_INTRO',
      wave: 'L',
      res: { crouch: false, waveL: false, waveR: false, raise: false },
      msg: '',
      doneAt: null,
      enterAt: 0,
      nextBeat: 0,
      beatClk: -9,
    };
    $game.resetMachines();
    $game.simClear();
  };

  $game.startTeachSteps = function startTeachSteps() {
    $game.G.tut.state = 'TEACH_CROUCH';
    $game.G.tut.msg = '先完成伏身·起势：按住 S 保持到进度条满，再松开';
    $game.resetMachines();
    $game.renderScreen();
  };

  $game.teachMachine = function teachMachine(T) {
    if (T.state === 'TEACH_CROUCH') return $game.M.SQUAT;
    if (T.state === 'TEACH_WAVE') return T.wave === 'L' ? $game.M.SWING_L : $game.M.SWING_R;
    if (T.state === 'TEACH_RAISE') return $game.M.RAISE;
    return null;
  };

  $game.teachPass = function teachPass(text) {
    const T = $game.G.tut;
    if (T.doneAt !== null) return;
    T.doneAt = $game.G.rt;
    T.msg = '✓ ' + text;
    $game.sfx('ok');
    $game.showJudge('INFO', text);
  };

  $game.teachFail = function teachFail(text) {
    $game.G.tut.msg = text;
    $game.toast(text, 2500);
  };

  $game.teachBeatNote = function teachBeatNote(t) {
    if (!$game.G.debug) return '';
    // 挥臂相对提示圈的节拍偏差（仅供参考，不影响通过）
    const T = $game.G.tut;
    if (!(T.beatClk >= 0)) return '';
    let d = (((t - T.beatClk) % $game.TEACH_BEAT) + $game.TEACH_BEAT) % $game.TEACH_BEAT;
    if (d > $game.TEACH_BEAT / 2) d -= $game.TEACH_BEAT;
    return '（节拍偏差 ' + (d >= 0 ? '+' : '') + Math.round(d * 1000) + 'ms，仅供参考）';
  };

  $game.advanceTeach = function advanceTeach() {
    const T = $game.G.tut;
    if (T.state === 'TEACH_CROUCH') {
      T.res.crouch = true;
      T.state = 'TEACH_WAVE';
      T.wave = 'L';
      T.msg = '请按 A 左挥';
    } else if (T.state === 'TEACH_WAVE') {
      if (T.wave === 'L') {
        T.res.waveL = true;
        T.wave = 'R';
        T.msg = '左挥完成，请按 D 右挥';
      } else {
        T.res.waveR = true;
        T.state = 'TEACH_RAISE';
        T.msg = '按住 W 上举并保持到进度条满，再按空格释放';
      }
    } else if (T.state === 'TEACH_RAISE') {
      T.res.raise = true;
      T.state = 'TEACH_DONE';
      T.enterAt = $game.G.rt + 2.5;
      $game.G.teachRec.completed = true;
      $game.G.teachRec.skipped = false;
      T.msg = '教学完成';
      $game.toast('教学完成，进入表演', 2500);
    }
    $game.resetMachines();
    $game.renderScreen();
  };

  $game.teachDemo = function teachDemo() {
    const T = $game.G.tut;
    if (!T) return;
    const demoKey =
      T.state === 'TEACH_CROUCH'
        ? 'lionCrouch'
        : T.state === 'TEACH_WAVE'
          ? T.wave === 'L'
            ? 'lionLeft'
            : 'lionRight'
          : T.state === 'TEACH_RAISE'
            ? 'lionRise'
            : null;
    $game.LION.artDemo = demoKey
      ? { key: demoKey, until: $game.G.rt + (T.state === 'TEACH_RAISE' ? 2.2 : 1.0) }
      : null;
    if (T.state === 'TEACH_CROUCH') {
      $game.LION.anim = { name: 'crouch', until: $game.G.rt + 1.0 };
      setTimeout(() => {
        $game.LION.anim = { name: 'rise', until: $game.G.rt + 0.8 };
      }, 1100);
    } else if (T.state === 'TEACH_WAVE') {
      $game.LION.turnPulse = T.wave === 'L' ? -1 : 1;
    } else if (T.state === 'TEACH_RAISE') {
      $game.LION.anim = { name: 'charge', until: $game.G.rt + 2.2 };
    }
    T.msg = '示范中：请观察青狮动作';
  };

  $game.retryTeachStep = function retryTeachStep() {
    const T = $game.G.tut;
    $game.resetMachines();
    $game.simClear();
    T.doneAt = null;
    T.msg = '已重置本步，请再做一次';
    if (T.state === 'TEACH_WAVE') {
      T.wave = 'L';
      T.res.waveL = false;
      T.res.waveR = false;
    }
    $game.renderScreen();
  };

  $game.skipTeach = function skipTeach() {
    if (!$game.G.debug || $game.G.flow !== 'TUTORIAL') return;
    $game.G.teachRec.skipped = true;
    $game.G.teachRec.completed = false;
    $game.toast('已跳过教学（仅调试）：本局标记为“教学未完成，仅调试”', 3500);
    $game.startPerformance();
  };

  $game.teachStatusText = function teachStatusText() {
    const r = $game.G.teachRec;
    if (!r) return '未练习';
    return r.skipped ? '已跳过' : r.completed ? '已完成' : '练习中';
  };

  $game.teachStepsHtml = function teachStepsHtml(T) {
    const items = [
      ['TEACH_CROUCH', '伏身·起势', T.res.crouch],
      ['TEACH_WAVE', '左右挥臂', T.res.waveL && T.res.waveR],
      ['TEACH_RAISE', '上举·释放', T.res.raise],
    ];
    return (
      '<div class="steps" style="justify-content:center">' +
      items
        .map(
          ([k, n, ok]) =>
            `<span class="${ok ? 'ok' : T.state === k ? 'on' : ''}">${ok ? '✓ ' : ''}${n}</span>`,
        )
        .join('') +
      '</div>'
    );
  };

  $game.tutorialOnAction = function tutorialOnAction(a) {
    const T = $game.G.tut;
    if (!T || T.doneAt !== null || T.state === 'TEACH_INTRO' || T.state === 'TEACH_DONE') return;
    if (T.state === 'TEACH_CROUCH') {
      if (a.action === 'SQUAT' && a.phase === 'RELEASED') {
        if (a.held) $game.teachPass('伏身·起势完成');
        else $game.teachFail('保持不够：请按住 S 保持到进度条满再松开');
      }
    } else if (T.state === 'TEACH_WAVE') {
      if (a.phase !== 'CONFIRMED' || (a.action !== 'SWING_L' && a.action !== 'SWING_R')) return;
      const want = T.wave === 'L' ? 'SWING_L' : 'SWING_R';
      if (a.action === want) {
        $game.teachPass(
          (T.wave === 'L' ? '左挥' : '右挥') + '完成' + $game.teachBeatNote(a.tOnset),
        );
      } else {
        $game.G.teachRec.wrongDir++;
        $game.teachFail(
          T.wave === 'L'
            ? '方向反了：这一步请向你的左侧挥（A）'
            : '方向反了：这一步请向你的右侧挥（D）',
        );
      }
    } else if (T.state === 'TEACH_RAISE') {
      if (a.action === 'RAISE' && a.phase === 'RELEASED') {
        if (a.held) $game.teachPass('上举·释放完成');
        else $game.teachFail('保持不够：请保持到进度条满再释放');
      }
    }
  };

  $game.updateTutorial = function updateTutorial() {
    const T = $game.G.tut;
    if (!T) return;
    if (T.doneAt !== null && $game.G.rt - T.doneAt > 0.9) {
      T.doneAt = null;
      $game.advanceTeach();
      return;
    }
    if (T.state === 'TEACH_DONE') {
      if ($game.G.rt >= T.enterAt) $game.startPerformance();
      return;
    }
    if (T.state === 'TEACH_INTRO') {
      // 摄像头模式：开始教学页上追踪连续稳定 1 秒（期间未丢失）即自动开始教学
      if (
        $game.G.inputMode === 'REAL_CAMERA' &&
        !$game.G.lost &&
        $game.CAM.bad === 0 &&
        $game.CAM.F.valid
      ) {
        if ($game.G.introOkSince == null) $game.G.introOkSince = $game.G.rt;
        if ($game.G.rt - $game.G.introOkSince >= 1) {
          $game.G.introOkSince = null;
          $game.startTeachSteps();
        }
      } else $game.G.introOkSince = null;
      return;
    }
    const m = $game.teachMachine(T),
      prog = T.doneAt !== null ? 1 : m ? m.prog : 0;
    const ring = $game.$('teachRing'),
      st = $game.$('tutState'),
      res = $game.$('tutRes');
    if (ring) ring.setAttribute('stroke-dashoffset', (251.33 * (1 - prog)).toFixed(1));
    if (st && m)
      st.textContent =
        $game.TEACH_MACH_NAME[m.name] +
        ' · ' +
        ($game.G.debug
          ? m.state
          : {
              READY: '准备动作',
              CANDIDATE: '继续保持',
              CONFIRMED: '动作已确认',
              HOLDING: '保持完成，可以收回',
              RELEASED: '动作完成',
              COOLDOWN: '回到自然站姿',
            }[m.state] || '准备');
    if (res && res.textContent !== T.msg) res.textContent = T.msg;
    if ($game.AC && T.state === 'TEACH_WAVE' && $game.G.rt >= T.nextBeat) {
      T.nextBeat = $game.G.rt + $game.TEACH_BEAT;
      T.beatClk = $game.AC.currentTime + 0.01;
      $game.bell(T.beatClk, 0.18);
      const b = $game.$('teachBeat');
      if (b) {
        b.style.animation = 'none';
        void b.offsetWidth;
        b.style.animation = '';
      }
    }
  };
}

export function initialize() {
  $game.TEACH = {
    TEACH_CROUCH: {
      name: '伏身·起势',
      kb: '按住 <kbd>S</kbd> 半蹲，保持到进度条满，再松开 <kbd>S</kbd> 起身',
      cam: '屈膝半蹲并保持到进度条满，再起身站直',
      low: '低冲击：轻微屈膝并保持约 0.35 秒即可',
    },
    TEACH_WAVE: {
      name: '左挥 · 右挥',
      kb: '先按 <kbd>A</kbd> 左挥，再按 <kbd>D</kbd> 右挥',
      cam: '先把手臂向<b>你的左侧</b>水平挥出，再向<b>你的右侧</b>挥出',
      low: '低冲击：小幅挥臂，以舒适范围为度',
    },
    TEACH_RAISE: {
      name: '上举 · 释放',
      kb: '按住 <kbd>W</kbd> 上举并保持到进度条满，再按 <kbd>空格</kbd> 释放',
      cam: '双臂举过肩并保持到进度条满，再放下双臂释放',
      low: '低冲击：举到肩附近即可，保持约 0.45 秒',
    },
  };

  $game.TEACH_ORDER = ['TEACH_CROUCH', 'TEACH_WAVE', 'TEACH_RAISE'];

  $game.TEACH_MACH_NAME = { SQUAT: '半蹲', SWING_L: '左挥', SWING_R: '右挥', RAISE: '上举' };

  $game.TEACH_BEAT = 1.8;
}
