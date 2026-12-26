/** 自然站姿校准。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.updateCalib = function updateCalib(dt) {
    const C = $game.G.calib;
    C.total += dt;
    const el = $game.$('calibStatus'),
      cd = $game.$('calibCount');
    if ($game.G.wantCam && $game.CAM.status === 'loading') {
      if (el) el.innerHTML = '正在准备动作识别，请稍候…';
      return;
    }
    if ($game.G.inputMode === 'SIMULATED_INPUT') {
      C.t += dt;
      const left = Math.max(0, 3 - C.t);
      if (cd) cd.textContent = left.toFixed(1);
      if (C.t >= 3) {
        $game.G.calibResult = '键盘模式，无需摄像头校准';
        $game.setFlow('TUTORIAL');
      }
      return;
    }
    const r = $game.CAM.raw,
      near = r && r.S > 0.55,
      far = r && r.S < 0.12;
    const good =
      $game.CAM.tracking === 'TRACKING_OK' &&
      $game.CAM.bad === 0 &&
      r &&
      r.hipOk &&
      r.wristsOk &&
      !near &&
      !far;
    if (good) {
      C.stable += dt;
      C.samples.push({ shY: r.shY, hipY: r.hipY, T: r.T, S: r.S, wLy: r.wristLY, wRy: r.wristRY });
    } else {
      C.stable = 0;
      C.samples = [];
    }
    if (el) {
      el.innerHTML =
        !r || $game.CAM.bad > 0
          ? '未检测到人体：请站到取景框中央，露出肩、手腕和髋部'
          : near
            ? '离摄像头太近：请后退一步'
            : far
              ? '离摄像头太远：请靠近一点'
              : !r.hipOk
                ? '未看到髋部：请后退，让上半身和髋部完整入画'
                : !r.wristsOk
                  ? '未看到双手腕：请把手放在身体两侧可见处'
                  : '保持自然站立不动…';
    }
    if (cd) cd.textContent = good ? Math.max(0, 3 - C.stable).toFixed(1) : '—';
    if (C.stable >= 3) {
      const n = C.samples.length,
        avg = (k) => C.samples.reduce((a, s) => a + s[k], 0) / n;
      const ws = C.samples.filter((s) => s.wLy != null && s.wRy != null);
      $game.CAM.base = {
        shY: avg('shY'),
        hipY: avg('hipY'),
        T: avg('T'),
        S: avg('S'),
        wLy: ws.length
          ? ws.reduce((a, s) => a + s.wLy, 0) / ws.length
          : avg('shY') + avg('T') * 0.35,
        wRy: ws.length
          ? ws.reduce((a, s) => a + s.wRy, 0) / ws.length
          : avg('shY') + avg('T') * 0.35,
      };
      $game.G.calibResult = '自然站姿基线已采集';
      $game.toast('真实摄像头校准完成', 2000);
      $game.setFlow('TUTORIAL');
    }
    if (C.total > 25 && !C.timeoutShown) {
      C.timeoutShown = true;
      const b = $game.$('calibTimeout');
      if (b) b.style.display = 'block';
    }
  };
}

export function initialize() {}
