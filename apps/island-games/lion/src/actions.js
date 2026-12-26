/** 输入特征与六状态动作机。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.paramSet = function paramSet() {
    if ($game.G.flow === 'TUTORIAL')
      return $game.G.lowImpact ? $game.PARAMS.teachLow : $game.PARAMS.teachStd; // 教学阶段：确认时间更短、阈值更宽
    return $game.G.lowImpact ? $game.PARAMS.low : $game.PARAMS.std;
  };

  $game.latency = function latency() {
    return $game.G.inputMode === 'REAL_CAMERA' ? 0.12 : 0;
  };

  $game.ActionMachine = class ActionMachine {
    constructor(name, pri) {
      this.name = name;
      this.pri = pri;
      this.reset();
    }
    reset() {
      this.state = 'READY';
      this.tState = 0;
      this.tOnset = 0;
      this.tConfirm = 0;
      this.tBelow = null;
      this.tRelStart = 0;
      this.reachedHold = false;
      this.v = 0;
      this.prog = 0;
      this.safeFrom = 'READY';
    }
    p() {
      const s = $game.paramSet();
      return s[this.name.indexOf('SWING') === 0 ? 'SWING' : this.name];
    }
    go(s, t) {
      this.state = s;
      this.tState = t;
    }
    below(v, p, t) {
      if (v <= p.exit) {
        if (this.tBelow === null) this.tBelow = t;
        return t - this.tBelow >= p.exitHold;
      }
      this.tBelow = null;
      return false;
    }
    release(t) {
      this.tRelStart = this.tBelow !== null ? this.tBelow : t;
      this.tBelow = null;
      this.go('RELEASED', t);
      $game.unlock(this);
      $game.emitAction(this, 'RELEASED');
    }
    update(v, t, valid) {
      this.v = v;
      const p = this.p();
      if (!valid) {
        if (this.state !== 'SAFE_HOLD') {
          this.safeFrom = this.state;
          this.go('SAFE_HOLD', t);
        }
        return;
      }
      if (this.state === 'SAFE_HOLD') {
        this.go('READY', t);
        this.tBelow = null;
        this.prog = 0;
        $game.unlock(this);
        return;
      }
      switch (this.state) {
        case 'READY':
          if (v >= p.enter && $game.tryLock(this)) {
            this.tOnset = t;
            this.reachedHold = false;
            this.tBelow = null;
            this.go('CANDIDATE', t);
          }
          break;
        case 'CANDIDATE':
          if (v < p.enter) {
            this.go('READY', t);
            $game.unlock(this);
          } else if (t - this.tState >= p.confirm) {
            this.tConfirm = t;
            this.go('CONFIRMED', t);
            $game.emitAction(this, 'CONFIRMED');
          }
          break;
        case 'CONFIRMED':
          if (this.below(v, p, t)) this.release(t);
          else if (t - this.tConfirm >= p.hold) {
            this.reachedHold = true;
            this.go('HOLDING', t);
            $game.emitAction(this, 'HOLDING');
          }
          break;
        case 'HOLDING':
          if (this.below(v, p, t)) this.release(t);
          break;
        case 'RELEASED':
          if (t - this.tState >= 0.08) this.go('COOLDOWN', t);
          break;
        case 'COOLDOWN':
          if (t - this.tState >= p.cooldown) this.go('READY', t);
          break;
      }
      const tot = p.confirm + p.hold;
      if (this.state === 'CANDIDATE' || this.state === 'CONFIRMED')
        this.prog = $game.clamp((t - this.tOnset) / tot, 0, 1);
      else if (this.state === 'HOLDING') this.prog = 1;
      else if (this.state === 'READY') this.prog = 0;
    }
  };

  $game.tryLock = function tryLock(m) {
    const h = $game.G.lock;
    if (!h || h === m) {
      $game.G.lock = m;
      return true;
    }
    if (m.pri > h.pri && h.state === 'CANDIDATE') {
      h.go('READY', 0);
      $game.G.lock = m;
      return true;
    } // 高优先级抢占候选态
    return false;
  };

  $game.unlock = function unlock(m) {
    if ($game.G.lock === m) $game.G.lock = null;
  };

  $game.resetMachines = function resetMachines() {
    Object.values($game.M).forEach((m) => m.reset());
    $game.G.lock = null;
  };

  $game.emitAction = function emitAction(m, phase) {
    const a = {
      action: m.name,
      phase,
      tOnset: m.tOnset - $game.latency(),
      t: (phase === 'RELEASED' ? m.tRelStart : $game.clockNow()) - $game.latency(),
      held: m.reachedHold,
      source: $game.G.inputMode,
    };
    $game.actLog.unshift(a.action + ' ' + phase);
    if ($game.actLog.length > 4) $game.actLog.pop();
    $game.onAction(a);
  };

  $game.approach = function approach(v, tgt, rate, dt) {
    const d = tgt - v,
      m = rate * dt;
    return Math.abs(d) <= m ? tgt : v + Math.sign(d) * m;
  };

  $game.updateSim = function updateSim(dt) {
    const f = $game.SIM.f;
    f.squat = $game.approach(f.squat, $game.SIM.S ? 0.4 : 0, 3.0, dt); // 约 130ms 爬升到深蹲值
    f.raise = $game.approach(f.raise, $game.SIM.W && !$game.SIM.spaceBlock ? 0.6 : -0.3, 7, dt);
    $game.SIM.swLT -= dt;
    $game.SIM.swRT -= dt;
    f.swingL = $game.approach(f.swingL, $game.SIM.swLT > 0 ? 1.6 : 0.4, 14, dt);
    f.swingR = $game.approach(f.swingR, $game.SIM.swRT > 0 ? 1.6 : 0.4, 14, dt);
    f.valid = true;
  };

  $game.simClear = function simClear() {
    $game.SIM.S = false;
    $game.SIM.W = false;
    $game.SIM.spaceBlock = false;
    $game.SIM.swLT = 0;
    $game.SIM.swRT = 0;
  };
}

export function initialize() {
  $game.M = {
    RAISE: new $game.ActionMachine('RAISE', 3),
    SQUAT: new $game.ActionMachine('SQUAT', 2),
    SWING_L: new $game.ActionMachine('SWING_L', 1),
    SWING_R: new $game.ActionMachine('SWING_R', 1),
  };

  $game.actLog = [];

  $game.SIM = {
    S: false,
    W: false,
    spaceBlock: false,
    swLT: 0,
    swRT: 0,
    f: { valid: true, squat: 0, swingL: 0, swingR: 0, raise: -0.3 },
  };
}
