import { aspectScaleTo16x9 } from '../motion/geometry'
import type { PoseFrame, PoseLandmark } from './types'

/**
 * 1€ 滤波（Casiez 等，CHI 2012）：慢动作时截止频率低、去抖；快动作时随速度升高、跟手。
 * 全部按时间戳计算，帧率变化或掉帧时行为一致。
 */
export interface OneEuroParams {
  /** 静止时的截止频率（Hz），越小越稳、越慢 */
  minCutoff: number
  /** 速度增益：每单位速度提高多少截止频率 */
  beta: number
  /** 速度本身的平滑截止频率（Hz） */
  dCutoff: number
}

function smoothingFactor(dtSeconds: number, cutoff: number): number {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dtSeconds)
}

export class OneEuro {
  private value?: number
  private derivative = 0

  constructor(private readonly params: OneEuroParams) {}

  reset(): void {
    this.value = undefined
    this.derivative = 0
  }

  /** speedScale：把速度换成与距离无关的单位（例如除以人体尺寸） */
  filter(value: number, dtSeconds: number, speedScale = 1): number {
    if (this.value === undefined || !(dtSeconds > 0)) {
      this.value = value
      this.derivative = 0
      return value
    }
    const rawDerivative = (value - this.value) / dtSeconds
    this.derivative += smoothingFactor(dtSeconds, this.params.dCutoff) * (rawDerivative - this.derivative)
    const cutoff = this.params.minCutoff + this.params.beta * Math.abs(this.derivative) / speedScale
    this.value += smoothingFactor(dtSeconds, cutoff) * (value - this.value)
    return this.value
  }
}

export interface OneEuroPoseFilterConfig {
  /** 画面坐标（0–1），速度按人体框尺寸归一化 */
  image: OneEuroParams
  /** 模型三维坐标（米，以髋部为原点），速度按米计 */
  world: OneEuroParams
  /** 可见度、存在度的固定截止频率（Hz） */
  confidenceCutoff: number
  /** 两帧间隔超过此值视为断流，重新起步，不把旧位置拖进新画面 */
  maxGapMs: number
  /**
   * 跳点保护：某点一帧内移动超过“人体框尺寸 × outlierJump”时先不跟，最多压住 outlierHoldFrames 帧；
   * 仍在新位置就接受（真快动作只多等这几帧）。1€ 本身不抗单帧跳点，旧算法靠中值窗口吃掉它们。
   */
  outlierJump: number
  outlierHoldFrames: number
}

/**
 * 默认参数由同一批关键点数据（数字人 + 真人录屏，lite/full 两种模型）对比旧的
 * “中值 5 帧 + EMA 0.35”网格搜索得到：延迟约减半、静止抖动更低，代价是快动作中
 * 的细小噪声略多。依据见 docs/engine/ENGINE_V2_SMOOTHING.md。
 */
export const DEFAULT_ONE_EURO_CONFIG: OneEuroPoseFilterConfig = {
  image: { minCutoff: 1, beta: 2.5, dCutoff: 1 },
  world: { minCutoff: 1, beta: 2.5, dCutoff: 1 },
  confidenceCutoff: 3,
  maxGapMs: 500,
  outlierJump: 0.25,
  outlierHoldFrames: 2,
}

/** 手势（举手确认、悬停选择）要更跟手，静止稍抖可以接受 */
export const GESTURE_ONE_EURO_CONFIG: OneEuroPoseFilterConfig = {
  image: { minCutoff: 1.5, beta: 6, dCutoff: 1 },
  world: { minCutoff: 1.5, beta: 6, dCutoff: 1 },
  confidenceCutoff: 6,
  maxGapMs: 500,
  outlierJump: 0.25,
  outlierHoldFrames: 1,
}

interface PointFilters { x: OneEuro; y: OneEuro; z: OneEuro }

function pointFilters(params: OneEuroParams): PointFilters {
  return { x: new OneEuro(params), y: new OneEuro(params), z: new OneEuro(params) }
}

/** 人体框的平均边长（换算到等效 16:9 尺度），作为画面坐标速度的尺子；人远人近、横屏竖屏同一套参数都适用 */
function objectScale(landmarks: ReadonlyArray<PoseLandmark>, aspectScale = 1): number {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of landmarks) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
    const x = point.x * aspectScale
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (point.y < minY) minY = point.y
    if (point.y > maxY) maxY = point.y
  }
  const scale = ((maxX - minX) + (maxY - minY)) / 2
  return Number.isFinite(scale) && scale > 0.02 ? scale : 0.02
}

export class OneEuroPoseFilter {
  private image: PointFilters[] = []
  private world: PointFilters[] = []
  private visibility: number[] = []
  private presence: number[] = []
  private held: number[] = []
  /** 每个点上次被接受时的原始位置和未计入滤波的时间（秒） */
  private accepted: Array<{ x: number; y: number }> = []
  private pendingDt: number[] = []
  private lastTimestamp?: number
  private last?: PoseFrame

