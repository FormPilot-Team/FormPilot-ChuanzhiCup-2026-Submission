import type { PoseLandmark } from '../pose/types'
import {
  comparePoses, describePose, FOLLOW_ALONG_CONFIG,
  type FollowAlongMatch, type FollowAlongRegion, type PosePointLike,
} from '../routines/followAlong/matcher'
import type { ReferenceTrack } from '../routines/followAlong/referenceTrack'
import { forecastAt, MotionForecaster, type ForecasterWeights } from './forecaster'
import { PhaseTracker } from './phase'
import { FUTURE_JOINTS, ReferenceFutureModel, referencePoseAt, type Point2 } from './referenceFuture'

/**
 * 未来的我：约 1 秒后的自己，画在用户画面上的半透明身影；照现在的做法继续，哪个部位会对不上，提前标出来。
 * 只负责手感和提醒：这里的任何输出都不进入计次、评分、比对记录和技术评估。
 */
export const FUTURE_SELF_CONFIG = Object.freeze({
  aheadMs: 1000,
  /** 与“按当前速度外推”的混合：标准动作权重 = 1 − e^(−提前量 / 它) */
  referenceBlendMs: 600,
  /** 速度外推最多外推多久（毫秒） */
  velocityCapMs: 300,
  /** 估计速度用的最短间隔（毫秒） */
  velocityWindowMs: 100,
  /** 风险部位连续出现多久才亮（毫秒） */
  riskOnMs: 300,
  /** 风险消失多久后熄灭（毫秒） */
  riskOffMs: 600,
})

export interface FutureSelfView {
  aheadMs: number
  /** 预计 aheadMs 后所处的参考时间（秒） */
  phase: number
  /** 用户动作速度（参考秒 / 真实秒） */
  tempo: number
  /** 归一化画面坐标（与摄像头帧一致，未镜像） */
  points: ReadonlyMap<number, Point2>
  /** 已确认的提前提醒部位 */
  risks: ReadonlyArray<FollowAlongRegion>
}

export interface FutureSelfInput {
  now: number
  track: ReferenceTrack
  /** 已平滑的真实观测姿态 */
  landmarks: ReadonlyArray<PoseLandmark>
  aspect: number
  mirrored: boolean
  /** 样本不足时假定的用户速度（通常为视频当前倍速） */
  fallbackTempo: number
}

const REGIONS: ReadonlyArray<FollowAlongRegion> = ['arms', 'torso', 'legs']

export interface FutureSelfOptions {
  /**
   * 世界模型 v2 的通用短时预测。给了就用它代替“按当前速度外推”作为混合里的“自己”那一项；
   * 预测器历史不够时仍退回速度外推。null = v1 行为。
   */
  forecaster?: ForecasterWeights | null
}

export class FutureSelf {
  private readonly phase = new PhaseTracker()
  private readonly model = new ReferenceFutureModel()
  private readonly forecaster: MotionForecaster | null

  constructor(options: FutureSelfOptions = {}) {
    this.forecaster = options.forecaster ? new MotionForecaster(options.forecaster) : null
  }
  private history: Array<{ at: number; points: Map<number, Point2> }> = []
  private riskSince = new Map<FollowAlongRegion, number>()
  private riskClearSince = new Map<FollowAlongRegion, number>()
  private shown = new Set<FollowAlongRegion>()
  private lastMatch?: Pick<FollowAlongMatch, 'regionScores' | 'mirrored' | 'status'>

  reset(): void {
    this.phase.reset()
    this.forecaster?.reset()
    this.history = []
    this.riskSince.clear()
    this.riskClearSince.clear()
    this.shown.clear()
    this.lastMatch = undefined
  }

  /** 每次跟练比对之后调用（只用真实观测帧的比对结果） */
  observeMatch(now: number, match: FollowAlongMatch): void {
    this.phase.observe(now, match)
    this.lastMatch = match
  }

  get mirrored(): boolean {
    return this.lastMatch?.mirrored ?? false
  }

