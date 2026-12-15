import type { FollowAlongMatch } from '../routines/followAlong/matcher'

/**
 * 示范等你：示范视频的倍速跟着用户走。用户落后就放慢等一等，领先就稍微加快。
 * 只读跟练比对器对真实观测帧给出的快慢；比不上、看不清时慢慢回到原速，不凭预测调速。
 * 跟着视频做的人天然会慢半拍，所以目标不是“完全同步”，而是落后在 setpoint 附近的一个区间里。
 * 不改变计次和评分：比对、技术评估仍按视频时间轴进行，倍速只改变视频走多快。
 */
export interface DemoPacerConfig {
  minRate: number
  maxRate: number
  /** 自然跟随的落后量（毫秒，负值为落后） */
  setpointMs: number
  /** setpoint 两侧不调速的区间（毫秒） */
  deadbandMs: number
  /** 比例项：超出区间每 1 秒偏差，倍速立即改变多少 */
  proportional: number
  /** 积分项：超出区间每 1 秒偏差，基础倍速每秒改变多少（让示范的速度跟上用户自己的速度） */
  integral: number
  /** 用户领先时积分打折：重复动作容易被比对成“领先”，加速要比减速谨慎 */
  aheadIntegralFactor: number
  /** 在区间内时，基础倍速每秒向 1 回归的比例 */
  leakPerSecond: number
  /** 倍速每秒最多变化多少，避免忽快忽慢 */
  slewPerSecond: number
  /** 没有可用比对多久后开始（按 leakPerSecond 缓慢）回到原速（毫秒） */
  holdWithoutMatchMs: number
  /** 倍速低于它时显示“示范在等你”，高于 2 − 它时显示“示范加快” */
  waitingBelow: number
}

export const DEMO_PACER_CONFIG: Readonly<DemoPacerConfig> = Object.freeze({
  minRate: 0.5,
  maxRate: 1.2,
  setpointMs: -400,
  deadbandMs: 700,
  proportional: 0.25,
  integral: 0.15,
  aheadIntegralFactor: 0.3,
  leakPerSecond: 0.05,
  slewPerSecond: 0.3,
  holdWithoutMatchMs: 1500,
  waitingBelow: 0.92,
})

export type DemoPaceState = 'steady' | 'waiting' | 'speeding'

export interface DemoPace {
  /** 相对基础倍速的系数，乘到视频 playbackRate 上 */
  rate: number
  state: DemoPaceState
}

export class DemoPacer {
  private rate = 1
  private base = 1
  private error = 0
  private lastAt?: number
  private lastMatchAt?: number

  constructor(private readonly config: Readonly<DemoPacerConfig> = DEMO_PACER_CONFIG) {}

  reset(): void {
    this.rate = 1
    this.base = 1
    this.error = 0
    this.lastAt = undefined
    this.lastMatchAt = undefined
  }

  /** 每次比对后调用；没有新比对时传 undefined，只推进倍速 */
  update(now: number, match?: Pick<FollowAlongMatch, 'status' | 'timingOffsetMs'>): DemoPace {
    const config = this.config
    const dt = this.lastAt === undefined ? 0 : Math.min(0.5, Math.max(0, (now - this.lastAt) / 1000))
    this.lastAt = now
    const usable = match && match.status !== 'insufficient' && match.status !== 'mismatch'
    if (usable) {
      this.lastMatchAt = now
      const error = (match.timingOffsetMs - config.setpointMs) / 1000
      const band = config.deadbandMs / 1000
      this.error = Math.abs(error) <= band ? 0 : error - Math.sign(error) * band
    }
    // 比对不上时不急着恢复原速：用户落后超过比对窗口时，比对器给出的正是“差异过大”
    if (!usable && (this.lastMatchAt === undefined || now - this.lastMatchAt > config.holdWithoutMatchMs)) this.error = 0
    if (this.error === 0) {
      this.base += (1 - this.base) * Math.min(1, config.leakPerSecond * dt)
    } else if (usable) {
      const gain = this.error > 0 ? config.integral * config.aheadIntegralFactor : config.integral
      this.base = clamp(this.base + gain * this.error * dt, config.minRate, config.maxRate)
    }
    const target = clamp(this.base + config.proportional * this.error, config.minRate, config.maxRate)
    const step = config.slewPerSecond * dt
    this.rate = clamp(this.rate + clamp(target - this.rate, -step, step), config.minRate, config.maxRate)
    return this.current()
  }

  current(): DemoPace {
    const state: DemoPaceState = this.rate < this.config.waitingBelow ? 'waiting' : this.rate > 2 - this.config.waitingBelow ? 'speeding' : 'steady'
    return { rate: this.rate, state }
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
