// 同一批关键点：旧平滑（中值 5 帧 + EMA） vs 1€，测延迟、静止抖动、运动噪声、跟随误差。
// 用法（在 apps/platform 下）：
//   node --experimental-transform-types scripts/engine/pose-smoothing-bench.mjs <关键点目录> [1€参数JSON]
// 关键点目录里每段一个 <名字>.<lite|full>.json，由 extract-landmarks.py 生成；
// 真人片段的关键点只留在本机，不进仓库。说明见 docs/engine/ENGINE_V2_SMOOTHING.md。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const platform = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const LM = path.resolve(process.argv[2] ?? 'landmarks')
const imp = (rel) => import(pathToFileURL(path.join(platform, rel)).href)
const { PoseFilter } = await imp('src/features/pose/PoseFilter.ts')
const { OneEuroPoseFilter, DEFAULT_ONE_EURO_CONFIG, GESTURE_ONE_EURO_CONFIG } = await imp('src/features/pose/OneEuroFilter.ts')
const override = process.argv[3] ? JSON.parse(process.argv[3]) : null
const only = process.env.CLIPS ? process.env.CLIPS.split(',') : null
const clips = fs.readdirSync(LM).filter((f) => /^[a-z0-9_-]+\.(lite|full)\.json$/i.test(f)).filter((f) => !only || only.some((o) => f.startsWith(o)))
const KEYS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]

function frames(data) {
  return data.frames.map(([t, l, w]) => (l ? {
    timestamp: t,
    landmarks: l.map(([x, y, z, v]) => ({ x, y, z, visibility: v, presence: 1 })),
    worldLandmarks: w ? w.map(([x, y, z, v]) => ({ x, y, z, visibility: v, presence: 1 })) : undefined,
    confidence: 1,
  } : null))
}

function run(make, fr) {
  const f = make()
  return fr.map((frame) => (frame ? f.push(frame) : (f.reset?.(), null)))
}

// 零相位高斯平滑作“真值代理”（只在连续段内）
function gauss(series, sigma) {
  const r = Math.ceil(sigma * 3); const k = []
  for (let i = -r; i <= r; i++) k.push(Math.exp(-(i * i) / (2 * sigma * sigma)))
  return series.map((v, i) => {
    if (v == null) return null
    let s = 0, n = 0
    for (let j = -r; j <= r; j++) { const u = series[i + j]; if (u != null) { s += u * k[j + r]; n += k[j + r] } }
    return s / n
  })
}

function angle2d(a, b, c, w, h) {
  const ax = (a.x - b.x) * w, ay = (a.y - b.y) * h, cx = (c.x - b.x) * w, cy = (c.y - b.y) * h
  const d = Math.hypot(ax, ay) * Math.hypot(cx, cy); if (d < 1e-9) return null
  return Math.acos(Math.max(-1, Math.min(1, (ax * cx + ay * cy) / d))) * 180 / Math.PI
}
function angle2dRaw(a, b, c) { return angle2d(a, b, c, 1, 1) }
function angle3d(a, b, c) {
  const ax = a.x - b.x, ay = a.y - b.y, az = a.z - b.z, cx = c.x - b.x, cy = c.y - b.y, cz = c.z - b.z
  const d = Math.hypot(ax, ay, az) * Math.hypot(cx, cy, cz); if (d < 1e-9) return null
  return Math.acos(Math.max(-1, Math.min(1, (ax * cx + ay * cy + az * cz) / d))) * 180 / Math.PI
}

function lagOf(ref, out, mask, dtMs) {
  // 求 τ 使 out(t) ≈ ref(t-τ) 误差最小；亚帧线性插值
  let best = { tau: 0, err: Infinity }
  for (let tau = 0; tau <= 300; tau += 2) {
    const sh = tau / dtMs; const i0 = Math.floor(sh); const fr = sh - i0
    let s = 0, n = 0
    for (let i = 0; i < out.length; i++) {
      if (!mask[i] || out[i] == null) continue
      const a = ref[i - i0], b = ref[i - i0 - 1]
      if (a == null || b == null) continue
      const r = a * (1 - fr) + b * fr
      s += (out[i] - r) ** 2; n++
    }
    if (n > 20 && s / n < best.err) best = { tau, err: s / n }
  }
  return best.tau
}

