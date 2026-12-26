/** 键盘和焦点事件。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {}

export function initialize() {
  $game.ACTION_KEYS = ['KeyS', 'KeyA', 'KeyD', 'KeyW', 'Space'];

  addEventListener('keydown', (e) => {
    if (document.body.classList.contains('opening')) return;
    const k = e.code;
    if (k === 'Space' && $game.G.flow === 'TITLE') {
      if (e.repeat) e.preventDefault();
      return; // 开场按钮保留原生空格激活，不作为游戏释放动作。
    }
    if (k === 'Space' || k === 'ArrowUp' || k === 'ArrowDown') e.preventDefault();
    if (k === 'KeyP' || k === 'Escape') {
      $game.togglePause();
      return;
    }
    if (k === 'Enter') {
      e.preventDefault(); // 避免原生 button 再触发 click，一次 Enter 只推进一个页面。
      if (!e.repeat && !$game.G.paused && !$game.G.lost) $game.handleEnter();
      return;
    }
    if (k === 'KeyK') {
      if ($game.G.inputMode === 'REAL_CAMERA') {
        $game.switchToKeyboard();
        $game.toast('已切换为键盘游玩', 2500);
      }
      return;
    }
    if (k === 'KeyT' && $game.G.debug) {
      if (
        $game.G.inputMode !== 'SIMULATED_INPUT' ||
        !($game.G.flow === 'PERFORMANCE' || $game.G.flow === 'TUTORIAL')
      )
        return;
      if ($game.G.lost && $game.G.lostSim) $game.exitLost();
      else $game.enterLost(true);
      return;
    }
    if (!$game.ACTION_KEYS.includes(k)) return;
    if ($game.G.inputMode !== 'SIMULATED_INPUT') {
      if (!$game.G.toastOnce.camkey) {
        $game.G.toastOnce.camkey = 1;
        $game.toast('当前使用摄像头体感，按 K 可切换键盘', 4000);
      }
      return;
    }
    if ($game.G.paused || $game.G.lost || e.repeat) return;
    if (k === 'KeyS') $game.SIM.S = true;
    // 教学中按键脉冲加长到 0.40s：0.26s 时挥臂确认窗口不足 0.2s，标准模式下无法确认
    // Preserve recognition thresholds; keyboard pulse must last long enough to
    // reach each stage's existing confirmation time (stages 2–6 use 0.5 s).
    const swingPulse = Math.max(
      $game.G.flow === 'TUTORIAL' ? 0.4 : 0.26,
      $game.paramSet().SWING.confirm + 0.2,
    );
    if (k === 'KeyA') $game.SIM.swLT = swingPulse;
    if (k === 'KeyD') $game.SIM.swRT = swingPulse;
    if (k === 'KeyW') {
      $game.SIM.W = true;
      $game.SIM.spaceBlock = false;
    }
    if (k === 'Space') $game.SIM.spaceBlock = true;
  });

  addEventListener('keyup', (e) => {
    if (e.code === 'KeyS') $game.SIM.S = false;
    if (e.code === 'KeyW') $game.SIM.W = false;
  });

  addEventListener('blur', () => {
    $game.simClear();
    if ($game.G.flow === 'PERFORMANCE' && !$game.G.paused && !$game.G.lost) $game.togglePause();
  });

  $game.$('btnPause').onclick = $game.togglePause;

  $game.$('btnRestart').onclick = $game.restartRun;
}
