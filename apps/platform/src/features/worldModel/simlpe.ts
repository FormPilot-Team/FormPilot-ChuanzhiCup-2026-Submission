import type { PoseLandmark } from '../pose/types'

/**
 * siMLPe（Guo 等，WACV 2023）的纯前端推理，移植自 apps/poseverse/js/motion-prediction.js。
 * 官方 H36M 权重 h36m_model_40000.pth，代码 MIT；权重训练数据 Human3.6M 仅限学术研究，商业使用需另行确认。
 * 输入 50 帧 × 22 关节 × 3（25 Hz，2 秒，以两髋中点为原点，米，+y 向上，+z 朝向镜头），输出未来 10 帧（400 ms）。
 *
 * 第一版只作离线对照，不进产品：在我们的 MediaPipe 三维坐标上，它不如“保持当前姿态”（见
 * docs/engine/WORLD_MODEL_V1.md）。权重不随网页发布，离线评估时从 apps/poseverse 读取。
 */

export interface SiMLPeTensorInfo {
  name: string
  offset: number
  count: number
}

export interface SiMLPeModelInfo {
  format: string
  inputFrames: number
  outputFrames: number
  dimensions: number
  layers: number
  sampleRateHz: number
  weightsSha256?: string
  tensors: ReadonlyArray<SiMLPeTensorInfo>
}

export const SIMLPE_JOINT_COUNT = 22

/** H36M 精简 22 关节顺序里，每个关节取自 MediaPipe 的哪个点（-1 表示由其他点推出） */
export const SIMLPE_FROM_MEDIAPIPE: ReadonlyArray<number> = [
  26, 28, 30, 32, // 右膝、右踝、右跟、右脚尖
  25, 27, 29, 31, // 左膝、左踝、左跟、左脚尖
  -1, -1, 0, -1, // 脊柱（髋肩之间）、颈（两肩中点）、头（鼻）、头顶
  11, 13, 15, 19, 21, // 左肩、左肘、左腕、左食指、左拇指
  12, 14, 16, 20, 22, // 右肩、右肘、右腕、右食指、右拇指
]

export class SiMLPeRuntime {
  private readonly tensors = new Map<string, Float32Array>()
  private readonly features: Float32Array
  private readonly transposed: Float32Array
  private readonly work: Float32Array
  private readonly modelOutput: Float32Array

  constructor(readonly info: SiMLPeModelInfo, weights: Float32Array) {
    if (info.inputFrames !== 50 || info.dimensions !== SIMLPE_JOINT_COUNT * 3 || info.layers !== 48) {
      throw new Error('Unsupported siMLPe model')
    }
    for (const entry of info.tensors) {
      const end = entry.offset + entry.count
      if (entry.offset < 0 || end > weights.length) throw new Error(`siMLPe tensor out of range: ${entry.name}`)
      this.tensors.set(entry.name, weights.subarray(entry.offset, end))
    }
    const size = info.inputFrames * info.dimensions
    this.features = new Float32Array(size)
    this.transposed = new Float32Array(size)
    this.work = new Float32Array(size)
    this.modelOutput = new Float32Array(size)
  }

  private tensor(name: string): Float32Array {
    const value = this.tensors.get(name)
    if (!value) throw new Error(`siMLPe tensor missing: ${name}`)
    return value
  }

  /** motion：inputFrames × dimensions，按帧排列；返回 outputFrames × dimensions */
  predict(motion: Float32Array): Float32Array {
    const { inputFrames: frames, outputFrames, dimensions } = this.info
    if (motion.length !== frames * dimensions) throw new Error('siMLPe input has the wrong size')
    const dct = this.tensor('preprocess.dct')
    for (let target = 0; target < frames; target += 1) {
      for (let dimension = 0; dimension < dimensions; dimension += 1) {
        let sum = 0
        for (let source = 0; source < frames; source += 1) sum += dct[target * frames + source] * motion[source * dimensions + dimension]
        this.features[target * dimensions + dimension] = sum
      }
    }
    linearRows(this.features, frames, dimensions, dimensions, this.tensor('motion_fc_in.weight'), this.tensor('motion_fc_in.bias'), this.modelOutput)
    for (let frame = 0; frame < frames; frame += 1) {
      for (let dimension = 0; dimension < dimensions; dimension += 1) this.transposed[dimension * frames + frame] = this.modelOutput[frame * dimensions + dimension]
    }
    for (let layer = 0; layer < this.info.layers; layer += 1) {
      linearRows(this.transposed, dimensions, frames, frames, this.tensor(`layer.${layer}.weight`), this.tensor(`layer.${layer}.bias`), this.work)
      const alpha = this.tensor(`layer.${layer}.alpha`)
      const beta = this.tensor(`layer.${layer}.beta`)
      for (let frame = 0; frame < frames; frame += 1) {
        let mean = 0
        for (let dimension = 0; dimension < dimensions; dimension += 1) mean += this.work[dimension * frames + frame]
        mean /= dimensions
        let variance = 0
        for (let dimension = 0; dimension < dimensions; dimension += 1) {
          const centered = this.work[dimension * frames + frame] - mean
          variance += centered * centered
        }
        const inverseStd = 1 / Math.sqrt(variance / dimensions + 1e-5)
        for (let dimension = 0; dimension < dimensions; dimension += 1) {
          const index = dimension * frames + frame
          this.transposed[index] += (this.work[index] - mean) * inverseStd * alpha[dimension] + beta[dimension]
        }
      }
    }
    for (let frame = 0; frame < frames; frame += 1) {
      for (let dimension = 0; dimension < dimensions; dimension += 1) this.features[frame * dimensions + dimension] = this.transposed[dimension * frames + frame]
    }
    linearRows(this.features, frames, dimensions, dimensions, this.tensor('motion_fc_out.weight'), this.tensor('motion_fc_out.bias'), this.modelOutput)
    const inverse = this.tensor('postprocess.idct')
    const last = (frames - 1) * dimensions
    const prediction = new Float32Array(outputFrames * dimensions)
    for (let target = 0; target < outputFrames; target += 1) {
      for (let dimension = 0; dimension < dimensions; dimension += 1) {
        let sum = 0
        for (let source = 0; source < frames; source += 1) sum += inverse[target * frames + source] * this.modelOutput[source * dimensions + dimension]
        prediction[target * dimensions + dimension] = sum + motion[last + dimension]
      }
    }
    for (const value of prediction) if (!Number.isFinite(value)) throw new Error('siMLPe produced a non-finite value')
    return prediction
  }
}

