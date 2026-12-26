/** 第 2–6 关原有共用逻辑；不再复制场景和界面。 */
import { runtime as $game } from '../runtime.js';
export function apply() {
  $game.musicBpmAt = function musicBpmAt(st) {
    return $game.lerp($game.MUSIC_BPM_MIN, $game.MUSIC_BPM_MAX, $game.clamp(st / 101, 0, 1));
  };

  $game.updateSim = function updateSim(dt) {
    const f = $game.SIM.f;
    f.squat = $game.approach(f.squat, $game.SIM.S ? 0.4 : 0, 3.0, dt); // 约 130ms 爬升到深蹲值
    f.raise = $game.approach(f.raise, $game.SIM.W && !$game.SIM.spaceBlock ? 0.6 : -0.3, 7, dt);
    $game.SIM.swLT -= dt;
    $game.SIM.swRT -= dt;
    f.swingL = $game.approach(f.swingL, $game.SIM.swLT > 0 ? 1.6 : 0.0, 14, dt);
    f.swingR = $game.approach(f.swingR, $game.SIM.swRT > 0 ? 1.6 : 0.0, 14, dt);
    f.valid = true;
  };

  $game.processCamera = function processCamera() {
    if (!$game.CAM.ready || $game.CAM.video.readyState < 2) return;
    const v = $game.CAM.video,
      now = performance.now();
    if (v.currentTime === $game.CAM.lastVT) {
      if (now - $game.CAM.lastFrameAt > 1000) {
        $game.CAM.bad = 99;
        $game.CAM.F.valid = false;
        $game.CAM.tracking = 'TRACKING_LOST';
      }
      return;
    }
    const dt = $game.CAM.lastFrameAt
      ? Math.max(1 / 120, Math.min(0.12, (now - $game.CAM.lastFrameAt) / 1000))
      : 1 / 30;
    $game.CAM.lastVT = v.currentTime;
    $game.CAM.lastFrameAt = now;
    let res;
    try {
      res = $game.CAM.landmarker.detectForVideo(v, now);
    } catch (e) {
      $game.CAM.bad++;
      $game.CAM.F.valid = false;
      return;
    }
    $game.CAM.infer++;
    const lm = res && res.landmarks && res.landmarks[0];
    if (!lm) {
      $game.CAM.bad++;
      $game.CAM.F.valid = false;
      $game.CAM.tracking = 'TRACKING_LOST';
      for (const i of $game.KP) {
        const q = $game.CAM.sm[i];
        if (q) {
          q.state = now - q.seenAt <= 220 ? 'UNSTABLE' : 'LOST';
        }
      }
      return;
    }
    const smoothPoint = (i, p) => {
      const conf = Math.min(
        p.visibility == null ? 1 : p.visibility,
        p.presence == null ? 1 : p.presence,
      );
      let q = $game.CAM.sm[i];
      if (conf < 0.5) {
        if (!q) {
          $game.CAM.sm[i] = {
            x: p.x,
            y: p.y,
            v: conf,
            state: conf < 0.3 ? 'LOST' : 'UNSTABLE',
            seenAt: now,
          };
          return;
        }
        q.v = conf;
        q.state = conf < 0.3 ? 'LOST' : 'UNSTABLE';
        if (now - q.seenAt > 220) q.state = 'LOST';
        return;
      }
      if (!q || q.state === 'LOST' || now - q.seenAt > 220) {
        $game.CAM.sm[i] = { x: p.x, y: p.y, v: conf, state: 'STABLE', seenAt: now };
        return;
      }
      const dx = (p.x - q.x) * (v.videoWidth || 640),
        dy = (p.y - q.y) * (v.videoHeight || 480),
        speed = Math.hypot(dx, dy) / dt;
      if (Math.hypot(dx, dy) < $game.CAM.jitterPx) {
        q.v = conf;
        q.state = 'STABLE';
        q.seenAt = now;
        return;
      }
      const alpha = $game.clamp(0.22 + speed / 900, 0.22, 0.78);
      $game.CAM.smoothAlpha = $game.CAM.smoothAlpha * 0.8 + alpha * 0.2;
      q.x += (p.x - q.x) * alpha;
      q.y += (p.y - q.y) * alpha;
      q.v = conf;
      q.state = 'STABLE';
      q.seenAt = now;
    };
    $game.CAM.rawPoints = lm.map((p) => {
      const conf = Math.min(
        p.visibility == null ? 1 : p.visibility,
        p.presence == null ? 1 : p.presence,
      );
      return {
        x: p.x,
        y: p.y,
        v: conf,
        state: conf >= 0.5 ? 'STABLE' : conf < 0.3 ? 'LOST' : 'UNSTABLE',
      };
    });
    for (let i = 0; i < 33; i++)
      smoothPoint(i, lm[i] || { x: 0, y: 0, visibility: 0, presence: 0 });
    const s = $game.CAM.sm,
      ok = (i) => s[i] && s[i].state === 'STABLE',
      required = [11, 12, 15, 16, 23, 24],
      allStable = required.every(ok);
    $game.CAM.bad = allStable ? 0 : $game.CAM.bad + 1;
    const count = $game.KP.filter(ok).length;
    $game.CAM.tracking = allStable
      ? 'TRACKING_OK'
      : count >= 6
        ? 'TRACKING_UNSTABLE'
        : 'TRACKING_LOST';
    if (!allStable) {
      $game.CAM.F.valid = false;
      return;
    }
    // 判定坐标保持 MediaPipe 原始方向；只有显示层做镜像。
    const shM = { x: (s[11].x + s[12].x) / 2, y: (s[11].y + s[12].y) / 2 },
      hipM = { x: (s[23].x + s[24].x) / 2, y: (s[23].y + s[24].y) / 2 };
    const S = Math.max(0.04, Math.hypot(s[11].x - s[12].x, s[11].y - s[12].y));
    $game.CAM.raw = {
      shY: shM.y,
      hipY: hipM.y,
      shX: shM.x,
      hipX: hipM.x,
      T: Math.max(0.05, Math.abs(hipM.y - shM.y)),
      S,
      hipOk: true,
      wristLY: s[15].y,
      wristRY: s[16].y,
      wLx: (s[15].x - s[11].x) / S,
      wRx: (s[16].x - s[12].x) / S,
      wristsOk: true,
    };
    const B = $game.CAM.base;
    if (!B) {
      $game.CAM.F.valid = false;
      return;
    }
    let swL = 0,
      swR = 0;
    const dxL = (s[15].x - s[11].x) / S - B.wLx,
      dxR = (s[16].x - s[12].x) / S - B.wRx;
    for (const dx of [dxL, dxR]) {
      if (dx > 0) swL = Math.max(swL, dx);
      if (dx < 0) swR = Math.max(swR, -dx);
    }
    const rr = [
        [15, 11],
        [16, 12],
      ].map(([w, sh]) => (s[sh].y - s[w].y) / B.T),
      rMin = Math.min(...rr);
    const raise = $game.G.lowImpact ? Math.max(rMin, Math.max(...rr) - 0.1) : rMin;
    if (rMin > 0.03) {
      swL = 0;
      swR = 0;
    }
    let sq = Math.max(((shM.y - B.shY) / B.T) * 0.8, (hipM.y - B.hipY) / B.T);
    const kneeTriples = [
      [23, 25, 27],
      [24, 26, 28],
    ].filter(([h, k, a]) => ok(h) && ok(k) && ok(a));
    const knees = kneeTriples.map(([h, k, a]) => $game.angle(s[h], s[k], s[a]));
    $game.CAM.knee = knees.length ? knees.reduce((a, b) => a + b, 0) / knees.length : 165;
    if (knees.length) sq = Math.max(sq, (165 - $game.CAM.knee) / 110);
    $game.CAM.F = {
      valid: $game.CAM.tracking === 'TRACKING_OK',
      squat: sq,
      swingL: swL,
      swingR: swR,
      raise,
    };
  };

  $game.perfOnAction = function perfOnAction(a) {
    const P = $game.G.P,
      st = $game.songT();
    if (P.ending && st >= P.endStart) return;
    const so = a.tOnset - $game.G.songStart + $game.G.videoOffset - $game.G.audioOffset,
      sr = a.t - $game.G.songStart + $game.G.videoOffset - $game.G.audioOffset;
    if (a.action === 'RAISE' && a.phase === 'RELEASED') {
      const ev = P.events.find((e) => e.type === 'release' && !e.done && sr >= e.t - 0.6);
      if (ev && !ev.done && sr >= ev.t - 0.6) {
        $game.judgeRelease(ev, sr);
        return;
      }
    }
    for (const ev of $game.activeEvents()) {
      if (ev.done || ev.type === 'release') continue;
      if (ev.type === 'decoy') {
        if (
          so >= ev.t - $game.evPre(ev) &&
          so <= ev.t + $game.evPost(ev) &&
          (a.action === 'SWING_L' || a.action === 'SWING_R') &&
          a.phase === 'CONFIRMED' &&
          a.action === 'SWING_' + ev.dir
        ) {
          $game.miss(ev, '误触干扰动作');
          return;
        }
        continue;
      }
      let tt = null;
      switch (ev.type) {
        case 'squat':
          if (a.action === 'SQUAT' && a.phase === 'HOLDING') tt = so;
          break;
        case 'rise':
          if (a.action === 'SQUAT' && a.phase === 'RELEASED' && a.held) tt = sr;
          break;
        case 'swing':
        case 'fork1':
        case 'fork2':
          if ((a.action === 'SWING_L' || a.action === 'SWING_R') && a.phase === 'CONFIRMED')
            tt = so;
          break;
        case 'raise':
          if (a.action === 'RAISE' && a.phase === 'HOLDING') tt = so;
          break;
      }
      if (tt === null) continue;
      const d = tt - ev.t;
      if (d < -$game.evPre(ev) || d > $game.evPost(ev)) continue;
      const dir = a.action === 'SWING_L' ? 'L' : 'R';
      if (ev.type === 'swing') {
        if (dir !== ev.dir) $game.miss(ev, '方向反了');
        else {
          $game.hit(ev, d);
          if (ev.narrow) P.level = Math.min(4, P.level + 1);
        }
      } else if (ev.type === 'fork1') {
        $game.hit(ev, d, true);
        $game.chooseRoute(dir, false);
      } else if (ev.type === 'fork2') {
        $game.hit(ev, d, true);
        $game.chooseSide(dir, false);
      } else $game.hit(ev, d);
      return;
    }
  };

  $game.decideEnding = function decideEnding(res, why) {
    const P = $game.G.P;
    if (P.ending) return;
    P.releaseDone = true;
    P.releaseRes = res;
    const ok = res !== 'MISS';
    if (!$game.G.lowImpact && P.holdRatio >= 0.8 && ok) P.ending = 'HIGH';
    else if ($game.G.lowImpact && P.holdRatio >= 0.6 && ok) P.ending = 'LOW_FULL';
    else P.ending = 'LOW_BREAK';
    const need = $game.G.lowImpact ? 60 : 80,
      hr = Math.round(P.holdRatio * 100);
    P.endReason =
      P.ending === 'HIGH'
        ? '保持 ' + hr + '% ≥ ' + need + '%，释放在窗口内'
        : P.ending === 'LOW_FULL'
          ? '低冲击模式达标：保持 ' + hr + '% ≥ ' + need + '%，释放在窗口内'
          : (why ? why + '；' : '') + '保持 ' + hr + '%（需 ≥ ' + need + '%）';
    P.endStart = Math.max(85.0, $game.songT());
  };

  $game.updatePerf = function updatePerf() {
    const P = $game.G.P,
      st = $game.songT();
    const dS = Math.max(0, st - P.lastSt);
    P.lastSt = st;
    {
      const cue = $game.nextPromptEvent(st); // 收缩圈到达临界点（鼓点时刻）时的强化鼓点，每个事件只触发一次
      if (cue && st >= cue.t - 0.02 && $game.G.cueFired !== cue.id) {
        $game.G.cueFired = cue.id;
        $game.accentHit(0.9);
      }
    }
    const seg = $game.segAt(st);
    if (st >= 0 && seg.id !== P.seg) {
      P.seg = seg.id;
      $game.onSegment(seg);
    }
    if (st >= 80.0 && st <= 85.0 && !P.releaseDone) {
      const s = $game.M.RAISE.state;
      if (s === 'CONFIRMED' || s === 'HOLDING') P.holdAcc += dS;
    }
    P.holdRatio = Math.min(1, P.holdAcc / 5.0);
    for (const ev of $game.activeEvents()) {
      if (ev.done) continue;
      if (st > ev.t + $game.evPost(ev) + $game.evExtra(ev)) {
        if (st < P.graceUntil) continue;
        $game.expire(ev);
      }
    }
    if (P.ending && st >= P.endStart && !P.endFx) {
      P.endFx = true;
      $game.startEndingFx();
    }
    const walking =
      (seg.id === 'XINGZHEN' ||
        seg.id === 'BIANZHEN' ||
        seg.id === 'GUOMEN' ||
        seg.id === 'FORK1' ||
        seg.id === 'FORK2') &&
      st < 70;
    $game.G.floorOff = ($game.G.floorOff + (walking ? dS * 0.35 : 0)) % 1;
    if (st >= $game.SONG_LEN) $game.finishPerf();
  };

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
        $game.startPerformance();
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
      C.samples.push({
        shY: r.shY,
        hipY: r.hipY,
        T: r.T,
        S: r.S,
        wLy: r.wristLY,
        wRy: r.wristRY,
        wLx: r.wLx,
        wRx: r.wRx,
      });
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
        wLx: avg('wLx'),
        wRx: avg('wRx'),
      };
      $game.G.calibResult = '自然站姿基线已采集';
      $game.toast('真实摄像头校准完成', 2000);
      $game.startPerformance();
    }
    if (C.total > 25 && !C.timeoutShown) {
      C.timeoutShown = true;
      const b = $game.$('calibTimeout');
      if (b) b.style.display = 'block';
    }
  };

  $game.drawFestivalAir = function drawFestivalAir(c, t, st) {
    const playing = $game.G.flow === 'PERFORMANCE' && $game.G.P,
      progress = playing ? $game.clamp(st / 101, 0, 1) : 0;
    const P = $game.G.P,
      hue =
        P && P.ending === 'HIGH' && st >= P.endStart
          ? '255,207,95'
          : P && P.route === 'R'
            ? '94,157,255'
            : '255,126,75';
    const pulse = playing ? Math.max(0, 1 - ($game.G.rt - $game.G.lastBeatRT) / 0.34) : 0;
    c.save();
    c.globalCompositeOperation = 'screen';
    const light = c.createRadialGradient(640, 294, 20, 640, 330, 520);
    light.addColorStop(0, `rgba(${hue},${0.035 + progress * 0.055 + pulse * 0.045})`);
    light.addColorStop(1, 'rgba(255,150,90,0)');
    c.fillStyle = light;
    c.fillRect(80, 100, 1120, 560);
    // 灯火映出的细尘随节奏上浮；位置由时间确定，暂停时场景时钟冻结。
    for (let i = 0; i < 28; i++) {
      const phase = (t * (0.11 + progress * 0.16) + i * 0.137) % 1,
        x = 170 + ((i * 173) % 940) + Math.sin(t * 0.7 + i * 2.1) * 10;
      const y = 575 - phase * 420,
        a = (0.08 + progress * 0.14) * (0.5 + 0.5 * Math.sin(t * (2 + progress * 4) + i));
      c.fillStyle = `rgba(255,225,165,${a})`;
      $game.ell(c, x, y, 1.1 + progress * 0.7, 1.1 + progress * 0.7);
      c.fill();
    }
    c.restore();
  };
}
