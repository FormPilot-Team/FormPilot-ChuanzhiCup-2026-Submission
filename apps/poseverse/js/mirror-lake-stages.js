// 镜像湖关卡导演：五个阶段的状态机、目标判定、Agent动态调节、可解释提示
import { MIRROR_ACTIONS } from './mirror-lake-actions.js';

// 阶段 key
export const STAGES = Object.freeze({
  WIND:     'windCorridor',
  VINE:     'vineGarden',
  BRIDGE:   'mirrorBridge',
  STONES:   'stoneArray',
  GUARDIAN: 'guardianBattle',
});

const STAGE_ORDER = [STAGES.WIND, STAGES.VINE, STAGES.BRIDGE, STAGES.STONES, STAGES.GUARDIAN];

const STAGE_META = {
  [STAGES.WIND]:     { label: '风之回廊', hint: '左右侧屈引导风流', timeSec: 60  },
  [STAGES.VINE]:     { label: '藤蔓庭院', hint: '抬臂唤醒花朵',     timeSec: 60  },
  [STAGES.BRIDGE]:   { label: '错位镜桥', hint: '左右动作拼合断桥', timeSec: 90  },
  [STAGES.STONES]:   { label: '回声石阵', hint: '转体调整镜石方向', timeSec: 60  },
  [STAGES.GUARDIAN]: { label: '湖心守护战', hint: '按提示完成组合动作', timeSec: 90 },
};

// 动作文字映射（用于屏幕提示）
const ACTION_TEXT = {
  [MIRROR_ACTIONS.BEND_LEFT]:   '向左侧屈',
  [MIRROR_ACTIONS.BEND_RIGHT]:  '向右侧屈',
  [MIRROR_ACTIONS.RAISE_LEFT]:  '左臂抬起',
  [MIRROR_ACTIONS.RAISE_RIGHT]: '右臂抬起',
  [MIRROR_ACTIONS.RAISE_BOTH]:  '双臂抬起',
  [MIRROR_ACTIONS.ROTATE_LEFT]: '向左转体',
  [MIRROR_ACTIONS.ROTATE_RIGHT]:'向右转体',
  [MIRROR_ACTIONS.NEUTRAL_HOLD]:'回到自然站立',
};

/**
 * 镜像湖关卡导演。
 * 外部只需每帧调用 update(events, metrics, dt)，读取 state 并响应 worldEvents。
 */
export class MirrorLakeDirector {
  constructor(totalSec = 360) {
    this.totalSec = totalSec;
    this.elapsed = 0;
    this.stageIndex = 0;
    this.stageElapsed = 0;
    this.done = false;

    // 当前阶段状态
    this.stage = this._makeStageState(STAGE_ORDER[0]);

    // 全局成绩追踪
    this.score = {
      stagesDone: 0,           // 0~5
      totalGoals: 0,
      goalsHit: 0,
      leftHits: 0,
      rightHits: 0,
      neutralHolds: 0,
      stabilityFrames: 0,
      totalFrames: 0,
      agentAdjustCount: 0,
    };

    // 当前 Agent 调整参数，传给 MirrorLakeDetector.setDifficulty()
    this.difficulty = { amplitude: 1.0, hold: 1.0 };

    // 当前帧要发往 3D 场景的世界事件列表（调用方每帧读完后自行清空）
    this.worldEvents = [];

    // 当前帧要显示在 HUD 上的 Agent 提示文字（空串=不显示）
    this.agentHint = '';

    // 本阶段连续失败次数
    this._consecutiveFails = 0;
    // 左右分别的失败次数（用于左右差异判断）
    this._leftFails = 0;
    this._rightFails = 0;
    // 识别质量下降帧数
    this._lowQualityFrames = 0;
  }

  get currentStage() { return STAGE_ORDER[this.stageIndex]; }
  get stageMeta()    { return STAGE_META[this.currentStage]; }

