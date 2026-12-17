// 世界模型 v2 · 测试集评估（按 docs/engine/wm2-plan.json 的门槛 G1–G5 一次性评估，不调任何参数）。
//
// 用法（在 apps/platform 下）：
//   node --experimental-transform-types --no-warnings --import ./scripts/engine/ts-resolve.mjs \
//     scripts/engine/wm2/bench.mjs <landmarkDir> [--write]
//
// --write 时把结果写到 docs/engine/wm2-test.json。
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, load, mean, readClip, truthAt, walkClip, smoothClip, blockBootstrap } from './data.mjs'

const { MotionForecaster, forecastAt } = await load('src/features/worldModel/forecaster.ts')
const { WM2_FORECASTER_WEIGHTS: W } = await load('src/features/worldModel/forecasterWeights.ts')
const { GapFiller } = await load('src/features/worldModel/gapFill.ts')
const { FollowAlongMatcher, FOLLOW_ALONG_CONFIG } = await load('src/features/routines/followAlong/matcher.ts')
const { parseReferenceTrack } = await load('src/features/routines/followAlong/referenceTrack.ts')
const { OneEuroPoseFilter } = await load('src/features/pose/OneEuroFilter.ts')
const { DemoPacer } = await load('src/features/worldModel/demoPacer.ts')
const { FutureSelf, FUTURE_SELF_CONFIG } = await load('src/features/worldModel/futureSelf.ts')
const { PhaseTracker } = await load('src/features/worldModel/phase.ts')
const { ReferenceFutureModel, FUTURE_JOINTS } = await load('src/features/worldModel/referenceFuture.ts')

const PLAN = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/engine/wm2-plan.json'), 'utf8'))
const DEV = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/engine/wm2-dev.json'), 'utf8'))
const [landmarkDir, ...flags] = process.argv.slice(2)
if (!landmarkDir) {
  console.error('usage: bench.mjs <landmarkDir> [--write]')
  process.exit(2)
}
const H = W.horizonsMs
const out = { plan: PLAN.id, weights: W.id, game: {}, gates: {} }
const pct = (v) => +(v * 100).toFixed(3)

// ---- G1 / G3 / G4：真人游戏片段 ----------------------------------------------------------------------------
function benchGame(model) {
  const methods = ['model', 'hold', 'velocity', 'damped']
  const errors = Object.fromEntries(methods.map((m) => [m, H.map(() => [])]))
  const px = Object.fromEntries(methods.map((m) => [m, H.map(() => [])]))
  const diffs = { hold: H.map(() => []), velocity: H.map(() => []) }
  const inside = H.map(() => [])
  const perClip = {}
  let ms = 0
  let calls = 0
  const tau = DEV.dampedTau
  const lag100 = W.lagsMs.indexOf(100)
  for (const base of PLAN.data.testGame) {
    const clip = readClip(landmarkDir, `${base}.${model}`)
    const forecaster = new MotionForecaster(W)
    const clipErrors = Object.fromEntries(methods.map((m) => [m, H.map(() => [])]))
    walkClip(clip, forecaster, (features, index) => {
      const started = performance.now()
      const forecast = forecaster.predict(clip.aspect)
      ms += performance.now() - started
      calls += 1
      const { scale } = features.body
      for (const item of features.joints) {
        H.forEach((h, k) => {
          const truth = truthAt(clip, index, features.at + h, item.joint)
          if (!truth) return
          const p = forecast.points[k].get(item.joint)
          const v = { x: -item.fx[lag100] * scale / 100, y: -item.fy[lag100] * scale / 100 }
          const reach = tau * (1 - Math.exp(-h / tau))
          const guess = {
            model: { x: p.x * clip.aspect, y: p.y },
            hold: item.current,
            velocity: { x: item.current.x + v.x * Math.min(h, 300), y: item.current.y + v.y * Math.min(h, 300) },
            damped: { x: item.current.x + v.x * reach, y: item.current.y + v.y * reach },
          }
          const e = {}
          for (const m of methods) {
            e[m] = Math.hypot(guess[m].x - truth.x, guess[m].y - truth.y) / scale
            errors[m][k].push(e[m])
            clipErrors[m][k].push(e[m])
            px[m][k].push(e[m] * scale * clip.h)
          }
          const block = `${base}:${Math.floor(features.at / 2000)}`
          diffs.hold[k].push({ block, diff: e.model - e.hold })
          diffs.velocity[k].push({ block, diff: e.model - e.velocity })
          inside[k].push(e.model * scale <= p.radius ? 1 : 0)
        })
      }
    }, 1)
    perClip[base] = Object.fromEntries(methods.map((m) => [m, clipErrors[m].map((list) => pct(mean(list)))]))
  }
  const result = {
    horizonsMs: H,
    torsoPct: Object.fromEntries(methods.map((m) => [m, errors[m].map((list) => pct(mean(list)))])),
    pixels: Object.fromEntries(methods.map((m) => [m, px[m].map((list) => +mean(list).toFixed(2))])),
    vsHold: diffs.hold.map((list) => { const b = blockBootstrap(list); return { mean: pct(b.mean), lo: pct(b.lo), hi: pct(b.hi), blocks: b.blocks } }),
    vsVelocity: diffs.velocity.map((list) => { const b = blockBootstrap(list); return { mean: pct(b.mean), lo: pct(b.lo), hi: pct(b.hi), blocks: b.blocks } }),
    coverage90: inside.map((list) => +mean(list).toFixed(3)),
    samples: errors.model.map((list) => list.length),
    perClip,
    msPerFrame: +(ms / calls).toFixed(4),
  }
  return result
}