  /** 每个处理过的观测帧调用；相位未知或看不清时返回 null（不画身影） */
  predict(input: FutureSelfInput): FutureSelfView | null {
    const config = FUTURE_SELF_CONFIG
    const current = new Map<number, Point2>()
    for (const index of FUTURE_JOINTS) {
      const point = input.landmarks[index]
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) current.set(index, { x: point.x, y: point.y })
    }
    this.history.push({ at: input.now, points: current })
    while (this.history.length > 2 && input.now - this.history[1].at >= config.velocityWindowMs) this.history.shift()
    this.forecaster?.observe(input.now, input.landmarks, input.aspect)
    const learned = this.forecaster?.predict(input.aspect) ?? null
    const estimate = this.phase.estimate(input.now, input.fallbackTempo)
    if (!estimate) return null
    const futures = this.model.predict({
      track: input.track, phase: estimate.phase, tempo: estimate.tempo, mirrored: input.mirrored,
      user: input.landmarks, aspect: input.aspect,
    }, [config.aheadMs])
    const future = futures?.[0]
    if (!future || future.points.size === 0) return null

    const base = this.history[0]
    const span = input.now - base.at
    const weight = 1 - Math.exp(-config.aheadMs / config.referenceBlendMs)
    const extrapolate = Math.min(config.aheadMs, config.velocityCapMs)
    const points = new Map<number, Point2>()
    for (const [index, reference] of future.points) {
      const now = current.get(index)
      const before = base.points.get(index)
      const velocity = now && before && span > 0 ? { x: (now.x - before.x) / span, y: (now.y - before.y) / span } : { x: 0, y: 0 }
      const forecast = learned && forecastAt(learned, config.aheadMs, index)
      const own = forecast ?? (now ? { x: now.x + velocity.x * extrapolate, y: now.y + velocity.y * extrapolate } : reference)
      points.set(index, { x: weight * reference.x + (1 - weight) * own.x, y: weight * reference.y + (1 - weight) * own.y })
    }
    const risks = this.updateRisks(input, future.phase, points)
    return { aheadMs: config.aheadMs, phase: future.phase, tempo: estimate.tempo, points, risks }
  }

  /** 未来姿态与“那一刻的标准动作”相比，某部位低于跟练的差异阈值、而当前还没有问题：提前提醒 */
  private updateRisks(input: FutureSelfInput, phase: number, points: ReadonlyMap<number, Point2>): FollowAlongRegion[] {
    const config = FUTURE_SELF_CONFIG
    const raw = new Set<FollowAlongRegion>()
    const match = this.lastMatch
    if (match && match.status !== 'insufficient') {
      const futureLandmarks: PosePointLike[] = []
      for (const [index, point] of points) futureLandmarks[index] = { x: point.x, y: point.y, visibility: 1 }
      const reference = referencePoseAt(input.track, phase, input.mirrored)
      const referenceLandmarks: PosePointLike[] = []
      const trackAspect = input.track.width / input.track.height
      if (reference) for (const [index, point] of reference) referenceLandmarks[index] = { x: point.x / trackAspect, y: point.y, visibility: point.visibility }
      const userDescriptor = describePose(futureLandmarks, input.aspect)
      const referenceDescriptor = describePose(referenceLandmarks, trackAspect)
      const comparison = userDescriptor && referenceDescriptor ? comparePoses(userDescriptor, referenceDescriptor) : null
      for (const region of REGIONS) {
        const future = comparison?.regionScores[region]
        const now = match.regionScores[region]
        if (future !== null && future !== undefined && future < FOLLOW_ALONG_CONFIG.mismatchRegionScore
          && now !== null && now >= FOLLOW_ALONG_CONFIG.mismatchRegionScore) raw.add(region)
      }
    }
    for (const region of REGIONS) {
      if (raw.has(region)) {
        this.riskClearSince.delete(region)
        if (!this.riskSince.has(region)) this.riskSince.set(region, input.now)
        if (input.now - (this.riskSince.get(region) ?? input.now) >= config.riskOnMs) this.shown.add(region)
      } else {
        this.riskSince.delete(region)
        if (!this.riskClearSince.has(region)) this.riskClearSince.set(region, input.now)
        if (input.now - (this.riskClearSince.get(region) ?? input.now) >= config.riskOffMs) this.shown.delete(region)
      }
    }
    return REGIONS.filter((region) => this.shown.has(region))
  }
}