  constructor(private readonly config: OneEuroPoseFilterConfig = DEFAULT_ONE_EURO_CONFIG) {}

  reset(): void {
    this.image = []
    this.world = []
    this.visibility = []
    this.presence = []
    this.held = []
    this.accepted = []
    this.pendingDt = []
    this.lastTimestamp = undefined
    this.last = undefined
  }

  push(frame: PoseFrame): PoseFrame {
    const previousTimestamp = this.lastTimestamp
    const gap = previousTimestamp === undefined ? Infinity : frame.timestamp - previousTimestamp
    if (gap > this.config.maxGapMs || gap < 0 || frame.landmarks.length !== this.image.length) this.reset()
    else if (gap === 0 && this.last) return this.last
    const dt = this.lastTimestamp === undefined ? 0 : (frame.timestamp - this.lastTimestamp) / 1000
    this.lastTimestamp = frame.timestamp

    if (this.image.length === 0) {
      this.image = frame.landmarks.map(() => pointFilters(this.config.image))
      this.visibility = frame.landmarks.map((point) => point.visibility)
      this.presence = frame.landmarks.map((point) => point.presence ?? 1)
      this.held = frame.landmarks.map(() => 0)
      this.accepted = frame.landmarks.map((point) => ({ x: point.x, y: point.y }))
      this.pendingDt = frame.landmarks.map(() => 0)
    }
    const confidenceAlpha = dt > 0 ? smoothingFactor(dt, this.config.confidenceCutoff) : 1
    const aspectScale = frame.aspect !== undefined ? aspectScaleTo16x9(frame.aspect) : 1
    const scale = objectScale(frame.landmarks, aspectScale)
    const xSpeedScale = scale / aspectScale
    const previous = this.last
    // 与上次接受的原始位置比，而不是与滤波输出比：滤波输出本身有延迟，快动作时会被误判成跳点
    const holding = frame.landmarks.map((point, index) => {
      const anchor = this.accepted[index]
      const jump = previous ? Math.hypot((point.x - anchor.x) * aspectScale, point.y - anchor.y) / scale : 0
      if (previous && jump > this.config.outlierJump && this.held[index] < this.config.outlierHoldFrames) {
        this.held[index] += 1
        this.pendingDt[index] += dt
        return true
      }
      return false
    })
    const pointDt = frame.landmarks.map((point, index) => {
      if (holding[index]) return 0
      const elapsed = dt + this.pendingDt[index]
      this.held[index] = 0
      this.pendingDt[index] = 0
      this.accepted[index] = { x: point.x, y: point.y }
      return elapsed
    })
    const landmarks = frame.landmarks.map((point, index) => {
      const filters = this.image[index]
      this.visibility[index] += confidenceAlpha * (point.visibility - this.visibility[index])
      this.presence[index] += confidenceAlpha * ((point.presence ?? 1) - this.presence[index])
      const before = previous?.landmarks[index]
      if (holding[index] && before) return { ...before, visibility: this.visibility[index], presence: this.presence[index] }
      return {
        x: filters.x.filter(point.x, pointDt[index], xSpeedScale),
        y: filters.y.filter(point.y, pointDt[index], scale),
        z: filters.z.filter(point.z, pointDt[index], scale),
        visibility: this.visibility[index],
        presence: this.presence[index],
      }
    })

    let worldLandmarks: PoseLandmark[] | undefined
    if (frame.worldLandmarks && frame.worldLandmarks.length > 0) {
      if (this.world.length !== frame.worldLandmarks.length) this.world = frame.worldLandmarks.map(() => pointFilters(this.config.world))
      const previousWorld = previous?.worldLandmarks
      worldLandmarks = frame.worldLandmarks.map((point, index) => {
        const filters = this.world[index]
        const before = previousWorld?.[index]
        if (holding[index] && before) return { ...before, visibility: landmarks[index]?.visibility ?? point.visibility, presence: landmarks[index]?.presence ?? point.presence }
        return {
          x: filters.x.filter(point.x, pointDt[index]),
          y: filters.y.filter(point.y, pointDt[index]),
          z: filters.z.filter(point.z, pointDt[index]),
          visibility: landmarks[index]?.visibility ?? point.visibility,
          presence: landmarks[index]?.presence ?? point.presence,
        }
      })
    } else {
      this.world = []
    }

    const sorted = landmarks.map((point) => point.visibility).sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    const confidence = sorted.length === 0 ? 0 : sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
    const result: PoseFrame = worldLandmarks
      ? {
          timestamp: frame.timestamp,
          landmarks,
          worldLandmarks,
          ...(frame.aspect !== undefined ? { aspect: frame.aspect } : {}),
          confidence,
        }
      : {
          timestamp: frame.timestamp,
          landmarks,
          ...(frame.aspect !== undefined ? { aspect: frame.aspect } : {}),
          confidence,
        }
    this.last = result
    return result
  }
}