for (const model of ['lite', 'full']) {
  const r = benchGame(model)
  out.game[model] = r
  console.log(`\n[游戏 · ${model}] 误差（% 躯干长度），${H.join('/')} ms`)
  for (const m of ['model', 'hold', 'velocity', 'damped']) console.log(`  ${m.padEnd(8)} ${r.torsoPct[m].join(' / ')}   像素 ${r.pixels[m].join(' / ')}`)
  console.log(`  模型 − 保持 ${r.vsHold.map((d) => `${d.mean} [${d.lo}, ${d.hi}]`).join(' | ')}`)
  console.log(`  模型 − 速度 ${r.vsVelocity.map((d) => `${d.mean} [${d.lo}, ${d.hi}]`).join(' | ')}`)
  console.log(`  90% 半径覆盖 ${r.coverage90.join(' / ')}；每帧 ${r.msPerFrame} ms；样本 ${r.samples.join(' / ')}`)
  for (const [clip, row] of Object.entries(r.perClip)) console.log(`  ${clip.padEnd(11)} 模型 ${row.model.join(' / ')} | 保持 ${row.hold.join(' / ')} | 速度 ${row.velocity.join(' / ')}`)
}
const lite = out.game.lite
out.gates.G1 = [0, 1, 2].every((k) => lite.vsHold[k].hi < 0 && lite.vsVelocity[k].hi < 0)
out.gates.G3 = lite.coverage90.every((c) => c >= 0.85 && c <= 0.95)
out.gates.G4 = Math.max(out.game.lite.msPerFrame, out.game.full.msPerFrame) < 0.2

