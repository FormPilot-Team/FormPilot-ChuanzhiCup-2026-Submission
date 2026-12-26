/** 谱面、路线、判定、评分与结局。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.generateBeatmap = function generateBeatmap(from, to) {
    const out = [];
    let t = Math.max(0, from),
      i = 0;
    while (t < to) {
      const d = $game.difficultyAt(t);
      out.push({
        t: +t.toFixed(3),
        lane: i % 3 === 0 ? 'L' : i % 3 === 1 ? 'R' : 'B',
        bpm: +d.bpm.toFixed(1),
        accent: i % 4 === 0,
      });
      t += $game.beatIntervalAt(t);
      i++;
    }
    return out;
  };

  $game.buildEvents = function buildEvents() {
    const E = [];
    const add = (o) => E.push(Object.assign({ route: null, done: false, res: null, d: null }, o));
    add({ id: 'E02', t: 7.2, type: 'squat', pre: 0.4, post: 0.8, label: '伏身蓄力' });
    add({ id: 'E03', t: 9.6, type: 'rise', pre: 0.6, post: 0.6, label: '起身·起势' });
    [
      [14.4, 'L'],
      [19.2, 'R'],
      [24.0, 'L'],
      [28.8, 'R'],
    ].forEach(([t, d], i) =>
      add({
        id: 'E0' + (4 + i),
        t,
        type: 'swing',
        dir: d,
        pre: 0.25,
        post: 0.45,
        narrow: true,
        label: (d === 'L' ? '左挥' : '右挥') + '·引阵收拢',
      }),
    );
    add({
      id: 'E08',
      t: 36.0,
      type: 'fork1',
      pre: 2.4,
      post: 1.2,
      prompt: 31.2,
      label: '岔路一·选阵',
    });
    add({ id: 'E09', t: 43.2, type: 'squat', pre: 0.4, post: 0.8, label: '伏身穿旗门' });
    add({ id: 'E10', t: 45.6, type: 'rise', pre: 0.6, post: 0.6, label: '起身出旗门' });
    // 路线专属节拍保持清晰间隔；左路较密但不叠拍，右路更宽松。
    [48.0, 50.4, 52.8, 55.2, 57.6].forEach((t, i) =>
      add({
        id: 'L' + (i + 1),
        t,
        type: 'swing',
        dir: i % 2 ? 'R' : 'L',
        pre: 0.42,
        post: 0.58,
        route: 'L',
        label: (i % 2 ? '右' : '左') + '挥·蛇行',
      }),
    );
    [48.0, 52.8, 57.6].forEach((t, i) =>
      add({
        id: 'R' + (i + 1),
        t,
        type: 'swing',
        dir: i % 2 ? 'R' : 'L',
        pre: 0.42,
        post: 0.58,
        route: 'R',
        label: (i % 2 ? '右' : '左') + '挥·展翼',
      }),
    );
    add({
      id: 'E13',
      t: 62.4,
      type: 'fork2',
      pre: 2.4,
      post: 1.2,
      prompt: 58.8,
      label: '岔路二·选挂青台',
    });
    add({ id: 'E15', t: 74.4, type: 'raise', pre: 0.6, post: 0.8, label: '双臂上举·合阵' });
    add({ id: 'E18', t: 96.0, type: 'release', prompt: 87.4, label: '释放·采青' });
    // 中段加速只保留在路线选择前后的空拍，避免与岔路、蹲起和路线专属动作叠在同一拍。
    let seq = 0;
    [31.2, 39.6, 46.8].forEach((t) => {
      const d = seq++ % 2 ? 'R' : 'L';
      add({
        id: 'D' + seq,
        t,
        type: 'swing',
        dir: d,
        pre: 0.26,
        post: 0.42,
        narrow: true,
        label: (d === 'L' ? '左' : '右') + '挥·加速鼓',
      });
    });
    seq = 0;
    // 过门段采用“动作 + 留白 + 追拍”的双动作组合，给状态机确认和释放留出余量。
    for (let t = 66.0; t < 74.0; t += 2.4) {
      const d = seq++ % 2 ? 'R' : 'L';
      add({
        id: 'M' + seq,
        t,
        type: 'swing',
        dir: d,
        pre: 0.22,
        post: 0.36,
        narrow: true,
        label: (d === 'L' ? '左' : '右') + '挥·协同阵',
      });
      add({
        id: 'M' + seq + 'S',
        t: t + 1.1,
        type: seq % 2 ? 'squat' : 'swing',
        dir: seq % 2 ? '' : d === 'L' ? 'R' : 'L',
        pre: 0.2,
        post: 0.32,
        label: seq % 2 ? '半蹲·闪避' : '反向挥·追拍',
      });
    }
    seq = 0;
    // 末段保留紧迫感，但每拍之间留出动作确认与回收时间，避免同一鼓点叠两次左右挥。
    for (let t = 86.0; t < 95.2; t += 1.6) {
      const d = seq++ % 2 ? 'R' : 'L';
      add({
        id: 'H' + seq,
        t,
        type: 'swing',
        dir: d,
        pre: 0.26,
        post: 0.34,
        narrow: true,
        label: (d === 'L' ? '左' : '右') + '挥·极限节拍',
      });
    }
    seq = 0;
    for (let t = 69.8; t < 74.0; t += 3.0) {
      const d = seq++ % 2 ? 'R' : 'L';
      add({
        id: 'X' + seq,
        t,
        type: 'decoy',
        dir: d,
        pre: 0.22,
        post: 0.22,
        label: '干扰：避开' + (d === 'L' ? '左' : '右') + '挥',
      });
    }
    for (let t = 88.7; t < 95.5; t += 2.82) {
      const d = seq++ % 2 ? 'R' : 'L';
      add({
        id: 'Y' + seq,
        t,
        type: 'decoy',
        dir: d,
        pre: 0.15,
        post: 0.18,
        label: '闪现干扰：不要' + (d === 'L' ? '左' : '右') + '挥',
      });
    }
    // 末段动态节拍仍用于鼓乐和调试显示；不再额外生成重叠的可判定挥臂事件。
    return E;
  };

  $game.winScale = function winScale() {
    return $game.G.lowImpact ? 1.5 : 1;
  };

  $game.relWin = function relWin() {
    const P = $game.G.P;
    const pre = $game.G.lowImpact ? 0.6 : P.route === 'L' ? 0.3 : 0.45;
    // 锣响后放下双臂包含人体听觉反应与摄像头延迟，适当放宽后窗但不改变前窗及精准判定。
    const post = $game.G.lowImpact ? 1.0 : P.route === 'L' ? 0.75 : 0.9;
    return { pre, post, perfect: $game.G.lowImpact ? 0.18 : 0.12 };
  };

  $game.eventWindowFactor = function eventWindowFactor(ev) {
    // 38–74 秒是中段密集鼓点：保留节奏压力，但给摄像头确认和动作释放留出可玩余量。
    if (ev.type === 'swing' && ev.t >= 48 && ev.t < 60 && (ev.route === 'L' || ev.route === 'R'))
      return Math.max(0.92, $game.difficultyAt(ev.t).window);
    if (ev.type === 'swing' && ev.t >= 86 && ev.t < 96)
      return Math.max(0.9, $game.difficultyAt(ev.t).window);
    return ev.t >= 38 && ev.t < 74
      ? Math.max(0.78, $game.difficultyAt(ev.t).window)
      : $game.difficultyAt(ev.t).window;
  };

  $game.evPre = function evPre(ev) {
    const d = $game.difficultyAt(ev.t),
      w = $game.eventWindowFactor(ev);
    return ev.type === 'release' ? $game.relWin().pre * d.window : ev.pre * $game.winScale() * w;
  };

  $game.evPost = function evPost(ev) {
    const d = $game.difficultyAt(ev.t),
      w = $game.eventWindowFactor(ev);
    return ev.type === 'release' ? $game.relWin().post * d.window : ev.post * $game.winScale() * w;
  };

  $game.evExtra = function evExtra(ev) {
    const p = $game.paramSet();
    if (ev.type === 'squat') return p.SQUAT.confirm + p.SQUAT.hold + 0.15;
    if (ev.type === 'raise') return p.RAISE.confirm + p.RAISE.hold + 0.15;
    if (ev.type === 'rise') return p.SQUAT.exitHold + 0.12;
    if (ev.type === 'release') return p.RAISE.exitHold + 0.12;
    return p.SWING.confirm + 0.12;
  };

  $game.activeEvents = function activeEvents() {
    const P = $game.G.P;
    return P.events.filter((e) => !e.route || e.route === P.route);
  };

  $game.accentHit = function accentHit(v) {
    // 动作判定瞬间的鼓点强化：加重大鼓 + 鼓边，并带轻微震屏与闪光
    if (!$game.AC) return;
    const t = $game.AC.currentTime + 0.005;
    $game.kick(t, v);
    $game.rim(t, 0.9);
    $game.cymbal(t, 0.35, 0.5);
    $game.G.shake = Math.max($game.G.shake, 3.5);
    $game.G.flash = Math.max($game.G.flash, 0.3);
    $game.G.lastDrumRT = $game.G.rt;
    $game.G.lastBeatRT = $game.G.rt;
  };

  $game.hit = function hit(ev, d, wide) {
    const P = $game.G.P;
    ev.done = true;
    ev.d = d;
    const pf = wide
      ? 0.6
      : ev.type === 'release'
        ? $game.relWin().perfect
        : $game.G.lowImpact
          ? 0.18
          : 0.12;
    const r = Math.abs(d) <= pf ? 'PERFECT' : 'GOOD';
    ev.res = r;
    $game.accentHit(r === 'PERFECT' ? 1 : 0.8);
    $game.spawnActionBurst(r === 'PERFECT' ? 11 : 7);
    if (r === 'PERFECT') {
      $game.G.flash = Math.max($game.G.flash, 0.8);
      $game.G.shake = Math.max($game.G.shake, 4);
      $game.spawnHitBurst();
    }
    P.stats[r === 'PERFECT' ? 'perfect' : 'good']++;
    P.combo++;
    P.maxCombo = Math.max(P.maxCombo, P.combo);
    P.points += (r === 'PERFECT' ? 100 : 60) + Math.min(50, P.combo * 5);
    $game.showJudge(r, ev.label + '  ' + (d >= 0 ? '+' : '') + Math.round(d * 1000) + 'ms');
    $game.sfx(r);
    P.log.push({ id: ev.id, type: ev.type, res: r, d: +d.toFixed(3) });
    return r;
  };

  $game.miss = function miss(ev, why) {
    const P = $game.G.P;
    ev.done = true;
    ev.res = 'MISS';
    // 错误反馈只保留轻微抖动，避免模糊、红屏和额外视觉压迫干扰下一拍。
    $game.G.shake = Math.max($game.G.shake, 2.2);
    // 仅抑制错误瞬间的压力层，保留轻微抖动与正常节奏反馈。
    $game.G.errorVisualUntil = Math.max($game.G.errorVisualUntil, $game.G.rt + 0.28);
    P.stats.miss++;
    P.combo = 0;
    P.mistakes = (P.mistakes || 0) + 1;
    P.health = Math.max(
      0,
      (P.health || 100) - (3 + Math.round($game.difficultyAt($game.songT()).pressure * 7)),
    );
    P.fatigue = Math.min(100, (P.fatigue || 0) + 6 + $game.difficultyAt($game.songT()).stage * 2);
    $game.showJudge('MISS', ev.label + ' · ' + why);
    $game.sfx('MISS');
    P.log.push({ id: ev.id, type: ev.type, res: 'MISS', why });
  };

  $game.onAction = function onAction(a) {
    // 青狮即时反馈
    if ((a.action === 'SWING_L' || a.action === 'SWING_R') && a.phase === 'CONFIRMED')
      $game.LION.turnPulse = a.action === 'SWING_L' ? -1 : 1;
    if (a.action === 'SQUAT' && a.phase === 'RELEASED' && a.held)
      $game.LION.anim = { name: 'rise', until: $game.G.rt + 0.7 };
    if ($game.G.flow === 'TUTORIAL') $game.tutorialOnAction(a);
    else if ($game.G.flow === 'PERFORMANCE') $game.perfOnAction(a);
  };

  $game.perfOnAction = function perfOnAction(a) {
    const P = $game.G.P,
      st = $game.songT();
    if (P.ending && st >= P.endStart) return;
    const so = a.tOnset - $game.G.songStart + $game.G.videoOffset - $game.G.audioOffset,
      sr = a.t - $game.G.songStart + $game.G.videoOffset - $game.G.audioOffset;
    if (a.action === 'RAISE' && a.phase === 'RELEASED') {
      const ev = P.events.find((e) => e.type === 'release');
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

  $game.judgeRelease = function judgeRelease(ev, sr) {
    const rw = $game.relWin(),
      d = sr - ev.t;
    if (d < -rw.pre) {
      $game.miss(ev, '过早释放');
      $game.decideEnding('MISS', '过早释放（' + d.toFixed(2) + 's）');
    } else if (d > rw.post) {
      $game.miss(ev, '释放过晚');
      $game.decideEnding('MISS', '释放过晚');
    } else {
      const r = $game.hit(ev, d);
      $game.decideEnding(r, '');
    }
  };

  $game.expire = function expire(ev) {
    const P = $game.G.P;
    if (ev.type === 'decoy') {
      ev.done = true;
      ev.res = 'AVOID';
      return;
    }
    if (ev.type === 'fork1') {
      $game.miss(ev, '超时·随阵');
      $game.chooseRoute('R', true);
    } else if (ev.type === 'fork2') {
      $game.miss(ev, '超时·随阵');
      $game.chooseSide(P.route || 'R', true);
    } else if (ev.type === 'release') {
      $game.miss(ev, '未释放');
      $game.decideEnding('MISS', '锣响后未释放');
    } else $game.miss(ev, '未完成');
  };

  $game.chooseRoute = function chooseRoute(dir, forced) {
    const P = $game.G.P;
    P.route = dir;
    P.forcedRoute = forced;
    $game.troupeEnter(dir);
    if ($game.AC) {
      $game.cymbal($game.AC.currentTime + 0.01, 0.7, 1.2);
    }
    const nm = dir === 'L' ? '长蛇道 · 红灯笼窄阵' : '蝶翼道 · 蓝灯笼宽阵';
    $game.showBanner(
      nm,
      (forced ? '（未在窗口内选择，随阵进入）' : '') +
        (dir === 'L' ? '鼓点更密 · 判定更严 · 分数×1.2' : '鼓点舒缓 · 判定更宽 · 分数×1.0'),
    );
  };

  $game.chooseSide = function chooseSide(dir, forced) {
    const P = $game.G.P;
    P.side = dir;
    P.forcedSide = forced;
    $game.showBanner(
      dir === 'L' ? '左台挂青' : '右台挂青',
      forced ? '（未在窗口内选择，沿用路线方向）' : '青已挂好，准备合阵',
    );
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
    P.endStart = Math.max(96.0, $game.songT());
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
    if (st >= 75.2 && st <= 96.0 && !P.releaseDone) {
      const s = $game.M.RAISE.state;
      if (s === 'CONFIRMED' || s === 'HOLDING') P.holdAcc += dS;
    }
    P.holdRatio = Math.min(1, P.holdAcc / 8.8);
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

  $game.onSegment = function onSegment(seg) {
    const P = $game.G.P;
    let hint = seg.hint;
    if (seg.id === 'BIANZHEN')
      hint =
        P.route === 'L'
          ? '长蛇道：窄阵蛇行，鼓点更密，左右快速交替'
          : '蝶翼道：宽阵展翼，鼓点舒缓，间隔更长';
    if (seg.id === 'HEZHEN') return;
    $game.showBanner(seg.drum + ' · ' + seg.name, hint);
  };

  $game.startEndingFx = function startEndingFx() {
    const P = $game.G.P;
    if (P.ending === 'HIGH') {
      $game.showBanner('高姿采青！', '青狮跃起采青 · 队伍合阵 · 金灯彩带');
      for (let i = 0; i < 140; i++) $game.spawnRibbon();
    } else {
      $game.showBanner(
        P.ending === 'LOW_FULL' ? '低姿穿出（低冲击完整版）' : '突围 · 低姿穿出',
        P.ending === 'LOW_FULL'
          ? '青狮低姿穿阵衔青 · 队伍分流 · 鼓钹收束'
          : '合阵未成，青狮突围后低姿穿出',
      );
    }
  };

  $game.finishPerf = function finishPerf() {
    $game.stopScheduler();
    const P = $game.G.P;
    const total = P.stats.perfect + P.stats.good + P.stats.miss;
    P.rate = total ? (P.stats.perfect + P.stats.good) / total : 0;
    const mult = P.route === 'L' ? 1.2 : 1.0;
    const eb = P.ending === 'HIGH' ? 300 : P.ending === 'LOW_FULL' ? 250 : 80;
    P.score = Math.round(P.points * mult + P.holdRatio * 300 + eb);
    let g = P.rate >= 0.9 ? 'S' : P.rate >= 0.75 ? 'A' : P.rate >= 0.55 ? 'B' : 'C';
    if (P.ending === 'LOW_BREAK' && (g === 'S' || g === 'A')) g = 'B';
    P.grade = g;
    $game.setFlow('RESULT');
  };
}

export function initialize() {}
