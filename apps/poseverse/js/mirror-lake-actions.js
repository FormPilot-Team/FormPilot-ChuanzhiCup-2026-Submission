// 镜像湖动作语义：侧屈 / 抬臂 / 转体 / 自然站立
// 所有空间阈值均以躯干长度归一化，不受画布尺寸、身高和站位距离影响。
// 每个动作使用五阶段状态机，避免单帧越过阈值就误触发。
import { LM } from './config.js';

// 动作语义键。游戏层只消费这些事件，不直接读关键点。
export const MIRROR_ACTIONS = Object.freeze({
  BEND_LEFT: 'bendLeft',
  BEND_RIGHT: 'bendRight',
  RAISE_LEFT: 'raiseLeft',
  RAISE_RIGHT: 'raiseRight',
  RAISE_BOTH: 'raiseBoth',
  ROTATE_LEFT: 'rotateLeft',
  ROTATE_RIGHT: 'rotateRight',
  NEUTRAL_HOLD: 'neutralHold',
});

// 动作中文名，用于 HUD 与 Agent 提示。
export const ACTION_LABELS = Object.freeze({
  bendLeft: '向左侧屈',
  bendRight: '向右侧屈',
  raiseLeft: '左臂抬起',
  raiseRight: '右臂抬起',
  raiseBoth: '双臂抬起',
  rotateLeft: '向左转体',
  rotateRight: '向右转体',
  neutralHold: '回到自然站立',
});

// 阈值基线。Agent 只按比例缩放这些值，不改变动作定义本身。
export const MIRROR_THRESHOLDS = Object.freeze({
  // 侧屈：肩部中心相对髋部中心的横向偏移 / 躯干长度
  bendEnter: 0.13,
  bendExit: 0.07,
  // 抬臂：手腕高于同侧肩部的距离 / 躯干长度
  raiseEnter: 0.10,
  raiseExit: 0.02,
  // 转体：左右肩深度差 / 肩宽
  rotateEnter: 0.30,
  rotateExit: 0.15,
  // 自然站立的容许范围
  neutralBend: 0.07,
  neutralRaise: 0.02,
  neutralRotate: 0.15,
  // 保持时间与回正时间
  holdMs: 600,
  neutralHoldMs: 400,
  // 关键点置信度门槛
  minVisibility: 0.6,
  // 动作从开始到到位的最长时间，超时视为未完成
  onsetTimeoutMs: 4000,
});

const PHASE = Object.freeze({
  IDLE: 'idle',           // 等待动作
  ONSET: 'onset',         // 动作开始，尚未到位
  IN_RANGE: 'inRange',    // 已达到目标范围
  HOLDING: 'holding',     // 稳定保持中
  RETURNING: 'returning', // 达标后等待回到自然站立
});

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function visible(point, min) {
  return !!point && (point.vis == null || point.vis >= min);
}

/**
 * 单个动作的五阶段状态机。
 * 进入与退出阈值分离形成迟滞；必须回到自然站立后才能开始下一次计数。
 */
class GestureTracker {
  constructor(key) {
    this.key = key;
    this.phase = PHASE.IDLE;
    this.enteredAt = 0;
    this.onsetAt = 0;
    this.holdProgress = 0;   // 0~1，供 HUD 显示保持进度
    this.peakMagnitude = 0;  // 本次动作达到的最大幅度（归一化）
  }

  reset() {
    this.phase = PHASE.IDLE;
    this.enteredAt = 0;
    this.onsetAt = 0;
    this.holdProgress = 0;
    this.peakMagnitude = 0;
  }