// ---- G5：短遮挡补帧（真人游戏片段 lite） --------------------------------------------------------------------
function benchGapFill() {
  const result = {}
  for (const kind of ['arms', 'frame']) {
    for (const gap of [100, 200, 300]) {
      const fill = []
      const hold = []
      const diffs = []
      let candidates = 0
      for (const base of PLAN.data.testGame) {
        const clip = readClip(landmarkDir, `${base}.lite`)
        const smoothed = smoothClip(clip)
        const filler = new GapFiller(W)
        let gapStart = 1500
        let last = null
        for (let i = 0; i < clip.frames.length; i += 1) {
          const t = clip.frames[i].t
          if (t >= gapStart + gap) { gapStart += 1500; last = null }
          const hidden = t >= gapStart && t < gapStart + gap
          const joints = kind === 'arms' ? [13, 14, 15, 16] : [0, 11, 12, 13, 14, 15, 16, 23, 24]
          if (!hidden) {
            filler.push(t, smoothed[i], clip.aspect)
            last = smoothed[i]
            continue
          }
          const input = kind === 'frame' ? null : smoothed[i].map((p, j) => joints.includes(j) ? { ...p, visibility: 0.1 } : p)
          const pushed = filler.push(t, input, clip.aspect)
          for (const joint of joints) {
            const truth = clip.frames[i].landmarks[joint]
            const before = last?.[joint]
            if (truth.visibility < 0.6 || !before || before.visibility < 0.5) continue
            candidates += 1
            if (!pushed.filled.has(joint)) continue
            const p = pushed.landmarks[joint]
            const k = clip.aspect
            const scale = clip.h
            const ef = Math.hypot((p.x - truth.x) * k, p.y - truth.y) * scale
            const eh = Math.hypot((before.x - truth.x) * k, before.y - truth.y) * scale
            fill.push(ef)
            hold.push(eh)
            diffs.push({ block: `${base}:${gapStart}`, diff: ef - eh })
          }
        }
      }
      const b = blockBootstrap(diffs)
      result[`${kind}${gap}`] = { fillPx: +mean(fill).toFixed(2), holdPx: +mean(hold).toFixed(2), diff: { mean: +b.mean.toFixed(2), lo: +b.lo.toFixed(2), hi: +b.hi.toFixed(2) }, filledRate: +(fill.length / candidates).toFixed(3), samples: fill.length }
      console.log(`  ${kind === 'arms' ? '手臂被挡' : '整帧丢失'} ${gap} ms | 补帧 ${result[`${kind}${gap}`].fillPx} px vs 停在原处 ${result[`${kind}${gap}`].holdPx} px | 差 ${b.mean.toFixed(2)} [${b.lo.toFixed(2)}, ${b.hi.toFixed(2)}] | 补上比例 ${result[`${kind}${gap}`].filledRate}`)
    }
  }
  return result
}
console.log('\n[短遮挡补帧 · 游戏 lite] 遮挡期间各帧误差（像素，片段画面）')
out.gapFill = benchGapFill()
out.gates.G5 = Object.values(out.gapFill).every((r) => r.diff.hi < 0)