  // ── 主更新 ──────────────────────────────────────────────────────────────────
  /**
   * @param {string[]} events   本帧 MirrorLakeDetector 输出的动作事件
   * @param {object}   metrics  { neutral, raiseLeft, raiseRight, lateral, rotation }
   * @param {boolean}  valid    本帧识别是否有效
   * @param {number}   dt       帧时间（秒）
   */
  update(events, metrics, valid, dt) {
    if (this.done) return;
    this.elapsed += dt;
    this.stageElapsed += dt;
    this.agentHint = '';
    this.worldEvents = [];

    // 识别质量统计
    this.score.totalFrames += 1;
    if (valid) {
      this.score.stabilityFrames += 1;
      this._lowQualityFrames = Math.max(0, this._lowQualityFrames - 1);
    } else {
      this._lowQualityFrames += 1;
      if (this._lowQualityFrames === 60) {          // 持续 1 秒识别失效
        this.agentHint = '动作识别不稳定，已暂停计时。';
        this.worldEvents.push({ type: 'trackingLost' });
      }
      return;                                       // 识别无效时不推进关卡
    }
    if (metrics?.neutral) this.score.neutralHolds += dt;

    switch (this.currentStage) {
      case STAGES.WIND:     this._updateWind(events, metrics, dt);     break;
      case STAGES.VINE:     this._updateVine(events, metrics, dt);     break;
      case STAGES.BRIDGE:   this._updateBridge(events, metrics, dt);   break;
      case STAGES.STONES:   this._updateStones(events, metrics, dt);   break;
      case STAGES.GUARDIAN: this._updateGuardian(events, metrics, dt); break;
    }

    // 超时也推进（标记本阶段未完成）
    const timeLimitSec = STAGE_META[this.currentStage].timeSec * 1.6;
    if (this.stageElapsed >= timeLimitSec) this._advanceStage(false);
  }

  // ── 风之回廊 ────────────────────────────────────────────────────────────────
  _updateWind(events, metrics, dt) {
    const st = this.stage;
    st.elapsed += dt;

    // 三轮：LEFT → RIGHT → ALTERNATE
    const rounds = ['left', 'right', 'alt'];
    if (st.round >= rounds.length) { this._advanceStage(true); return; }

    const round = rounds[st.round];
    const needed = round === 'alt'
      ? [MIRROR_ACTIONS.BEND_LEFT, MIRROR_ACTIONS.BEND_RIGHT]
      : round === 'left'
        ? [MIRROR_ACTIONS.BEND_LEFT]
        : [MIRROR_ACTIONS.BEND_RIGHT];

    for (const action of needed) {
      if (events.includes(action) && !st.roundHits.has(action)) {
        st.roundHits.add(action);
        this.score.goalsHit += 1;
        if (action === MIRROR_ACTIONS.BEND_LEFT)  this.score.leftHits  += 1;
        if (action === MIRROR_ACTIONS.BEND_RIGHT) this.score.rightHits += 1;
        this.worldEvents.push({ type: 'windFlow', side: action === MIRROR_ACTIONS.BEND_LEFT ? 'left' : 'right' });
      }
    }

    const roundDone = needed.every((a) => st.roundHits.has(a));
    if (roundDone) {
      st.round += 1;
      st.roundHits = new Set();
      st.roundFailCount = 0;
      this._consecutiveFails = 0;
      this.worldEvents.push({ type: 'windRoundComplete', round: st.round });
      if (st.round >= rounds.length) {
        this.worldEvents.push({ type: 'windComplete' });
        this._advanceStage(true);
      }
      return;
    }

    // 超时判定失败
    const roundTimeout = 18 * this.difficulty.hold;
    if (st.elapsed - (st.roundStartAt || 0) > roundTimeout) {
      st.roundFailCount = (st.roundFailCount || 0) + 1;
      this._consecutiveFails += 1;
      this._applyFailAdjust('wind', round);
      st.roundHits = new Set();
      st.roundStartAt = st.elapsed;
      st.round = Math.min(st.round, rounds.length - 1); // 不降级轮次，但调节难度
    }
  }

  // ── 藤蔓庭院 ────────────────────────────────────────────────────────────────
  _updateVine(events, metrics, dt) {
    const st = this.stage;
    // 三朵花：月光花(raiseLeft)、晨曦花(raiseRight)、镜心花(raiseBoth)
    const flowers = [
      { key: 'moonflower',  action: MIRROR_ACTIONS.RAISE_LEFT  },
      { key: 'dawnflower',  action: MIRROR_ACTIONS.RAISE_RIGHT },
      { key: 'mirrorflower',action: MIRROR_ACTIONS.RAISE_BOTH  },
    ];
    for (const f of flowers) {
      if (!st.flowers[f.key] && events.includes(f.action)) {
        st.flowers[f.key] = true;
        this.score.goalsHit += 1;
        if (f.action === MIRROR_ACTIONS.RAISE_LEFT)  this.score.leftHits  += 1;
        if (f.action === MIRROR_ACTIONS.RAISE_RIGHT) this.score.rightHits += 1;
        this.worldEvents.push({ type: 'vineAwaken', flower: f.key });
      }
    }
    const allDone = flowers.every((f) => st.flowers[f.key]);
    if (allDone) {
      this.worldEvents.push({ type: 'vineComplete' });
      this._advanceStage(true);
    }
  }

