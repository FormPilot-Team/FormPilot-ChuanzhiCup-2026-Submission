import type { PoseLandmark } from '../pose/types'
import type { ReferenceTrack } from '../routines/followAlong/referenceTrack'

/**
 * 动作条件的未来姿态：平台上的动作是已知的，所以不猜“他要做什么”，只推“他会怎样做下去”。
 *   未来(Δ) = 标准姿态(当前相位 + 用户速度 × Δ)，按用户自己的躯干位置和大小对齐
 *            + 用户与标准的个人偏差（逐渐淡出）
 * 个人偏差保留下来，就能在标准动作继续往下走时提前看出“照这样做，哪个部位会对不上”。
 * 曾试过再加偏差的变化趋势（阻尼外推），同一批数据上各提前量的误差都变大，已去掉。
 * 坐标：内部用“宽高比校正后的画面坐标”（x × 宽/高），输出回到归一化画面坐标（未镜像）。
 */

export interface ReferenceFutureConfig {
  residualKeepSeconds: number
  minVisibility: number
  torso: ReadonlyArray<number>
}

export const REFERENCE_FUTURE_CONFIG: Readonly<ReferenceFutureConfig> = Object.freeze({
  /** 个人偏差的保持时间常数（秒）：偏差是个人习惯，淡得慢 */
  residualKeepSeconds: 5,
  /** 预测点可信度门槛：用户或标准任一侧低于它的点不输出 */
  minVisibility: 0.5,
  /** 参与对齐的躯干点 */
  torso: Object.freeze([11, 12, 23, 24]),
})

/** 画出未来身影、判断代偿时用到的点 */
export const FUTURE_JOINTS: ReadonlyArray<number> = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]

const MIRROR_INDEX: Readonly<Record<number, number>> = {
  0: 0, 11: 12, 12: 11, 13: 14, 14: 13, 15: 16, 16: 15, 23: 24, 24: 23, 25: 26, 26: 25, 27: 28, 28: 27,
}

export interface Point2 { x: number; y: number }

export interface FuturePose {
  aheadMs: number
  /** 参考时间轴上的未来相位（秒） */
  phase: number
  /** 归一化画面坐标（未镜像）；看不清的点不在其中 */
  points: ReadonlyMap<number, Point2 & { visibility: number }>
}

interface Anchor { center: Point2; scale: number }

function anchor(points: ReadonlyMap<number, Point2 & { visibility: number }>): Anchor | null {
  const [ls, rs, lh, rh] = REFERENCE_FUTURE_CONFIG.torso.map((index) => points.get(index))
  if (!ls || !rs || !lh || !rh) return null
  const shoulder = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 }
  const hip = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 }
  const scale = Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y)
  if (!(scale > 1e-4)) return null
  return { center: { x: (shoulder.x + hip.x) / 2, y: (shoulder.y + hip.y) / 2 }, scale }
}

/** 标准轨迹在任意时刻的姿态（相邻两帧线性插值），宽高比校正坐标；可选镜像 */
export function referencePoseAt(track: ReferenceTrack, seconds: number, mirrored = false): Map<number, Point2 & { visibility: number }> | null {
  const frames = track.frames
  if (!frames.length) return null
  let low = 0
  let high = frames.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (frames[middle].t < seconds) low = middle + 1
    else high = middle
  }
  const after = frames[low]
  const before = frames[Math.max(0, low - 1)]
  const usable = (frame: typeof after) => frame && frame.confidence > 0 && frame.landmarks.length >= 33
  const a = usable(before) ? before : usable(after) ? after : undefined
  const b = usable(after) ? after : a
  if (!a || !b) return null
  const span = b.t - a.t
  const ratio = span > 0 ? Math.min(1, Math.max(0, (seconds - a.t) / span)) : 0
  const aspect = track.width / track.height
  const out = new Map<number, Point2 & { visibility: number }>()
  for (const index of FUTURE_JOINTS) {
    const pa = a.landmarks[index]
    const pb = b.landmarks[index]
    const x = (pa.x + (pb.x - pa.x) * ratio) * aspect
    const y = pa.y + (pb.y - pa.y) * ratio
    const visibility = Math.min(pa.visibility, pb.visibility)
    const target = mirrored ? MIRROR_INDEX[index] : index
    out.set(target, { x, y, visibility })
  }
  if (mirrored) {
    // 镜像：绕躯干中心翻转 x
    const body = anchor(out)
    if (!body) return null
    for (const [index, point] of out) out.set(index, { ...point, x: 2 * body.center.x - point.x })
  }
  return out
}

export interface ReferenceFutureInput {
  track: ReferenceTrack
  /** 用户当前所处参考时间（秒），来自 PhaseTracker */
  phase: number
  /** 用户速度（参考秒 / 真实秒） */
  tempo: number
  mirrored: boolean
  /** 用户当前姿态（已平滑的真实观测，归一化画面坐标） */
  user: ReadonlyArray<PoseLandmark>
  /** 用户画面宽 / 高 */
  aspect: number
}

export class ReferenceFutureModel {
  constructor(private readonly config: Readonly<ReferenceFutureConfig> = REFERENCE_FUTURE_CONFIG) {}

  predict(input: ReferenceFutureInput, aheadMs: ReadonlyArray<number>): FuturePose[] | null {
    const config = this.config
    const user = new Map<number, Point2 & { visibility: number }>()
    for (const index of FUTURE_JOINTS) {
      const point = input.user[index]
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) user.set(index, { x: point.x * input.aspect, y: point.y, visibility: point.visibility })
    }
    const userAnchor = anchor(user)
    const now = referencePoseAt(input.track, input.phase, input.mirrored)
    const refAnchor = now && anchor(now)
    if (!userAnchor || !now || !refAnchor) return null
    const ratio = userAnchor.scale / refAnchor.scale
    const align = (point: Point2): Point2 => ({
      x: userAnchor.center.x + (point.x - refAnchor.center.x) * ratio,
      y: userAnchor.center.y + (point.y - refAnchor.center.y) * ratio,
    })

    // 个人偏差（只在双方都看得清的点上）
    const residuals = new Map<number, Point2>()
    for (const index of FUTURE_JOINTS) {
      const u = user.get(index)
      const r = now.get(index)
      if (!u || !r || u.visibility < config.minVisibility || r.visibility < config.minVisibility) continue
      const aligned = align(r)
      residuals.set(index, { x: u.x - aligned.x, y: u.y - aligned.y })
    }

    const futures: FuturePose[] = []
    for (const ahead of aheadMs) {
      const seconds = ahead / 1000
      const phase = input.phase + input.tempo * seconds
      const reference = referencePoseAt(input.track, phase, input.mirrored)
      if (!reference) continue
      const keep = Math.exp(-seconds / config.residualKeepSeconds)
      const points = new Map<number, Point2 & { visibility: number }>()
      for (const index of FUTURE_JOINTS) {
        const r = reference.get(index)
        const own = residuals.get(index)
        if (!r || !own || r.visibility < config.minVisibility) continue
        const aligned = align(r)
        points.set(index, {
          x: (aligned.x + own.x * keep) / input.aspect,
          y: aligned.y + own.y * keep,
          visibility: Math.min(r.visibility, user.get(index)?.visibility ?? 0),
        })
      }
      futures.push({ aheadMs: ahead, phase, points })
    }
    return futures
  }
}