// ---- G2：功法闭环（v1 同一套仿真，“自己”那一项换成 v2 预测） -------------------------------------------------
const CASES = { bdj: { clip: 'dh_bdj', track: 'baduanjin', offset: 30 }, tjq: { clip: 'dh_tjq', track: 'taijiquan', offset: 60 } }
const toLandmarks = (points) => points.map(({ x, y, z, visibility }) => ({ x, y, z, visibility, presence: 1 }))
const trackCache = new Map()
function referenceTrack(name) {
  if (!trackCache.has(name)) trackCache.set(name, parseReferenceTrack(JSON.parse(fs.readFileSync(path.join(ROOT, `public/assets/routines/${name}-standard.pose.json`), 'utf8'))))
  return trackCache.get(name)
}
const AHEAD = [300, 600, 1000]
function simulate({ name, model, scenario, tempo, lag = 0.4, seconds = 60 }) {
  const config = CASES[name]
  const data = readClip(landmarkDir, `${config.clip}.${model}`)
  const byIndex = (referenceSeconds) => data.frames[Math.round((referenceSeconds - config.offset) * data.fps)]?.landmarks ?? null
  const track = referenceTrack(config.track)
  const matcher = new FollowAlongMatcher(track)
  const filter = new OneEuroPoseFilter()
  const phase = new PhaseTracker()
  const future = new ReferenceFutureModel()
  const pacer = new DemoPacer()
  const forecaster = new MotionForecaster(W)
  let video = config.offset + 2
  let user = config.offset + 2
  let rate = 1
  let lastEvaluation = -Infinity
  const videoHistory = []
  const errors = Object.fromEntries(AHEAD.flatMap((ahead) => ['blend', 'wm2', 'forecast'].map((m) => [m + ahead, []])))
  const pending = []
  let previous
  const dt = 1000 / 30
  for (let t = 0; t < seconds * 1000; t += dt) {
    if (scenario === 'tempo') user += tempo * dt / 1000
    else {
      const target = videoHistory.find((item) => item.t >= t - lag * 1000)?.video ?? video
      user = Math.min(target, user + tempo * dt / 1000)
    }
    video += rate * dt / 1000
    videoHistory.push({ t, video })
    if (videoHistory.length > 60) videoHistory.shift()
    const raw = byIndex(user)
    if (!raw) break
    const observed = { timestamp: t, confidence: 1, landmarks: toLandmarks(raw), aspect: data.aspect }
    const smoothed = filter.push(observed)
    forecaster.observe(t, smoothed.landmarks, data.aspect)
    for (let k = pending.length - 1; k >= 0; k -= 1) {
      const item = pending[k]
      if (t < item.due) continue
      pending.splice(k, 1)
      for (const joint of FUTURE_JOINTS) {
        const truth = observed.landmarks[joint]
        if (truth.visibility < 0.6) continue
        for (const [method, points] of Object.entries(item.predictions)) {
          const point = points.get(joint)
          if (point) errors[method + item.ahead].push(Math.hypot((point.x - truth.x) * data.w, (point.y - truth.y) * data.h))
        }
      }
    }
    if (t - lastEvaluation < 100) continue
    lastEvaluation = t
    const confidence = smoothed.landmarks.reduce((sum, point) => sum + point.visibility, 0) / 33
    const result = matcher.evaluate({ landmarks: smoothed.landmarks, confidence, aspect: data.aspect }, video, t)
    phase.observe(t, result)
    rate = pacer.update(t, result).rate
    const estimate = phase.estimate(t, rate)
    if (estimate && t > 3000 && Math.round(t / 100) % 3 === 0 && previous) {
      const futures = future.predict({ track, phase: estimate.phase, tempo: estimate.tempo, mirrored: result.mirrored, user: smoothed.landmarks, aspect: data.aspect }, AHEAD)
      const learned = forecaster.predict(data.aspect)
      AHEAD.forEach((ahead, index) => {
        const reference = futures?.[index]?.points
        if (!reference || !learned) return
        const span = t - previous.t
        const weight = 1 - Math.exp(-ahead / FUTURE_SELF_CONFIG.referenceBlendMs)
        const extrapolate = Math.min(ahead, FUTURE_SELF_CONFIG.velocityCapMs)
        const blend = new Map()
        const wm2 = new Map()
        const forecastOnly = new Map()
        for (const [joint, point] of reference) {
          const now = smoothed.landmarks[joint]
          const before = previous.landmarks[joint]
          const v = { x: (now.x - before.x) / span, y: (now.y - before.y) / span }
          const own = { x: now.x + v.x * extrapolate, y: now.y + v.y * extrapolate }
          const f = forecastAt(learned, ahead, joint)
          blend.set(joint, { x: weight * point.x + (1 - weight) * own.x, y: weight * point.y + (1 - weight) * own.y })
          // 预测器没给这个点时，与产品一致退回速度外推
          const mine = f ?? own
          wm2.set(joint, { x: weight * point.x + (1 - weight) * mine.x, y: weight * point.y + (1 - weight) * mine.y })
          if (f) forecastOnly.set(joint, f)
        }
        pending.push({ due: t + ahead, ahead, predictions: { blend, wm2, forecast: forecastOnly } })
      })
    }
    previous = { t, landmarks: smoothed.landmarks }
  }
  return Object.fromEntries(Object.entries(errors).map(([key, list]) => [key, mean(list)]))
}

function benchRoutine(model) {
  const scenarios = [['tempo', 1], ['follower', 1], ['tempo', 0.8], ['tempo', 0.65], ['follower', 0.7]]
  const runs = []
  for (const name of Object.keys(CASES)) for (const [scenario, tempo] of scenarios) runs.push(simulate({ name, model, scenario, tempo }))
  const row = {}
  for (const ahead of AHEAD) for (const m of ['blend', 'wm2', 'forecast']) row[m + ahead] = +mean(runs.map((r) => r[m + ahead])).toFixed(2)
  return row
}
out.routine = {}
for (const model of ['full', 'lite']) {
  const row = benchRoutine(model)
  out.routine[model] = row
  console.log(`\n[功法 · 未来的我 · ${model}] 像素误差（片段画面 534×480），调速开，10 个场景平均`)
  for (const ahead of AHEAD) console.log(`  ${ahead} ms | v1 混合 ${row['blend' + ahead]} | v2 混合 ${row['wm2' + ahead]} | 只用 v2 预测 ${row['forecast' + ahead]}`)
}
out.gates.G2 = AHEAD.every((ahead) => out.routine.full['wm2' + ahead] <= out.routine.full['blend' + ahead] * 1.02)