function linearRows(input: Float32Array, rows: number, inputSize: number, outputSize: number, weight: Float32Array, bias: Float32Array, output: Float32Array): void {
  for (let row = 0; row < rows; row += 1) {
    const inputOffset = row * inputSize
    const outputOffset = row * outputSize
    for (let target = 0; target < outputSize; target += 1) {
      const weightOffset = target * inputSize
      let sum = bias[target]
      for (let source = 0; source < inputSize; source += 1) sum += input[inputOffset + source] * weight[weightOffset + source]
      output[outputOffset + target] = sum
    }
  }
}

/**
 * MediaPipe 三维坐标（米，原点两髋中点，+y 向下，+z 远离镜头）→ siMLPe 输入向量（+y 向上，+z 朝向镜头）。
 * 看不清的腿脚用躯干长度推一个站立的默认位置，看不清的手指用前臂延长线；上身关键点看不清就返回 null。
 */
export function mediaPipeWorldToSiMLPe(world: ReadonlyArray<PoseLandmark>, minVisibility = 0.45): Float32Array | null {
  if (world.length < 33) return null
  const ok = (index: number, minimum = minVisibility) => {
    const point = world[index]
    return Boolean(point) && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z) && point.visibility >= minimum
  }
  if (![0, 11, 12, 13, 14, 15, 16].every((index) => ok(index))) return null
  const hip = mid(world[23], world[24])
  const shoulder = mid(world[11], world[12])
  const torso = Math.max(0.15, Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y, shoulder.z - hip.z))
  const standing = (hipPoint: PoseLandmark, index: number): Vec3 => {
    const drop = index === 25 || index === 26 ? 0.9 : 1.8
    const toe = index === 31 || index === 32 ? -0.22 : 0
    return { x: hipPoint.x, y: hipPoint.y + torso * (index >= 29 ? 1.86 : drop), z: hipPoint.z + torso * toe }
  }
  const extend = (elbow: number, wrist: number): Vec3 => ({
    x: world[wrist].x + (world[wrist].x - world[elbow].x) * 0.12,
    y: world[wrist].y + (world[wrist].y - world[elbow].y) * 0.12,
    z: world[wrist].z + (world[wrist].z - world[elbow].z) * 0.12,
  })
  const head = world[0]
  const joints: Vec3[] = SIMLPE_FROM_MEDIAPIPE.map((index, joint) => {
    if (joint === 8) return lerp(hip, shoulder, 0.55)
    if (joint === 9) return shoulder
    if (joint === 11) return lerp(shoulder, head, 1.35)
    if (index >= 25) return ok(index, 0.25) ? world[index] : standing(index % 2 === 1 ? world[23] : world[24], index)
    if (index >= 19) return ok(index, 0.25) ? world[index] : extend(index % 2 === 1 ? 13 : 14, index % 2 === 1 ? 15 : 16)
    return world[index]
  })
  const out = new Float32Array(SIMLPE_JOINT_COUNT * 3)
  joints.forEach((point, joint) => {
    out[joint * 3] = point.x - hip.x
    out[joint * 3 + 1] = -(point.y - hip.y)
    out[joint * 3 + 2] = -(point.z - hip.z)
  })
  for (const value of out) if (!Number.isFinite(value)) return null
  return out
}

/** siMLPe 输出的一帧 → 每个 MediaPipe 点的三维位移（米，MediaPipe 方向），相对输入的最后一帧 */
export function siMLPeDeltaToMediaPipe(predicted: Float32Array, frameOffset: number, last: Float32Array): Map<number, Vec3> {
  const deltas = new Map<number, Vec3>()
  SIMLPE_FROM_MEDIAPIPE.forEach((index, joint) => {
    if (index < 0) return
    const base = frameOffset + joint * 3
    deltas.set(index, {
      x: predicted[base] - last[joint * 3],
      y: -(predicted[base + 1] - last[joint * 3 + 1]),
      z: -(predicted[base + 2] - last[joint * 3 + 2]),
    })
  })
  return deltas
}

export interface Vec3 { x: number; y: number; z: number }

function mid(a: Vec3, b: Vec3): Vec3 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }
}

function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }
}
