// 世界模型 v1 离线评估（示范等你 / 未来的我 / siMLPe 对照）。
//
// 用法（在 apps/platform 下）：
//   node --experimental-transform-types --no-warnings --import ./scripts/engine/ts-resolve.mjs \
//     scripts/engine/world-model-bench.mjs <landmarkDir> [simlpe|loop|risk|all]
//
// <landmarkDir> 是 extract-landmarks.py 的输出目录（每段视频一个 JSON，帧为 [t, 画面点, 三维点]）。
// loop / risk 需要两段数字人片段：dh_bdj.full.json（八段锦数字人 30 s 起）与 dh_tjq.full.json（太极拳 60 s 起），
// 数字人视频按参考时间轴对齐，所以“片段时间 + 起点”就是标准轨迹时间；数字人与标准视频不是同一个人，
// 两者的差异就是真实的“跟练者 vs 示范”差异。变速（0.8×、0.65× 等）是对片段重采样得到的合成场景。
// 真人画面与关键点只在本机，不进仓库。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const load = (relative) => import(pathToFileURL(path.join(ROOT, relative)).href)
const { FollowAlongMatcher, FOLLOW_ALONG_CONFIG } = await load('src/features/routines/followAlong/matcher.ts')
const { parseReferenceTrack } = await load('src/features/routines/followAlong/referenceTrack.ts')
const { OneEuroPoseFilter } = await load('src/features/pose/OneEuroFilter.ts')
const { DemoPacer } = await load('src/features/worldModel/demoPacer.ts')
const { FutureSelf, FUTURE_SELF_CONFIG } = await load('src/features/worldModel/futureSelf.ts')
const { PhaseTracker } = await load('src/features/worldModel/phase.ts')
const { ReferenceFutureModel, FUTURE_JOINTS } = await load('src/features/worldModel/referenceFuture.ts')
const { SiMLPeRuntime, mediaPipeWorldToSiMLPe } = await load('src/features/worldModel/simlpe.ts')

const [landmarkDir, mode = 'all'] = process.argv.slice(2)
if (!landmarkDir) {
  console.error('usage: world-model-bench.mjs <landmarkDir> [simlpe|loop|risk|all]')
  process.exit(2)
}
const readClip = (name) => JSON.parse(fs.readFileSync(path.join(landmarkDir, `${name}.json`), 'utf8'))
const toLandmarks = (points) => points.map(([x, y, z, visibility]) => ({ x, y, z, visibility, presence: 1 }))
const mean = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : NaN
const CASES = {
  bdj: { clip: 'dh_bdj.full', track: 'baduanjin', offset: 30 },
  tjq: { clip: 'dh_tjq.full', track: 'taijiquan', offset: 60 },
}
const trackCache = new Map()
function referenceTrack(name) {
  if (!trackCache.has(name)) {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, `public/assets/routines/${name}-standard.pose.json`), 'utf8'))
    trackCache.set(name, parseReferenceTrack(raw))
  }
  return trackCache.get(name)
}