  // ── 错位镜桥 ────────────────────────────────────────────────────────────────
  _updateBridge(events, metrics, dt) {
    const st = this.stage;
    // 三轮：calibrate / mirror / free
    const phases = ['calibrate', 'mirror', 'free'];
    if (st.phase >= phases.length) { this._advanceStage(true); return; }

    const phase = phases[st.phase];
    const need = phase === 'calibrate' ? ['left', 'right']
               : phase === 'mirror'    ? st.mirrorSequence
               : ['left', 'right'];

    for (const side of need) {
      const action = side === 'left' ? MIRROR_ACTIONS.BEND_LEFT : MIRROR_ACTIONS.BEND_RIGHT;
      if (events.includes(action) && !st.phaseHits.has(side)) {
        st.phaseHits.add(side);
        this.score.goalsHit += 1;
        if (side === 'left') this.score.leftHits += 1; else this.score.rightHits += 1;
        // 向 3D 场景发送桥梁移动事件
        this.worldEvents.push({ type: 'bridgeMove', side, progress: st.phaseHits.size / need.length });
      }
    }

    const phaseDone = need.every((s) => st.phaseHits.has(s));
    if (phaseDone) {
      st.phase += 1;
      st.phaseHits = new Set();
      this._consecutiveFails = 0;
      this.worldEvents.push({ type: 'bridgePhaseComplete', phase: st.phase });
      if (st.phase >= phases.length) {
        this.worldEvents.push({ type: 'bridgeComplete' });
        this._advanceStage(true);
      }
    }

    // 左右差异检测
    if (st.phaseHits.has('left') && !st.phaseHits.has('right')) {
      const deficit = metrics?.lateral < 0 ? 0 : Math.abs(metrics?.lateral ?? 0);
      if (deficit < 0.04 && st.rightWarnCooldown <= 0) {
        this.agentHint = '右侧镜桥移动得稍慢，下一轮已延长响应时间。';
        this._rightFails += 1;
        st.rightWarnCooldown = 8;
        if (this._rightFails >= 2) this.difficulty.hold = Math.min(2.0, this.difficulty.hold + 0.2);
      }
    }
    st.rightWarnCooldown = Math.max(0, (st.rightWarnCooldown || 0) - dt);
  }

  // ── 回声石阵 ────────────────────────────────────────────────────────────────
  _updateStones(events, metrics, dt) {
    const st = this.stage;
    if (st.stonesDone >= 3) { this._advanceStage(true); return; }

    const stone = st.stones[st.stonesDone];
    const needed = stone.dir === 'left' ? MIRROR_ACTIONS.ROTATE_LEFT : MIRROR_ACTIONS.ROTATE_RIGHT;
    const fallback = stone.dir === 'left' ? MIRROR_ACTIONS.BEND_LEFT : MIRROR_ACTIONS.BEND_RIGHT;

    // 当转体识别不可用时自动降级为侧屈
    const acceptAction = metrics?.rotationAvailable === false ? fallback : needed;
    if (!metrics?.rotationAvailable && !st.rotateFallbackNotified) {
      this.agentHint = '已切换为手臂控制模式。';
      st.rotateFallbackNotified = true;
    }

    if (events.includes(acceptAction)) {
      stone.done = true;
      st.stonesDone += 1;
      this.score.goalsHit += 1;
      this.worldEvents.push({ type: 'stoneAligned', stoneIndex: st.stonesDone - 1 });
      this._consecutiveFails = 0;
      if (st.stonesDone >= 3) {
        this.worldEvents.push({ type: 'stonesComplete' });
        this._advanceStage(true);
      }
    }
  }

  // ── 湖心守护战 ──────────────────────────────────────────────────────────────
  _updateGuardian(events, metrics, dt) {
    const st = this.stage;
    if (st.waveDone >= st.totalWaves) {
      this.worldEvents.push({ type: 'guardianMerged' });
      this._advanceStage(true);
      return;
    }

    const wave = st.waves[st.waveDone];
    if (!wave) { this._advanceStage(true); return; }

    // 波纹超时
    wave.timeLeft -= dt;
    if (wave.timeLeft <= 0) {
      st.waveDone += 1;
      this._consecutiveFails += 1;
      this._applyFailAdjust('guardian', null);
      this.worldEvents.push({ type: 'waveTimeout', waveIndex: st.waveDone });
      return;
    }

    // 检查是否完成本波所有动作
    for (const action of wave.actions) {
      if (events.includes(action) && !wave.completed.has(action)) {
        wave.completed.add(action);
        this.score.goalsHit += 1;
        this.worldEvents.push({ type: 'waveActionHit', action });
      }
    }

    const waveDone = wave.actions.every((a) => wave.completed.has(a));
    if (waveDone) {
      st.waveDone += 1;
      this._consecutiveFails = 0;
      this.worldEvents.push({ type: 'waveComplete', waveIndex: st.waveDone });
    }
  }

