import type { PoseLandmark } from '../pose/types'

/**
 * 世界模型 v2 · 通用短时预测：任何动作（功法、游戏、动作工坊）都适用，不需要知道用户在做什么。
 *
 * 做法：
 * - 历史按固定“回看时刻”从带时间戳的帧里插值取出，所以不依赖摄像头帧率。
 * - 坐标用宽高比校正后的画面坐标（x × 宽/高），位移除以当前躯干长度，与人离镜头远近无关。
 * - 每个部位组、每个轴、每个提前量一组线性系数（岭回归，离线用团队数字人片段拟合，见
 *   scripts/engine/wm2/train.mjs）。输入是本点与肩部中点在各回看时刻相对“现在”的位移。
 * - 不确定度：90% 半径 = k × (a + b × 最近 100 ms 的速度)，系数在留一片段的验证残差上标定。
 *
 * 只负责手感、补全和提醒：输出不进入计次、评分、比对记录和技术评估。
 */

export interface ForecasterWeights {
  id: string
  /** 回看时刻（毫秒，> 0，升序） */
  lagsMs: ReadonlyArray<number>
  /** 提前量（毫秒，升序） */
  horizonsMs: ReadonlyArray<number>
  /** 部位组 → MediaPipe 关键点编号 */
  groups: Readonly<Record<string, ReadonlyArray<number>>>
  /** 速度门控特征的半饱和速度（躯干长度 / 100 ms）；0 = 不用门控特征 */
  gateSpeed: number
  /** coef[组].x[提前量序号] = 特征系数（特征见 forecastFeatures） */
  coef: Readonly<Record<string, Readonly<{ x: ReadonlyArray<ReadonlyArray<number>>; y: ReadonlyArray<ReadonlyArray<number>> }>>>
  /** 90% 半径（躯干长度）= r90Scale[h] × (sigmaA[组][h] + sigmaB[组][h] × 速度) */
  sigmaA: Readonly<Record<string, ReadonlyArray<number>>>
  sigmaB: Readonly<Record<string, ReadonlyArray<number>>>
  r90Scale: ReadonlyArray<number>
  /** 没有髋部时，躯干长度 ≈ 肩宽 × 它 */
  shoulderToTorso: number
}

export interface Point2 { x: number; y: number }

export interface ForecastPoint extends Point2 {
  /** 90% 半径，按画面高度归一（与 y 同单位；换成 x 方向要 ÷ 宽高比） */
  radius: number
}

export interface Forecast {
  /** 做出预测的时刻（与 observe 的时间戳同一时钟） */
  at: number
  horizonsMs: ReadonlyArray<number>
  /** 预测时刻各点的位置（归一化画面坐标，未镜像） */
  origin: ReadonlyMap<number, Point2>
  /** points[提前量序号]：关键点编号 → 归一化画面坐标（未镜像）；历史不够或看不清的点不在其中 */
  points: ReadonlyArray<ReadonlyMap<number, ForecastPoint>>
}

export const FORECASTER_CONFIG = Object.freeze({
  /** 历史帧的可信度门槛 */
  minVisibility: 0.5,
  /** 历史在最大回看时刻之外再多留多久（毫秒） */
  historySlackMs: 120,
  /** 相邻两帧间隔超过它就认为断开，清空历史（毫秒） */
  maxFrameGapMs: 250,
})

type Seen = { x: number; y: number; visibility: number }
interface Frame { at: number; points: Map<number, Seen> }

export interface BodyFrame { center: Point2; scale: number }

/** 肩部中点作参照，躯干长度作尺度（没有髋部时用肩宽换算）。坐标为宽高比校正坐标。 */
export function bodyFrame(points: ReadonlyMap<number, Seen>, shoulderToTorso: number, minVisibility = FORECASTER_CONFIG.minVisibility): BodyFrame | null {
  const ok = (index: number) => {
    const p = points.get(index)
    return p && p.visibility >= minVisibility ? p : undefined
  }
  const ls = ok(11)
  const rs = ok(12)
  if (!ls || !rs) return null
  const center = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 }
  const lh = ok(23)
  const rh = ok(24)
  const scale = lh && rh
    ? Math.hypot(center.x - (lh.x + rh.x) / 2, center.y - (lh.y + rh.y) / 2)
    : Math.hypot(ls.x - rs.x, ls.y - rs.y) * shoulderToTorso
  if (!(scale > 1e-3)) return null
  return { center, scale }
}