// ---- siMLPe：在它自己的三维空间（米）里，与“保持当前姿态”“匀速外推”比较 -------------------------------------
async function benchSiMLPe() {
  const weightsModule = await import(pathToFileURL(path.join(ROOT, '../poseverse/js/simlpe-h36m-weights.js')).href)
  const bytes = Buffer.from(weightsModule.SIMLPE_WEIGHTS_BASE64, 'base64')
  const runtime = new SiMLPeRuntime(weightsModule.SIMLPE_MODEL_INFO, new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)))
  const clips = fs.readdirSync(landmarkDir).filter((name) => name.endsWith('.full.json')).map((name) => name.slice(0, -5))
  const joints = [13, 14, 18, 19, 0, 1, 4, 5] // 左肘、左腕、右肘、右腕、右膝、右踝、左膝、左踝
  const horizons = [2, 4, 9] // 第 3、5、10 帧 = 120、200、400 ms
  console.log('\n[siMLPe] 平均关节误差（厘米），siMLPe 空间，25 Hz')
  for (const clip of clips) {
    const data = readClip(clip)
    const vectors = data.frames.map(([, , world]) => world ? mediaPipeWorldToSiMLPe(toLandmarks(world)) : null)
    const end = data.frames.at(-1)[0]
    const series = []
    for (let t = 0; t <= end; t += 40) {
      const index = Math.floor(t * data.fps / 1000)
      const a = vectors[index]
      const b = vectors[index + 1]
      if (!a || !b) { series.push(null); continue }
      const ratio = t * data.fps / 1000 - index
      series.push(a.map((value, k) => value + (b[k] - value) * ratio))
    }
    const errors = { hold: horizons.map(() => []), velocity: horizons.map(() => []), siMLPe: horizons.map(() => []) }
    let inference = 0
    let calls = 0
    for (let i = 50; i + 10 < series.length; i += 5) {
      const history = series.slice(i - 50, i)
      if (history.some((value) => !value) || series.slice(i, i + 10).some((value) => !value)) continue
      const motion = new Float32Array(50 * 66)
      history.forEach((vector, k) => motion.set(vector, k * 66))
      const started = performance.now()
      const predicted = runtime.predict(motion)
      inference += performance.now() - started
      calls += 1
      const last = history[49]
      const previous = history[48]
      horizons.forEach((h, hi) => {
        const truth = series[i + h]
        for (const joint of joints) {
          const error = (value) => Math.hypot(...[0, 1, 2].map((axis) => value(joint * 3 + axis) - truth[joint * 3 + axis]))
          errors.hold[hi].push(error((q) => last[q]))
          errors.velocity[hi].push(error((q) => last[q] + (last[q] - previous[q]) * (h + 1)))
          errors.siMLPe[hi].push(error((q) => predicted[h * 66 + q]))
        }
      })
    }
    if (!calls) continue
    const row = horizons.map((h, hi) => `${(h + 1) * 40}ms 保持 ${(mean(errors.hold[hi]) * 100).toFixed(1)} 匀速 ${(mean(errors.velocity[hi]) * 100).toFixed(1)} siMLPe ${(mean(errors.siMLPe[hi]) * 100).toFixed(1)}`)
    console.log(clip.padEnd(16), row.join(' | '), `| 推理 ${(inference / calls).toFixed(1)} ms`)
  }
}