  // ── Agent 降级调节 ───────────────────────────────────────────────────────────
  _applyFailAdjust(stageKey, context) {
    this.score.agentAdjustCount += 1;
    if (this._consecutiveFails >= 3) {
      this.difficulty.amplitude = Math.max(0.55, this.difficulty.amplitude - 0.15);
      this.difficulty.hold = Math.max(0.5, this.difficulty.hold - 0.1);
      this.agentHint = '连续三次未完成，动作幅度要求已降低。';

      // 守护战简化：把本波剩余动作减少到 1 个
      if (stageKey === 'guardian') {
        const wave = this.stage.waves?.[this.stage.waveDone];
        if (wave && wave.actions.length > 1) {
          wave.actions = [wave.actions[0]];
          this.agentHint = '连续三次未完成，本波已简化为单个动作。';
        }
      }
    } else if (this._consecutiveFails >= 2) {
      this.difficulty.amplitude = Math.max(0.6, this.difficulty.amplitude - 0.1);
      this.agentHint = '连续两次未完成，判定窗口已延长。';
    }
  }

  // ── 阶段推进 ────────────────────────────────────────────────────────────────
  _advanceStage(success) {
    if (success) this.score.stagesDone += 1;
    this.stageIndex += 1;
    this.stageElapsed = 0;
    this._consecutiveFails = 0;
    this._leftFails = 0;
    this._rightFails = 0;

    if (this.stageIndex >= STAGE_ORDER.length) {
      this.done = true;
      this.worldEvents.push({ type: 'allComplete' });
      return;
    }

    const next = STAGE_ORDER[this.stageIndex];
    this.stage = this._makeStageState(next);
    this.score.totalGoals += this._goalsForStage(next);
    this.worldEvents.push({ type: 'stageChange', stage: next });
  }

  _goalsForStage(key) {
    if (key === STAGES.WIND)     return 3;  // 3 轮
    if (key === STAGES.VINE)     return 3;  // 3 朵花
    if (key === STAGES.BRIDGE)   return 6;  // 3 阶段 × 2 动作
    if (key === STAGES.STONES)   return 3;  // 3 块石
    if (key === STAGES.GUARDIAN) return 5;  // 5 波
    return 1;
  }

  _makeStageState(key) {
    const base = { elapsed: 0 };
    if (key === STAGES.WIND) {
      return { ...base, round: 0, roundHits: new Set(), roundFailCount: 0, roundStartAt: 0 };
    }
    if (key === STAGES.VINE) {
      return { ...base, flowers: { moonflower: false, dawnflower: false, mirrorflower: false } };
    }
    if (key === STAGES.BRIDGE) {
      const seq = Math.random() < 0.5 ? ['left', 'right'] : ['right', 'left'];
      return { ...base, phase: 0, phaseHits: new Set(), mirrorSequence: seq, rightWarnCooldown: 0 };
    }
    if (key === STAGES.STONES) {
      const dirs = ['left', 'right', 'left'];  // 简单固定序列，也可随机
      return {
        ...base,
        stonesDone: 0,
        stones: dirs.map((dir) => ({ dir, done: false })),
        rotateFallbackNotified: false,
      };
    }
    if (key === STAGES.GUARDIAN) {
      const allActions = [
        MIRROR_ACTIONS.BEND_LEFT, MIRROR_ACTIONS.BEND_RIGHT,
        MIRROR_ACTIONS.RAISE_LEFT, MIRROR_ACTIONS.RAISE_RIGHT, MIRROR_ACTIONS.RAISE_BOTH,
        MIRROR_ACTIONS.NEUTRAL_HOLD,
      ];
      const waves = Array.from({ length: 5 }, (_, i) => {
        const count = i < 2 ? 1 : i < 4 ? 2 : 2;
        const actions = [];
        const pool = [...allActions];
        for (let j = 0; j < count; j++) {
          const idx = Math.floor(Math.random() * pool.length);
          actions.push(pool.splice(idx, 1)[0]);
        }
        return { actions, completed: new Set(), timeLeft: 12 };
      });
      return { ...base, waveDone: 0, totalWaves: waves.length, waves };
    }
    return base;
  }

