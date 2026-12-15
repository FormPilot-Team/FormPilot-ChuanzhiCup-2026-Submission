import type { DemoPace } from './demoPacer'

/** 写进跟练记录的「示范等你」统计：放慢了几次、共多少秒、最慢到几倍速 */
export interface RoutinePacingRecord {
  slowdowns: number
  slowedMs: number
  minRate: number
}

export const PACE_LOG_CONFIG = Object.freeze({
  /** 两段放慢之间恢复不到这么久，算同一次 */
  mergeGapMs: 2000,
  /** 两帧之间超过这么久（切后台、暂停）不计入时长 */
  maxStepMs: 500,
})

/**
 * 只记录示范被放慢（DemoPacer 的 waiting 状态）的时间。
 * 计次和评分不读它，它只用于在报告里说明“示范等过你”。
 */
export class PaceLog {
  private slowdowns = 0
  private slowedMs = 0
  private minRate = 1
  private lastAt: number | null = null
  private slowing = false
  private lastSlowAt = -Infinity

  reset(): void {
    this.slowdowns = 0
    this.slowedMs = 0
    this.minRate = 1
    this.lastAt = null
    this.slowing = false
    this.lastSlowAt = -Infinity
  }

  /** 每帧调用；pace 为 undefined 表示这一帧没有在调速（例如暂停或收势） */
  observe(now: number, pace: DemoPace | undefined): void {
    const step = this.lastAt === null ? 0 : now - this.lastAt
    this.lastAt = now
    const waiting = pace?.state === 'waiting'
    if (waiting) {
      if (!this.slowing && now - this.lastSlowAt > PACE_LOG_CONFIG.mergeGapMs) this.slowdowns += 1
      if (this.slowing && step > 0 && step <= PACE_LOG_CONFIG.maxStepMs) this.slowedMs += step
      this.slowing = true
      this.lastSlowAt = now
      this.minRate = Math.min(this.minRate, pace.rate)
    } else {
      this.slowing = false
    }
  }

  /** 从未放慢时返回 undefined，记录里就不写这一项 */
  snapshot(): RoutinePacingRecord | undefined {
    if (!this.slowdowns) return undefined
    return { slowdowns: this.slowdowns, slowedMs: Math.round(this.slowedMs), minRate: Math.round(this.minRate * 100) / 100 }
  }
}