// ---- 闭环：比对器 + 示范等你 + 未来身影（参考条件），用户为变速的数字人 ----------------------------------------
const AHEAD = [300, 600, 1000]
function simulate({ name, scenario, tempo, pace, lag = 0.4, seconds = 60 }) {
  const config = CASES[name]
  const data = readClip(config.clip)
  const aspect = data.w / data.h
  const track = referenceTrack(config.track)
  const userAt = (referenceSeconds) => data.frames[Math.round((referenceSeconds - config.offset) * data.fps)]?.[1] ?? null
  const matcher = new FollowAlongMatcher(track)
  const filter = new OneEuroPoseFilter()
  const phase = new PhaseTracker()
  const future = new ReferenceFutureModel()
  const pacer = new DemoPacer()
  let video = config.offset + 2
  let user = config.offset + 2
  let rate = 1
  let lastEvaluation = -Infinity
  const videoHistory = []
  const methods = ['hold', 'velocity', 'reference', 'blend']
  const errors = Object.fromEntries(AHEAD.flatMap((ahead) => methods.map((method) => [method + ahead, []])))
  const offsets = []
  const rates = []
  const statuses = {}
  const pending = []
  let previous
  const dt = 1000 / 30
  for (let t = 0; t < seconds * 1000; t += dt) {
    if (scenario === 'tempo') user += tempo * dt / 1000
    else {
      // 跟随者：跟着 lag 秒前的视频做，自己最快只能 tempo 倍速
      const target = videoHistory.find((item) => item.t >= t - lag * 1000)?.video ?? video
      user = Math.min(target, user + tempo * dt / 1000)
    }
    video += rate * dt / 1000
    videoHistory.push({ t, video })
    if (videoHistory.length > 60) videoHistory.shift()
    const raw = userAt(user)
    if (!raw) break
    const observed = { timestamp: t, confidence: 1, landmarks: toLandmarks(raw) }
    const smoothed = filter.push(observed)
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
    const result = matcher.evaluate({ landmarks: smoothed.landmarks, confidence, aspect }, video, t)
    statuses[result.status] = (statuses[result.status] ?? 0) + 1
    phase.observe(t, result)
    if (pace) rate = pacer.update(t, result).rate
    offsets.push(user - video)
    rates.push(rate)
    const estimate = phase.estimate(t, rate)
    if (estimate && t > 3000 && Math.round(t / 100) % 3 === 0 && previous) {
      const futures = future.predict({ track, phase: estimate.phase, tempo: estimate.tempo, mirrored: result.mirrored, user: smoothed.landmarks, aspect }, AHEAD)
      AHEAD.forEach((ahead, index) => {
        const span = t - previous.t
        const velocity = (joint) => ({ x: (smoothed.landmarks[joint].x - previous.landmarks[joint].x) / span, y: (smoothed.landmarks[joint].y - previous.landmarks[joint].y) / span })
        const extrapolate = Math.min(ahead, FUTURE_SELF_CONFIG.velocityCapMs)
        const predictions = {
          hold: new Map(FUTURE_JOINTS.map((joint) => [joint, smoothed.landmarks[joint]])),
          velocity: new Map(FUTURE_JOINTS.map((joint) => {
            const v = velocity(joint)
            return [joint, { x: smoothed.landmarks[joint].x + v.x * extrapolate, y: smoothed.landmarks[joint].y + v.y * extrapolate }]
          })),
        }
        const reference = futures?.[index]?.points
        if (reference) {
          predictions.reference = reference
          const weight = 1 - Math.exp(-ahead / FUTURE_SELF_CONFIG.referenceBlendMs)
          predictions.blend = new Map([...reference].map(([joint, point]) => {
            const own = predictions.velocity.get(joint)
            return [joint, { x: weight * point.x + (1 - weight) * own.x, y: weight * point.y + (1 - weight) * own.y }]
          }))
        }
        pending.push({ due: t + ahead, ahead, predictions })
      })
    }
    previous = { t, landmarks: smoothed.landmarks }
  }
  const averageRate = mean(rates)
  const summary = { name, scenario, tempo, pace, absOffset: mean(offsets.map(Math.abs)), endOffset: offsets.at(-1), averageRate, minRate: Math.min(...rates), rateSd: Math.sqrt(mean(rates.map((value) => (value - averageRate) ** 2))), statuses }
  for (const key of Object.keys(errors)) summary[key] = mean(errors[key])
  return summary
}

function benchLoop() {
  const scenarios = [['tempo', 1], ['follower', 1], ['tempo', 0.8], ['tempo', 0.65], ['follower', 0.7]]
  console.log('\n[示范等你] 用户 − 视频 的时间差（秒）与倍速；变速为合成场景')
  const all = []
  for (const name of Object.keys(CASES)) {
    for (const [scenario, tempo] of scenarios) {
      for (const pace of [false, true]) {
        const result = simulate({ name, scenario, tempo, pace })
        all.push(result)
        const status = Object.entries(result.statuses).map(([key, value]) => `${key}:${value}`).join(' ')
        console.log(`${name} ${scenario.padEnd(8)} ${tempo.toFixed(2)}× 调速${pace ? '开' : '关'} | |差| ${result.absOffset.toFixed(2)} 末 ${result.endOffset.toFixed(2)} | 倍速 均 ${result.averageRate.toFixed(2)} 最低 ${result.minRate.toFixed(2)} 波动 ${result.rateSd.toFixed(3)} | ${status}`)
      }
    }
  }
  console.log('\n[未来的我] 预测位置误差（像素，片段画面 532×480），调速开，所有场景平均')
  const paced = all.filter((result) => result.pace)
  for (const ahead of AHEAD) {
    console.log(`${ahead} ms | 保持 ${mean(paced.map((r) => r['hold' + ahead])).toFixed(1)} 匀速 ${mean(paced.map((r) => r['velocity' + ahead])).toFixed(1)} 标准动作 ${mean(paced.map((r) => r['reference' + ahead])).toFixed(1)} 混合(产品) ${mean(paced.map((r) => r['blend' + ahead])).toFixed(1)}`)
  }
}