/** 本点、肩部中点在各回看时刻相对现在的位移（躯干长度单位），可选速度门控副本，末尾常数 1。训练与运行共用。 */
export function forecastFeatures(own: ReadonlyArray<number>, center: ReadonlyArray<number>, gateSpeed: number, speed: number): number[] {
  const features = [...own, ...center]
  if (gateSpeed > 0) {
    const gate = speed / (speed + gateSpeed)
    for (const value of own) features.push(value * gate)
  }
  features.push(1)
  return features
}

/** 最近约 100 ms 的位移（躯干长度 / 100 ms），取最接近 100 ms 的回看时刻按比例换算 */
export function speedOver100(lagsMs: ReadonlyArray<number>, ownX: ReadonlyArray<number>, ownY: ReadonlyArray<number>): number {
  let best = 0
  for (let i = 1; i < lagsMs.length; i += 1) if (Math.abs(lagsMs[i] - 100) < Math.abs(lagsMs[best] - 100)) best = i
  return Math.hypot(ownX[best], ownY[best]) * 100 / lagsMs[best]
}

export interface JointFeatures {
  joint: number
  group: string
  /** 宽高比校正坐标 */
  current: Point2
  fx: number[]
  fy: number[]
  speed: number
}

export interface ExtractedFeatures { at: number; body: BodyFrame; joints: JointFeatures[] }

export class MotionForecaster {
  private frames: Frame[] = []
  private readonly jointGroup = new Map<number, string>()
  private readonly maxLag: number

  constructor(readonly weights: ForecasterWeights) {
    for (const [group, joints] of Object.entries(weights.groups)) for (const joint of joints) this.jointGroup.set(joint, group)
    this.maxLag = Math.max(...weights.lagsMs)
  }

  reset(): void {
    this.frames = []
  }

  get joints(): ReadonlyArray<number> {
    return [...this.jointGroup.keys()]
  }