  /**
   * @param {number} magnitude 当前动作幅度（归一化，已取绝对值）
   * @param {boolean} neutral 当前是否处于自然站立
   * @param {object} params { enter, exit, holdMs, onsetTimeoutMs }
   * @param {number} now 毫秒时间戳
   * @returns {object|null} 完成一次动作时返回 { key, holdMs, peakMagnitude }
   */
  update(magnitude, neutral, params, now) {
    const { enter, exit, holdMs, onsetTimeoutMs } = params;

    switch (this.phase) {
      case PHASE.IDLE: {
        // 从自然站立开始出现幅度，进入"动作开始"
        if (magnitude > exit) {
          this.phase = PHASE.ONSET;
          this.onsetAt = now;
          this.peakMagnitude = magnitude;
        }
        break;
      }

      case PHASE.ONSET: {
        this.peakMagnitude = Math.max(this.peakMagnitude, magnitude);
        if (magnitude >= enter) {
          this.phase = PHASE.IN_RANGE;
          this.enteredAt = now;
        } else if (magnitude <= exit * 0.5) {
          // 动作收回，未达标
          this.reset();
        } else if (now - this.onsetAt > onsetTimeoutMs) {
          // 长时间停在中间幅度，判为未完成
          this.reset();
        }
        break;
      }

      case PHASE.IN_RANGE: {
        this.peakMagnitude = Math.max(this.peakMagnitude, magnitude);
        if (magnitude < exit) {
          // 掉出目标范围，退回动作开始阶段
          this.phase = PHASE.ONSET;
          this.holdProgress = 0;
          break;
        }
        this.phase = PHASE.HOLDING;
        break;
      }

      case PHASE.HOLDING: {
        this.peakMagnitude = Math.max(this.peakMagnitude, magnitude);
        if (magnitude < exit) {
          this.phase = PHASE.ONSET;
          this.holdProgress = 0;
          break;
        }
        const held = now - this.enteredAt;
        this.holdProgress = clamp01(held / Math.max(1, holdMs));
        if (held >= holdMs) {
          this.phase = PHASE.RETURNING;
          this.holdProgress = 1;
          return { key: this.key, holdMs: held, peakMagnitude: this.peakMagnitude };
        }
        break;
      }

      case PHASE.RETURNING: {
        // 已计数，等待回到自然站立后才允许下一次
        if (neutral) this.reset();
        break;
      }

      default:
        break;
    }
    return null;
  }
}

/**
 * 镜像湖动作识别器。
 * 输入：getFrame() 的画布坐标帧 + getWorld() 的世界关键点（可选，用于转体方向）。
 * 输出：动作事件、当前幅度、数据有效性统计。
 */
export class MirrorLakeDetector {
  constructor(thresholds = MIRROR_THRESHOLDS) {
    this.base = { ...thresholds };
    this.scale = { bend: 1, raise: 1, rotate: 1, hold: 1 };
    this.trackers = new Map();
    for (const key of Object.values(MIRROR_ACTIONS)) {
      if (key === MIRROR_ACTIONS.NEUTRAL_HOLD) continue;
      this.trackers.set(key, new GestureTracker(key));
    }
    this.metrics = {
      lateral: 0,       // 负=向左，正=向右
      raiseLeft: 0,
      raiseRight: 0,
      rotation: 0,      // 正=向左转，负=向右转
      neutral: false,
      rotationAvailable: false,
    };
    this.dataFrames = 0;
    this.validFrames = 0;
    this.neutralSince = 0;
    this.lastEvents = [];
  }

  /**
   * Agent 按比例缩放阈值。ratio < 1 表示降低难度。
   */
  setDifficulty({ amplitude = 1, hold = 1 } = {}) {
    const a = Math.max(0.5, Math.min(1.4, amplitude));
    this.scale.bend = a;
    this.scale.raise = a;
    this.scale.rotate = a;
    this.scale.hold = Math.max(0.5, Math.min(2, hold));
  }

  /** 每个动作当前生效的阈值参数 */
  paramsFor(key) {
    const b = this.base;
    const holdMs = b.holdMs * this.scale.hold;
    if (key === MIRROR_ACTIONS.BEND_LEFT || key === MIRROR_ACTIONS.BEND_RIGHT) {
      return { enter: b.bendEnter * this.scale.bend, exit: b.bendExit * this.scale.bend, holdMs, onsetTimeoutMs: b.onsetTimeoutMs };
    }
    if (key === MIRROR_ACTIONS.ROTATE_LEFT || key === MIRROR_ACTIONS.ROTATE_RIGHT) {
      return { enter: b.rotateEnter * this.scale.rotate, exit: b.rotateExit * this.scale.rotate, holdMs, onsetTimeoutMs: b.onsetTimeoutMs };
    }
    return { enter: b.raiseEnter * this.scale.raise, exit: b.raiseExit * this.scale.raise, holdMs, onsetTimeoutMs: b.onsetTimeoutMs };
  }

  reset() {
    this.trackers.forEach((t) => t.reset());
    this.dataFrames = 0;
    this.validFrames = 0;
    this.neutralSince = 0;
    this.lastEvents = [];
  }

  /** 识别中断时清空进行中的动作，避免恢复后立刻误判 */
  clearTracking() {
    this.trackers.forEach((t) => t.reset());
    this.neutralSince = 0;
  }