  // ── 外部读取接口 ─────────────────────────────────────────────────────────────

  /** 当前阶段信息，供 HUD 显示 */
  stageInfo() {
    const key = this.currentStage;
    return {
      key,
      label: STAGE_META[key].label,
      hint:  STAGE_META[key].hint,
      index: this.stageIndex,
      total: STAGE_ORDER.length,
    };
  }

  /** 本轮要完成的动作文字（供 HUD 提示框） */
  currentPrompt() {
    const st = this.stage;
    const key = this.currentStage;
    if (key === STAGES.WIND) {
      const rounds = ['left','right','alt'];
      const r = rounds[st.round] ?? 'left';
      if (r === 'alt') return '左侧屈 → 右侧屈（交替）';
      return r === 'left' ? '向左侧屈' : '向右侧屈';
    }
    if (key === STAGES.VINE) {
      if (!st.flowers.moonflower)  return '左臂抬起（唤醒月光花）';
      if (!st.flowers.dawnflower)  return '右臂抬起（唤醒晨曦花）';
      if (!st.flowers.mirrorflower) return '双臂抬起（唤醒镜心花）';
      return '花朵全部唤醒！';
    }
    if (key === STAGES.BRIDGE) {
      const phases = ['单向校准','镜像跟随','自由拼合'];
      return phases[st.phase] ?? '镜桥修复中';
    }
    if (key === STAGES.STONES) {
      const s = st.stones?.[st.stonesDone];
      if (!s) return '镜石全部对齐！';
      return s.dir === 'left' ? '向左转体（调整镜石）' : '向右转体（调整镜石）';
    }
    if (key === STAGES.GUARDIAN) {
      const wave = st.waves?.[st.waveDone];
      if (!wave) return '守护灵即将合并…';
      const pending = wave.actions.filter((a) => !wave.completed.has(a));
      return pending.map((a) => ACTION_TEXT[a] ?? a).join('  →  ');
    }
    return '';
  }

  /** 生成结算数据 */
  buildReport() {
    const s = this.score;
    const completionPct = s.totalGoals > 0
      ? Math.min(100, Math.round(s.goalsHit / s.totalGoals * 100)) : 0;
    const stabilityPct  = s.totalFrames > 0
      ? Math.min(100, Math.round(s.stabilityFrames / s.totalFrames * 100)) : 0;
    const total = s.leftHits + s.rightHits || 1;
    const syncPct = 100 - Math.min(100, Math.round(Math.abs(s.leftHits - s.rightHits) / total * 100));
    const agentScore = Math.max(0, 100 - s.agentAdjustCount * 8);
    const dataScore  = Math.min(100, Math.round(stabilityPct));

    const final = Math.round(
      completionPct * 0.35 + stabilityPct * 0.25 + syncPct * 0.20 + agentScore * 0.10 + dataScore * 0.10
    );

    return {
      title: '奇幻闯关：镜像湖',
      subtitle: '镜湖修复表现',
      theme: 'fantasy',
      badge: '镜湖修复者',
      score: final,
      durationSec: Math.round(this.elapsed),
      stagesDone: s.stagesDone,
      agentAdjustCount: s.agentAdjustCount,
      metrics: [
        { label: '关卡完成度', value: `${completionPct}%`, pct: completionPct },
        { label: '动作稳定性', value: `${stabilityPct}%`, pct: stabilityPct },
        { label: '左右协同度', value: `${syncPct}%`,      pct: syncPct      },
        { label: '节奏连续性', value: `${agentScore}%`,   pct: agentScore   },
        { label: '数据有效性', value: `${dataScore}%`,    pct: dataScore    },
      ],
      advice: _buildAdvice(s, completionPct, syncPct),
    };
  }
}

function _buildAdvice(s, completion, sync) {
  const lines = [];
  if (completion < 60) lines.push('本次修复了部分区域，下次可以从风之回廊开始慢慢延伸。');
  else if (completion >= 90) lines.push('镜像湖已基本修复，湖心倒影已经清晰可见！');
  else lines.push('主要机关已通过，继续探索可以让更多区域重现光彩。');

  if (sync < 60) lines.push('左右协同还有提升空间，不需要追求完全对称，舒适完成即可。');
  else if (sync >= 85) lines.push('左右动作配合得很流畅，镜桥修复得非常稳定。');

  if (s.agentAdjustCount > 2) lines.push('本次 Agent 进行了多次调节，下次可以先做几组热身再进入体感模式。');
  return lines;
}