const variants = {
  v1: () => new PoseFilter(),
  v2: () => new OneEuroPoseFilter(override ?? DEFAULT_ONE_EURO_CONFIG),
  v1g: () => new PoseFilter({ medianWindow: 3, emaAlpha: 0.5 }),
  v2g: () => new OneEuroPoseFilter(process.env.GOVR ? JSON.parse(process.env.GOVR) : GESTURE_ONE_EURO_CONFIG),
}

const rows = []
for (const file of clips) {
  const data = JSON.parse(fs.readFileSync(path.join(LM, file), 'utf8'))
  const { w, h } = data; const dt = 1000 / data.fps
  const fr = frames(data)
  const outs = Object.fromEntries(Object.entries(variants).map(([k, m]) => [k, run(m, fr)]))
  const res = { clip: file.replace('.json', '') }
  const keyStats = {}
  for (const k of Object.keys(variants)) keyStats[k] = { lag: [], jit: [], rmse: [], mn: [] }
  keyStats.raw = { jit: [] }
  for (const key of KEYS) {
    const vis = fr.map((f) => f && f.landmarks[key].visibility > 0.6)
    if (vis.filter(Boolean).length < fr.length * 0.5) continue
    for (const axis of ['x', 'y']) {
      const scale = axis === 'x' ? w : h
      const raw = fr.map((f, i) => (f && vis[i] ? f.landmarks[key][axis] * scale : null))
      const proxy = gauss(raw, 2)
      const speed = proxy.map((v, i) => (v != null && proxy[i - 1] != null && proxy[i + 1] != null ? Math.abs(proxy[i + 1] - proxy[i - 1]) / 2 * 1000 / dt : null))
      const moving = speed.map((s) => s != null && s > 60) // px/s
      const still = speed.map((s, i) => s != null && s < 8 && speed[i - 1] != null && speed[i - 1] < 8)
      const jitter = (series) => { let s = 0, n = 0; for (let i = 1; i < series.length; i++) if (still[i] && series[i] != null && series[i - 1] != null) { s += (series[i] - series[i - 1]) ** 2; n++ } return n > 15 ? Math.sqrt(s / n) : null }
      const rj = jitter(raw); if (rj != null) keyStats.raw.jit.push(rj)
      for (const k of Object.keys(variants)) {
        const o = outs[k].map((f, i) => (f && vis[i] ? f.landmarks[key][axis] * scale : null))
        if (moving.filter(Boolean).length > 20) keyStats[k].lag.push(lagOf(raw, o, moving, dt))
        const j = jitter(o); if (j != null) keyStats[k].jit.push(j)
        let s = 0, n = 0; for (let i = 0; i < o.length; i++) if (o[i] != null && proxy[i] != null) { s += (o[i] - proxy[i]) ** 2; n++ }
        if (n) keyStats[k].rmse.push(Math.sqrt(s / n))
        // 运动中的高频噪声：二阶差分相对真值代理的残差
        let q = 0, m2 = 0
        for (let i = 1; i < o.length - 1; i++) if (moving[i] && o[i - 1] != null && o[i] != null && o[i + 1] != null && proxy[i - 1] != null && proxy[i + 1] != null) { q += ((o[i + 1] - 2 * o[i] + o[i - 1]) - (proxy[i + 1] - 2 * proxy[i] + proxy[i - 1])) ** 2; m2++ }
        if (m2 > 20) keyStats[k].mn.push(Math.sqrt(q / m2))
      }
    }
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN }
  const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN
  res.rawJit = mean(keyStats.raw.jit)
  for (const k of Object.keys(variants)) { res[k + 'Lag'] = med(keyStats[k].lag); res[k + 'Jit'] = mean(keyStats[k].jit); res[k + 'Rmse'] = mean(keyStats[k].rmse); res[k + 'MoveNoise'] = mean(keyStats[k].mn) }

  // 角度：左右肩外展（髋-肩-肘），只在全身可见片段
  const angStats = { raw: [], v1: [], v2: [], v2w: [], rawW: [] }
  const hipsOk = fr.filter((f) => f && f.landmarks[23].visibility > 0.6 && f.landmarks[24].visibility > 0.6).length > fr.length * 0.5
  if (hipsOk) {
    for (const [hip, sh, el] of [[23, 11, 13], [24, 12, 14]]) {
      const series = (src, getter) => src.map((f) => (f && f.landmarks[hip].visibility > 0.6 && f.landmarks[el].visibility > 0.6 ? getter(f) : null))
      const raw2 = series(fr, (f) => angle2d(f.landmarks[hip], f.landmarks[sh], f.landmarks[el], w, h))
      const proxy = gauss(raw2, 2)
      const speed = proxy.map((v, i) => (v != null && proxy[i - 1] != null && proxy[i + 1] != null ? Math.abs(proxy[i + 1] - proxy[i - 1]) / 2 * 1000 / dt : null))
      const moving = speed.map((s) => s != null && s > 30)
      const still = speed.map((s, i) => s != null && s < 3 && speed[i - 1] != null && speed[i - 1] < 3)
      const jit = (s) => { let a = 0, n = 0; for (let i = 1; i < s.length; i++) if (still[i] && s[i] != null && s[i - 1] != null) { a += (s[i] - s[i - 1]) ** 2; n++ } return n > 15 ? Math.sqrt(a / n) : null }
      const v1a = series(outs.v1, (f) => angle2d(f.landmarks[hip], f.landmarks[sh], f.landmarks[el], w, h))
      const v2a = series(outs.v2, (f) => angle2d(f.landmarks[hip], f.landmarks[sh], f.landmarks[el], w, h))
      const v2w = series(outs.v2, (f) => f.worldLandmarks && angle3d(f.worldLandmarks[hip], f.worldLandmarks[sh], f.worldLandmarks[el]))
      const rawW = series(fr, (f) => f.worldLandmarks && angle3d(f.worldLandmarks[hip], f.worldLandmarks[sh], f.worldLandmarks[el]))
      const n2 = series(fr, (f) => angle2dRaw(f.landmarks[hip], f.landmarks[sh], f.landmarks[el]))
      angStats.raw.push(jit(raw2)); angStats.v1.push(jit(v1a)); angStats.v2.push(jit(v2a)); angStats.v2w.push(jit(v2w)); angStats.rawW.push(jit(rawW))
      res.angLagV1 = lagOf(raw2, v1a, moving, dt); res.angLagV2 = lagOf(raw2, v2a, moving, dt)
      // 2D（像素） vs 3D（模型三维）一致性；以及旧代码的“归一化坐标”2D 与像素 2D 的差
      const diff = (a, b) => { const d = []; for (let i = 0; i < a.length; i++) if (a[i] != null && b[i] != null) d.push(Math.abs(a[i] - b[i])); d.sort((x, y) => x - y); return d.length ? [d[Math.floor(d.length / 2)], d[Math.floor(d.length * 0.9)]] : [NaN, NaN] }
      res['d3vs2_' + sh] = diff(rawW, raw2).map((v) => v.toFixed(1)).join('/')
      res['dNormVsPx_' + sh] = diff(n2, raw2).map((v) => v.toFixed(1)).join('/')
    }
    const m = (a) => mean(a.filter((v) => v != null))
    Object.assign(res, { angJitRaw: m(angStats.raw), angJitV1: m(angStats.v1), angJitV2: m(angStats.v2), angJitV2w: m(angStats.v2w), angJitRawW: m(angStats.rawW) })
  }
  rows.push(res)
}
const fmt = (v) => (typeof v === 'number' ? (Number.isNaN(v) ? '-' : v.toFixed(v < 10 ? 2 : 0)) : v)
if (process.env.JSON) console.log(JSON.stringify(rows))
else for (const r of rows) console.log(Object.entries(r).map(([k, v]) => `${k}=${fmt(v)}`).join(' '))
