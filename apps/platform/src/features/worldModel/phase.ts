import type { FollowAlongMatch } from '../routines/followAlong/matcher'

/**
 * 用户“做到标准动作的哪一刻”（参考时间轴上的秒数）以及做得多快（参考秒 / 真实秒）。
 * 只吃跟练比对器对真实观测帧给出的结果；比不上或看不清时不更新。
 */
export interface PhaseEstimate {
  /** 用户当前所处的参考时间（秒） */
  phase: number
  /** 用户动作速度：每真实秒推进多少参考秒；1 = 与标准一样快 */
  tempo: number
  /** 最近一次可用比对距今（毫秒） */
  ageMs: number
}

interface Sample { at: number; phase: number }

export const PHASE_TRACKER_CONFIG = Object.freeze({
  windowMs: 3000,
  minSamples: 6,
  minTempo: 0.4,
  maxTempo: 1.6,
  staleMs: 1500,
})

export class PhaseTracker {
  private samples: Sample[] = []

  reset(): void {
    this.samples = []
  }

  /** match 来自 FollowAlongMatcher.evaluate；videoTime 同一时刻的视频秒数 */
  observe(now: number, match: Pick<FollowAlongMatch, 'status' | 'timingOffsetMs' | 'videoTime'>): void {
    if (match.status === 'insufficient' || match.status === 'mismatch') return
    const phase = match.videoTime + match.timingOffsetMs / 1000
    const last = this.samples.at(-1)
    // 跳转、换章节：相位突变超过 3 秒，重新估计
    if (last && Math.abs(phase - last.phase) > 3 + (now - last.at) / 1000 * PHASE_TRACKER_CONFIG.maxTempo) this.samples = []
    this.samples.push({ at: now, phase })
    while (this.samples.length && now - this.samples[0].at > PHASE_TRACKER_CONFIG.windowMs) this.samples.shift()
  }

  /** fallbackTempo：样本不够时用的速度（通常是视频当前倍速） */
  estimate(now: number, fallbackTempo = 1): PhaseEstimate | null {
    const last = this.samples.at(-1)
    if (!last) return null
    const ageMs = now - last.at
    if (ageMs > PHASE_TRACKER_CONFIG.staleMs) return null
    let tempo = fallbackTempo
    if (this.samples.length >= PHASE_TRACKER_CONFIG.minSamples) {
      const n = this.samples.length
      const meanT = this.samples.reduce((sum, sample) => sum + sample.at, 0) / n
      const meanP = this.samples.reduce((sum, sample) => sum + sample.phase, 0) / n
      let sxy = 0
      let sxx = 0
      for (const sample of this.samples) {
        sxy += (sample.at - meanT) * (sample.phase - meanP)
        sxx += (sample.at - meanT) ** 2
      }
      if (sxx > 0) tempo = (sxy / sxx) * 1000
    }
    tempo = Math.min(PHASE_TRACKER_CONFIG.maxTempo, Math.max(PHASE_TRACKER_CONFIG.minTempo, tempo))
    return { phase: last.phase + tempo * ageMs / 1000, tempo, ageMs }
  }
}