// ---- 提前提醒：亮起后 0.5–1.5 s 内该部位是否真的低于差异阈值 --------------------------------------------------
function benchRisk() {
  const threshold = FOLLOW_ALONG_CONFIG.mismatchRegionScore
  const total = { shown: 0, hit: 0, base: 0, baseCount: 0, onsets: 0, warned: 0, ghostErrors: [], ms: 0, calls: 0 }
  const regions = ['arms', 'torso', 'legs']
  for (const name of Object.keys(CASES)) {
    for (const tempo of [1, 0.85]) {
      const config = CASES[name]
      const data = readClip(config.clip)
      const aspect = data.w / data.h
      const track = referenceTrack(config.track)
      const matcher = new FollowAlongMatcher(track)
      const filter = new OneEuroPoseFilter()
      const futureSelf = new FutureSelf()
      let position = config.offset + 2
      let lastEvaluation = -Infinity
      const evaluations = []
      const views = []
      for (let t = 0; t < 70_000; t += 1000 / 30) {
        position += tempo / 30
        const raw = data.frames[Math.round((position - config.offset) * data.fps)]?.[1]
        if (!raw) break
        const smoothed = filter.push({ timestamp: t, confidence: 1, landmarks: toLandmarks(raw) })
        if (t - lastEvaluation >= 100) {
          lastEvaluation = t
          const confidence = smoothed.landmarks.reduce((sum, point) => sum + point.visibility, 0) / 33
          // 视频与用户同速（相当于示范已经跟上用户），只看未来身影
          const result = matcher.evaluate({ landmarks: smoothed.landmarks, confidence, aspect }, position, t)
          futureSelf.observeMatch(t, result)
          evaluations.push({ t, result })
        }
        const started = performance.now()
        const view = futureSelf.predict({ now: t, track, landmarks: smoothed.landmarks, aspect, mirrored: futureSelf.mirrored, fallbackTempo: tempo })
        total.ms += performance.now() - started
        total.calls += 1
        if (view) views.push({ t, view, position })
      }
      for (const { t, view, position: at } of views.filter((_, index) => index % 10 === 0)) {
        const truth = data.frames[Math.round((at + tempo * view.aheadMs / 1000 - config.offset) * data.fps)]?.[1]
        if (!truth) continue
        for (const [joint, point] of view.points) if (truth[joint][3] >= 0.6) total.ghostErrors.push(Math.hypot((point.x - truth[joint][0]) * data.w, (point.y - truth[joint][1]) * data.h))
        void t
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
          if (view?.risks.includes(region)) {
            total.shown += 1
            if (happened) total.hit += 1
          }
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
  console.log('\n[未来的我 · 提前提醒] 数字人 vs 标准动作，1.0× 与 0.85×')
  console.log(`1 秒身影位置误差 ${mean(total.ghostErrors).toFixed(1)} px | 每帧耗时 ${(total.ms / total.calls * 1000).toFixed(0)} µs`)
  console.log(`亮起 ${total.shown} 次（按比对时刻、部位计），其中 0.5–1.5 s 内真的对不上 ${(total.hit / total.shown * 100).toFixed(0)}%；同条件下随机时刻的基线 ${(total.base / total.baseCount * 100).toFixed(0)}%`)
  console.log(`部位从“正常”变成“对不上” ${total.onsets} 次，其中提前 0.3–1.5 s 亮过 ${(total.warned / total.onsets * 100).toFixed(0)}%`)
}

if (mode === 'simlpe' || mode === 'all') await benchSiMLPe()
if (mode === 'loop' || mode === 'all') benchLoop()
if (mode === 'risk' || mode === 'all') benchRisk()