// ---- 提前提醒（只报告，不设门槛，不调阈值） ------------------------------------------------------------------
function benchRisk(options) {
  const threshold = FOLLOW_ALONG_CONFIG.mismatchRegionScore
  const total = { shown: 0, hit: 0, base: 0, baseCount: 0, onsets: 0, warned: 0 }
  const regions = ['arms', 'torso', 'legs']
  for (const name of Object.keys(CASES)) {
    for (const tempo of [1, 0.85]) {
      const config = CASES[name]
      const data = readClip(landmarkDir, `${config.clip}.full`)
      const track = referenceTrack(config.track)
      const matcher = new FollowAlongMatcher(track)
      const filter = new OneEuroPoseFilter()
      const futureSelf = new FutureSelf(options)
      let position = config.offset + 2
      let lastEvaluation = -Infinity
      const evaluations = []
      const views = []
      for (let t = 0; t < 70_000; t += 1000 / 30) {
        position += tempo / 30
        const raw = data.frames[Math.round((position - config.offset) * data.fps)]?.landmarks
        if (!raw) break
        const smoothed = filter.push({ timestamp: t, confidence: 1, landmarks: raw, aspect: data.aspect })
        if (t - lastEvaluation >= 100) {
          lastEvaluation = t
          const confidence = smoothed.landmarks.reduce((sum, point) => sum + point.visibility, 0) / 33
          const result = matcher.evaluate({ landmarks: smoothed.landmarks, confidence, aspect: data.aspect }, position, t)
          futureSelf.observeMatch(t, result)
          evaluations.push({ t, result })
        }
        const view = futureSelf.predict({ now: t, track, landmarks: smoothed.landmarks, aspect: data.aspect, mirrored: futureSelf.mirrored, fallbackTempo: tempo })
        if (view) views.push({ t, view })
      }
      for (const evaluation of evaluations) {
        const view = views.find((item) => item.t >= evaluation.t)?.view
        const later = evaluations.filter((item) => item.t >= evaluation.t + 500 && item.t <= evaluation.t + 1500)
        for (const region of regions) {
          const now = evaluation.result.regionScores[region]
          if (now === null || now < threshold) continue
          const happened = later.some((item) => item.result.regionScores[region] !== null && item.result.regionScores[region] < threshold)
          total.baseCount += 1
          if (happened) total.base += 1
          if (view?.risks.includes(region)) { total.shown += 1; if (happened) total.hit += 1 }
        }
      }
      for (let k = 1; k < evaluations.length; k += 1) {
        for (const region of regions) {
          const before = evaluations[k - 1].result.regionScores[region]
          const after = evaluations[k].result.regionScores[region]
          if (before === null || after === null || before < threshold || after >= threshold) continue
          total.onsets += 1
          const at = evaluations[k].t
          if (views.some((item) => item.t >= at - 1500 && item.t <= at - 300 && item.view.risks.includes(region))) total.warned += 1
        }
      }
    }
  }
  return { shown: total.shown, precision: +(total.hit / total.shown).toFixed(3), base: +(total.base / total.baseCount).toFixed(3), onsets: total.onsets, recall: +(total.warned / total.onsets).toFixed(3) }
}
out.risk = { v1: benchRisk({}), v2: benchRisk({ forecaster: W }) }
console.log('\n[提前提醒 · 功法 full，1.0× 与 0.85×]（只报告）')
for (const [key, r] of Object.entries(out.risk)) console.log(`  ${key} 亮起 ${r.shown} 次，0.5–1.5 s 内真的对不上 ${(r.precision * 100).toFixed(0)}%（随机基线 ${(r.base * 100).toFixed(0)}%）；${r.onsets} 次变差中提前亮过 ${(r.recall * 100).toFixed(0)}%`)

console.log('\n[门槛]', JSON.stringify(out.gates))
if (flags.includes('--write')) {
  fs.writeFileSync(path.join(ROOT, 'docs/engine/wm2-test.json'), `${JSON.stringify(out, null, 1)}\n`)
  console.log('已写 docs/engine/wm2-test.json')
}
