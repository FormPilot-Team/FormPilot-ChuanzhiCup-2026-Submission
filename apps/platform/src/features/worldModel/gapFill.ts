import type { PoseLandmark } from '../pose/types'
import { forecastAt, MotionForecaster, type Forecast, type ForecasterWeights } from './forecaster'

/**
 * 世界模型 v2 · 短遮挡补帧：某个点短暂看不清（被手挡住、出画一瞬、识别丢一两帧），
 * 用它最后一次看清时做的预测补上，最多补 maxGapMs；更久就不补，交给原来的“看不清”处理。
 *
 * 只用于画面表现（身影、游戏光标等）。补出来的点不进入计次、评分、比对记录和技术评估：
 * 调用方必须只把它用在显示上，计次与评分继续读真实观测帧。
 */
export const GAP_FILL_CONFIG = Object.freeze({
  /** 最长补多久（毫秒） */
  maxGapMs: 300,
  /** 低于它算看不清 */
  minVisibility: 0.5,
  /** 补出来的点写入的可见度：高于显示门槛、低于真实观测，方便调用方区分 */
  filledVisibility: 0.55,
})

export interface GapFillResult {
  /** 补过的关键点（未补的点原样）；整帧没有检测结果且无点可补时为 null */
  landmarks: PoseLandmark[] | null
  /** 本帧被补的关键点编号 */
  filled: ReadonlySet<number>
}

export class GapFiller {
  private readonly forecaster: MotionForecaster
  /** 每个点最后一次看清时的预测 */
  private lastSeen = new Map<number, Forecast>()

  constructor(weights: ForecasterWeights, private readonly config = GAP_FILL_CONFIG) {
    this.forecaster = new MotionForecaster(weights)
  }

  reset(): void {
    this.forecaster.reset()
    this.lastSeen.clear()
  }

  /**
   * 每帧调用一次。landmarks = 平滑后的观测；这一帧没有检测到人时传 null。
   * 返回的新数组只给显示用。
   */
  push(at: number, landmarks: ReadonlyArray<PoseLandmark> | null, aspect: number): GapFillResult {
    const filled = new Set<number>()
    if (landmarks) {
      this.forecaster.observe(at, landmarks, aspect)
      const forecast = this.forecaster.predict(aspect)
      if (forecast) for (const joint of forecast.origin.keys()) this.lastSeen.set(joint, forecast)
    }
    const out: PoseLandmark[] | null = landmarks ? landmarks.map((point) => ({ ...point })) : null
    let base = out
    for (const [joint, forecast] of this.lastSeen) {
      const age = at - forecast.at
      if (age > this.config.maxGapMs || age < 0) {
        if (age > this.config.maxGapMs) this.lastSeen.delete(joint)
        continue
      }
      const current = landmarks?.[joint]
      if (current && current.visibility >= this.config.minVisibility) continue
      const point = forecastAt(forecast, age, joint)
      if (!point) continue
      base ??= []
      const previous = base[joint] ?? current
      base[joint] = { x: point.x, y: point.y, z: previous?.z ?? 0, visibility: this.config.filledVisibility, presence: previous?.presence ?? 1 }
      filled.add(joint)
    }
    if (base && !landmarks) {
      // 整帧丢失：只有补出来的点，其余位置留空点（不可见）
      for (let index = 0; index < 33; index += 1) base[index] ??= { x: NaN, y: NaN, z: 0, visibility: 0, presence: 0 }
    }
    return { landmarks: base, filled }
  }
}