  /** 每个真实观测帧调用（用平滑后的关键点）。aspect = 画面宽 / 高。 */
  observe(at: number, landmarks: ReadonlyArray<PoseLandmark>, aspect: number): void {
    const last = this.frames.at(-1)
    if (last && (at <= last.at || at - last.at > FORECASTER_CONFIG.maxFrameGapMs)) this.frames = []
    const points = new Map<number, Seen>()
    for (const joint of this.jointGroup.keys()) {
      const p = landmarks[joint]
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) points.set(joint, { x: p.x * aspect, y: p.y, visibility: p.visibility ?? 0 })
    }
    this.frames.push({ at, points })
    const keepFrom = at - this.maxLag - FORECASTER_CONFIG.historySlackMs
    while (this.frames.length > 2 && this.frames[1].at <= keepFrom) this.frames.shift()
  }

  /** 当前帧的特征；历史没覆盖最大回看时刻、或肩部看不清时返回 null */
  extract(): ExtractedFeatures | null {
    const now = this.frames.at(-1)
    if (!now || now.at - this.frames[0].at < this.maxLag) return null
    const w = this.weights
    const body = bodyFrame(now.points, w.shoulderToTorso)
    if (!body) return null
    const centerX: number[] = []
    const centerY: number[] = []
    for (const lag of w.lagsMs) {
      const past = this.sample(now.at - lag, [11, 12])
      if (!past) return null
      const ls = past.get(11)!
      const rs = past.get(12)!
      centerX.push(((ls.x + rs.x) / 2 - body.center.x) / body.scale)
      centerY.push(((ls.y + rs.y) / 2 - body.center.y) / body.scale)
    }
    const joints: JointFeatures[] = []
    for (const [joint, group] of this.jointGroup) {
      const current = now.points.get(joint)
      if (!current || current.visibility < FORECASTER_CONFIG.minVisibility) continue
      const ownX: number[] = []
      const ownY: number[] = []
      for (const lag of w.lagsMs) {
        const past = this.sample(now.at - lag, [joint])?.get(joint)
        if (!past) break
        ownX.push((past.x - current.x) / body.scale)
        ownY.push((past.y - current.y) / body.scale)
      }
      if (ownX.length !== w.lagsMs.length) continue
      const speed = speedOver100(w.lagsMs, ownX, ownY)
      joints.push({
        joint, group, current: { x: current.x, y: current.y }, speed,
        fx: forecastFeatures(ownX, centerX, w.gateSpeed, speed),
        fy: forecastFeatures(ownY, centerY, w.gateSpeed, speed),
      })
    }
    return { at: now.at, body, joints }
  }

  /** 各提前量的预测；aspect 要与 observe 时一致 */
  predict(aspect: number): Forecast | null {
    const features = this.extract()
    if (!features) return null
    const w = this.weights
    const { body } = features
    const origin = new Map<number, Point2>()
    const points = w.horizonsMs.map(() => new Map<number, ForecastPoint>())
    for (const item of features.joints) {
      const coef = w.coef[item.group]
      origin.set(item.joint, { x: item.current.x / aspect, y: item.current.y })
      w.horizonsMs.forEach((_, h) => {
        const dx = dot(coef.x[h], item.fx)
        const dy = dot(coef.y[h], item.fy)
        const radius = w.r90Scale[h] * (w.sigmaA[item.group][h] + w.sigmaB[item.group][h] * item.speed) * body.scale
        points[h].set(item.joint, { x: (item.current.x + dx * body.scale) / aspect, y: item.current.y + dy * body.scale, radius })
      })
    }
    return { at: features.at, horizonsMs: w.horizonsMs, origin, points }
  }

  /** 历史中 at 时刻的点（相邻帧线性插值）；任一需要的点看不清就返回 null */
  private sample(at: number, joints: ReadonlyArray<number>): Map<number, Point2> | null {
    const frames = this.frames
    let index = frames.length - 1
    while (index > 0 && frames[index - 1].at >= at) index -= 1
    const after = frames[index]
    const before = frames[Math.max(0, index - 1)]
    if (!after || before.at > at + 1e-6) return null
    const span = after.at - before.at
    const ratio = span > 0 ? Math.min(1, Math.max(0, (at - before.at) / span)) : 0
    const out = new Map<number, Point2>()
    for (const joint of joints) {
      const a = before.points.get(joint)
      const b = after.points.get(joint)
      if (!a || !b || a.visibility < FORECASTER_CONFIG.minVisibility || b.visibility < FORECASTER_CONFIG.minVisibility) return null
      out.set(joint, { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio })
    }
    return out
  }
}

function dot(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  let sum = 0
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i]
  return sum
}

/** 任意提前量的预测：相邻提前量之间线性插值，0 ms 即预测时刻的位置；超过最长提前量取最长的 */
export function forecastAt(forecast: Forecast, aheadMs: number, joint: number): ForecastPoint | null {
  const origin = forecast.origin.get(joint)
  if (!origin) return null
  if (aheadMs <= 0) return { ...origin, radius: 0 }
  const hs = forecast.horizonsMs
  let upper = hs.findIndex((h) => h >= aheadMs)
  if (upper === -1) upper = hs.length - 1
  const b = forecast.points[upper].get(joint)
  if (!b) return null
  if (aheadMs >= hs[upper]) return b
  const lowerMs = upper === 0 ? 0 : hs[upper - 1]
  const a = upper === 0 ? { ...origin, radius: 0 } : forecast.points[upper - 1].get(joint)
  if (!a) return null
  const ratio = (aheadMs - lowerMs) / (hs[upper] - lowerMs)
  return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio, radius: a.radius + (b.radius - a.radius) * ratio }
}