  /**
   * 每帧更新。
   * @returns {{events: string[], metrics: object, valid: boolean}}
   */
  update(frame, world = null, now = performance.now()) {
    this.dataFrames += 1;
    this.lastEvents = [];

    const minVis = this.base.minVisibility;
    const ok = frame && frame.detected
      && visible(frame.shoulderMid, minVis) && visible(frame.hipMid, minVis)
      && visible(frame.ls, minVis) && visible(frame.rs, minVis);

    if (!ok) {
      this.clearTracking();
      this.metrics.neutral = false;
      return { events: [], metrics: this.metrics, valid: false };
    }

    this.validFrames += 1;

    // 躯干长度作为归一化基准，避免受站位距离影响
    const torso = Math.max(1e-3, Math.abs(frame.shoulderMid.y - frame.hipMid.y));

    // 侧屈：肩中心相对髋中心的横向偏移。画面已镜像，负值 = 用户自身左侧。
    const lateral = (frame.shoulderMid.x - frame.hipMid.x) / torso;

    // 抬臂：手腕高于同侧肩部的距离（画布 y 向下，故用 shoulder.y - wrist.y）
    const raiseLeft = visible(frame.lw, minVis) && visible(frame.ls, minVis)
      ? (frame.ls.y - frame.lw.y) / torso : 0;
    const raiseRight = visible(frame.rw, minVis) && visible(frame.rs, minVis)
      ? (frame.rs.y - frame.rw.y) / torso : 0;

    // 转体：优先用世界关键点的肩部深度差；不可用时该动作自动降级（幅度恒为 0）
    const rotation = this._rotationSignal(world, minVis);
    const rotationAvailable = rotation !== null;
    const rot = rotation ?? 0;

    const b = this.base;
    const neutral = Math.abs(lateral) < b.neutralBend * this.scale.bend
      && raiseLeft < b.neutralRaise * this.scale.raise
      && raiseRight < b.neutralRaise * this.scale.raise
      && Math.abs(rot) < b.neutralRotate * this.scale.rotate;

    if (neutral) {
      if (!this.neutralSince) this.neutralSince = now;
    } else {
      this.neutralSince = 0;
    }

    this.metrics = { lateral, raiseLeft, raiseRight, rotation: rot, neutral, rotationAvailable };

    // 逐动作推进状态机。左右为互斥方向，只把对应符号的幅度喂给各自的追踪器。
    const events = [];
    const feed = (key, magnitude) => {
      const tracker = this.trackers.get(key);
      if (!tracker) return;
      const done = tracker.update(Math.max(0, magnitude), neutral, this.paramsFor(key), now);
      if (done) events.push(done.key);
    };

    feed(MIRROR_ACTIONS.BEND_LEFT, lateral < 0 ? -lateral : 0);
    feed(MIRROR_ACTIONS.BEND_RIGHT, lateral > 0 ? lateral : 0);
    feed(MIRROR_ACTIONS.RAISE_LEFT, raiseLeft);
    feed(MIRROR_ACTIONS.RAISE_RIGHT, raiseRight);
    feed(MIRROR_ACTIONS.RAISE_BOTH, Math.min(raiseLeft, raiseRight));
    if (rotationAvailable) {
      feed(MIRROR_ACTIONS.ROTATE_LEFT, rot > 0 ? rot : 0);
      feed(MIRROR_ACTIONS.ROTATE_RIGHT, rot < 0 ? -rot : 0);
    }

    // 自然站立保持是一个独立事件，不占用状态机
    if (neutral && this.neutralSince && now - this.neutralSince >= b.neutralHoldMs * this.scale.hold) {
      events.push(MIRROR_ACTIONS.NEUTRAL_HOLD);
      this.neutralSince = now;
    }

    this.lastEvents = events;
    return { events, metrics: this.metrics, valid: true };
  }

  /**
   * 转体信号：左右肩深度差 / 肩宽。
   * 正值 = 左肩更远（身体转向自身左侧），负值 = 转向右侧。
   * 世界关键点不可用时返回 null，由上层触发降级方案。
   */
  _rotationSignal(world, minVis) {
    if (!world || !world.length) return null;
    const l = world[LM.LEFT_SHOULDER];
    const r = world[LM.RIGHT_SHOULDER];
    if (!l || !r) return null;
    if ((l.visibility ?? 1) < minVis || (r.visibility ?? 1) < minVis) return null;
    const width = Math.hypot(l.x - r.x, l.y - r.y, l.z - r.z);
    if (!(width > 1e-3)) return null;
    return (l.z - r.z) / width;
  }

  /** 当前动作的保持进度，供 HUD 显示环形进度 */
  holdProgress(key) {
    return this.trackers.get(key)?.holdProgress ?? 0;
  }

  /** 数据有效率，用于结算的「数据有效性」指标 */
  validRatio() {
    if (!this.dataFrames) return 0;
    return this.validFrames / this.dataFrames;
  }
}
