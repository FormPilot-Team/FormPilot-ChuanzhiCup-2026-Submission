// 世界模型 v2 离线数据工具：读关键点片段、做增广（镜像、变速）、跑产品平滑器、取真值、算误差。
// 片段是 extract-landmarks.py 的输出（每段视频一个 JSON，帧为 [t, 画面点, 三维点]），只在本机，不进仓库。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const load = (relative) => import(pathToFileURL(path.join(ROOT, relative)).href)
const { OneEuroPoseFilter } = await load('src/features/pose/OneEuroFilter.ts')

export const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
export const GROUPS = {
  head: [0], shoulders: [11, 12], elbows: [13, 14], wrists: [15, 16], hips: [23, 24], knees: [25, 26], ankles: [27, 28],
}
const MIRROR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31]
export const TRUTH_VISIBILITY = 0.6

export const mean = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : NaN

/** 读片段：返回 { name, w, h, aspect, frames: [{ t, landmarks }] }（landmarks 为 33 个 {x,y,z,visibility}） */
export function readClip(dir, name) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'))
  const frames = []
  for (const [t, points] of data.frames) {
    if (!points) continue
    frames.push({ t, landmarks: points.map(([x, y, z, visibility]) => ({ x, y, z, visibility, presence: 1 })) })
  }
  return { name, w: data.w, h: data.h, aspect: data.w / data.h, fps: data.fps, frames }
}

/** 镜像：左右互换、x 翻转（与用户左右手习惯不同的同一动作） */
export function mirrorClip(clip) {
  return {
    ...clip, name: `${clip.name}~m`,
    frames: clip.frames.map(({ t, landmarks }) => ({ t, landmarks: MIRROR.map((source) => ({ ...landmarks[source], x: 1 - landmarks[source].x })) })),
  }
}

/** 变速：tempo > 1 更快。按原帧率重新取帧，相邻帧线性插值；中间缺帧（未检测到）处断开 */
export function retimeClip(clip, tempo) {
  if (tempo === 1) return clip
  const step = 1000 / clip.fps
  const frames = []
  let source = 0
  const end = clip.frames.at(-1).t
  for (let out = 0; out * tempo <= end; out += step) {
    const at = out * tempo
    while (source + 1 < clip.frames.length && clip.frames[source + 1].t < at) source += 1
    const a = clip.frames[source]
    const b = clip.frames[source + 1]
    if (!a || !b || b.t - a.t > step * 1.5 || at < a.t) continue
    const ratio = (at - a.t) / (b.t - a.t)
    frames.push({ t: out, landmarks: a.landmarks.map((p, i) => {
      const q = b.landmarks[i]
      return { x: p.x + (q.x - p.x) * ratio, y: p.y + (q.y - p.y) * ratio, z: p.z + (q.z - p.z) * ratio, visibility: Math.min(p.visibility, q.visibility), presence: 1 }
    }) })
  }
  return { ...clip, name: `${clip.name}~t${tempo}`, frames }
}

/** 产品平滑器（默认 1€ 参数）的输出，与原始帧一一对应 */
export function smoothClip(clip) {
  const filter = new OneEuroPoseFilter()
  return clip.frames.map(({ t, landmarks }) => filter.push({ timestamp: t, confidence: 1, landmarks, aspect: clip.aspect }).landmarks)
}

/** 原始观测在任意时刻的位置（相邻帧插值）；跨越缺帧或看不清时返回 null。返回宽高比校正坐标 */
export function truthAt(clip, index, at, joint) {
  const frames = clip.frames
  let k = index
  while (k + 1 < frames.length && frames[k + 1].t < at) k += 1
  const a = frames[k]
  const b = frames[k + 1]
  if (!a || !b || at < a.t || b.t - a.t > 1000 / clip.fps * 1.5) return null
  const p = a.landmarks[joint]
  const q = b.landmarks[joint]
  if (p.visibility < TRUTH_VISIBILITY || q.visibility < TRUTH_VISIBILITY) return null
  const ratio = (at - a.t) / (b.t - a.t)
  return { x: (p.x + (q.x - p.x) * ratio) * clip.aspect, y: p.y + (q.y - p.y) * ratio }
}

/** 在一个片段上跑预测器的特征提取，交给 visit(item, frameIndex)；stride = 每几帧取一次 */
export function walkClip(clip, forecaster, visit, stride = 1) {
  const smoothed = smoothClip(clip)
  forecaster.reset()
  for (let i = 0; i < clip.frames.length; i += 1) {
    if (i > 0 && clip.frames[i].t - clip.frames[i - 1].t > 1000 / clip.fps * 1.5) forecaster.reset()
    forecaster.observe(clip.frames[i].t, smoothed[i], clip.aspect)
    if (i % stride) continue
    const features = forecaster.extract()
    if (features) visit(features, i, smoothed)
  }
}

/** 块自助法（2 秒一块）配对差的均值和 95% 区间；samples = [{ block, diff }] */
export function blockBootstrap(samples, resamples = 2000, seed = 7) {
  const blocks = new Map()
  for (const { block, diff } of samples) {
    if (!blocks.has(block)) blocks.set(block, [0, 0])
    const item = blocks.get(block)
    item[0] += diff
    item[1] += 1
  }
  const list = [...blocks.values()]
  let state = seed
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const means = []
  for (let r = 0; r < resamples; r += 1) {
    let sum = 0
    let count = 0
    for (let k = 0; k < list.length; k += 1) {
      const pick = list[Math.floor(random() * list.length)]
      sum += pick[0]
      count += pick[1]
    }
    means.push(sum / count)
  }
  means.sort((a, b) => a - b)
  const total = list.reduce((acc, [sum, count]) => [acc[0] + sum, acc[1] + count], [0, 0])
  return { mean: total[0] / total[1], lo: means[Math.floor(resamples * 0.025)], hi: means[Math.floor(resamples * 0.975)], blocks: list.length }
}
