// 世界模型 v2 · 通用短时预测的训练与验证（只用训练片段；测试片段一律不读）。
//
// 用法（在 apps/platform 下）：
//   node --experimental-transform-types --no-warnings --import ./scripts/engine/ts-resolve.mjs \
//     scripts/engine/wm2/train.mjs <landmarkDir> [--write]
//
// 流程（见 docs/engine/wm2-plan.json）：
// 1. 候选：回看时刻 × 是否用速度门控 × 岭系数 × 分组 / 不分组；每个候选在 4 段训练片段上留一片段验证。
// 2. 选验证误差（100/200/300 ms 平均）最低的；平局取参数少的。基线（保持、v1 速度外推、带衰减的速度外推）同口径比较。
// 3. 不确定度：在留一验证残差上拟合 |误差| ≈ a + b × 速度，再取 90% 分位得到半径系数。
// 4. 用全部训练片段重新拟合系数；--write 时写 src/features/worldModel/forecasterWeights.ts 与 docs/engine/wm2-dev.json。
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, load, GROUPS, JOINTS, mean, readClip, mirrorClip, retimeClip, truthAt, walkClip } from './data.mjs'

const { MotionForecaster } = await load('src/features/worldModel/forecaster.ts')

const PLAN = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/engine/wm2-plan.json'), 'utf8'))
const [landmarkDir, ...flags] = process.argv.slice(2)
if (!landmarkDir) {
  console.error('usage: train.mjs <landmarkDir> [--write]')
  process.exit(2)
}
const WRITE = flags.includes('--write')
const TRAIN = PLAN.data.train
for (const name of [...PLAN.data.testGame, ...PLAN.data.testRoutine]) if (TRAIN.includes(name)) throw new Error(`test clip in train: ${name}`)
const HORIZONS = PLAN.horizonsMs
const SELECT = [0, 1, 2] // 100/200/300 ms
const TEMPOS = [0.75, 1, 1.25]

const LAG_SETS = {
  short: [33, 67, 100, 133, 167, 200],
  mid: [33, 67, 100, 167, 233, 333],
  long: [33, 67, 100, 133, 200, 267, 333, 400],
}
const GATES = [0, 0.03, 0.1, 0.25]
const LAMBDAS = [1e-7, 1e-6, 1e-5, 1e-4]
const GROUPINGS = { parts: GROUPS, pooled: { all: JOINTS } }
const DAMP_TAUS = [100, 150, 200, 300, 500]

const extractions = (base) => ['lite', 'full'].filter((model) => fs.existsSync(path.join(landmarkDir, `${base}.${model}.json`)))

// ---- 无髋部时的躯干尺度换算（先算好，训练与运行用同一个值） ------------------------------------------------------------------------------
const ratios = []
for (const base of TRAIN) for (const model of extractions(base)) {
  const clip = readClip(landmarkDir, `${base}.${model}`)
  for (const { landmarks: p } of clip.frames) {
    if ([11, 12, 23, 24].some((j) => p[j].visibility < 0.8)) continue
    const k = clip.aspect
    const c = { x: (p[11].x + p[12].x) / 2 * k, y: (p[11].y + p[12].y) / 2 }
    const hip = { x: (p[23].x + p[24].x) / 2 * k, y: (p[23].y + p[24].y) / 2 }
    const torso = Math.hypot(c.x - hip.x, c.y - hip.y)
    const shoulders = Math.hypot((p[11].x - p[12].x) * k, p[11].y - p[12].y)
    if (shoulders > 1e-3) ratios.push(torso / shoulders)
  }
}
ratios.sort((a, b) => a - b)
const shoulderToTorso = +ratios[Math.floor(ratios.length / 2)].toFixed(3)
console.log(`躯干 / 肩宽（宽高比校正后）中位数 ${shoulderToTorso}，样本 ${ratios.length} 帧；没有髋部时用它把肩宽换成躯干长度`)

function skeleton(lags, gateSpeed) {
  return { id: 'skeleton', lagsMs: lags, horizonsMs: HORIZONS, groups: GROUPS, gateSpeed, coef: {}, sigmaA: {}, sigmaB: {}, r90Scale: [], shoulderToTorso }
}

// ---- 线性代数 ----------------------------------------------------------------------------------------------
function newAccumulator(d) { return { xtx: new Float64Array(d * d), xty: new Float64Array(d), n: 0, wsum: 0 } }
function accumulate(acc, x, y, w = 1) {
  const d = x.length
  for (let i = 0; i < d; i += 1) {
    const wx = w * x[i]
    acc.xty[i] += wx * y
    for (let j = i; j < d; j += 1) acc.xtx[i * d + j] += wx * x[j]
  }
  acc.n += 1
  acc.wsum += w
}
function addInto(target, source) {
  for (let i = 0; i < target.xtx.length; i += 1) target.xtx[i] += source.xtx[i]
  for (let i = 0; i < target.xty.length; i += 1) target.xty[i] += source.xty[i]
  target.n += source.n
  target.wsum += source.wsum
}
function solveRidge(acc, lambda) {
  const d = acc.xty.length
  const a = new Float64Array(d * d)
  for (let i = 0; i < d; i += 1) for (let j = i; j < d; j += 1) { a[i * d + j] = acc.xtx[i * d + j]; a[j * d + i] = acc.xtx[i * d + j] }
  for (let i = 0; i < d - 1; i += 1) a[i * d + i] += lambda * acc.wsum // 常数项不加惩罚
  const b = Float64Array.from(acc.xty)
  for (let col = 0; col < d; col += 1) {
    let pivot = col
    for (let row = col + 1; row < d; row += 1) if (Math.abs(a[row * d + col]) > Math.abs(a[pivot * d + col])) pivot = row
    if (pivot !== col) {
      for (let k = 0; k < d; k += 1) [a[col * d + k], a[pivot * d + k]] = [a[pivot * d + k], a[col * d + k]];
      [b[col], b[pivot]] = [b[pivot], b[col]]
    }
    const p = a[col * d + col] || 1e-12
    for (let row = col + 1; row < d; row += 1) {
      const f = a[row * d + col] / p
      if (!f) continue
      for (let k = col; k < d; k += 1) a[row * d + k] -= f * a[col * d + k]
      b[row] -= f * b[col]
    }
  }
  const x = new Float64Array(d)
  for (let row = d - 1; row >= 0; row -= 1) {
    let sum = b[row]
    for (let k = row + 1; k < d; k += 1) sum -= a[row * d + k] * x[k]
    x[row] = sum / (a[row * d + row] || 1e-12)
  }
  return Array.from(x)
}
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0)

// ---- 采样 --------------------------------------------------------------------------------------------------
/** 一个候选特征配置在一段片段（含增广）上的累加量与验证样本 */
function collect(base, lags, gateSpeed, storeTrain = false) {
  const forecaster = new MotionForecaster(skeleton(lags, gateSpeed))
  const acc = {} // acc[group][axis][h]
  const evalSamples = []
  const train = []
  const lag100 = lags.indexOf(100)
  for (const model of extractions(base)) {
    const original = readClip(landmarkDir, `${base}.${model}`)
    for (const mirrored of [false, true]) {
      for (const tempo of TEMPOS) {
        let clip = mirrored ? mirrorClip(original) : original
        clip = retimeClip(clip, tempo)
        const isEval = !mirrored && tempo === 1
        walkClip(clip, forecaster, (features, index) => {
          const { body } = features
          for (const item of features.joints) {
            const truths = HORIZONS.map((h) => {
              const truth = truthAt(clip, index, features.at + h, item.joint)
              return truth && { x: (truth.x - item.current.x) / body.scale, y: (truth.y - item.current.y) / body.scale }
            })
            HORIZONS.forEach((_, h) => {
              const truth = truths[h]
              if (!truth) return
              acc[item.group] ??= { x: [], y: [] }
              const slot = acc[item.group]
              slot.x[h] ??= newAccumulator(item.fx.length)
              slot.y[h] ??= newAccumulator(item.fy.length)
              accumulate(slot.x[h], item.fx, truth.x)
              accumulate(slot.y[h], item.fy, truth.y)
            })
            if (storeTrain && truths.some(Boolean)) {
              train.push({ group: item.group, joint: item.joint, fx: Float32Array.from(item.fx), fy: Float32Array.from(item.fy),
                tx: Float32Array.from(truths, (t) => t ? t.x : NaN), ty: Float32Array.from(truths, (t) => t ? t.y : NaN) })
            }
            if (isEval) {
              evalSamples.push({ model, group: item.group, joint: item.joint, fx: item.fx, fy: item.fy, speed: item.speed, truths,
                // v1 速度外推只用“约 100 ms 前”的位置；回看位移是“过去 − 现在”
                v100: { x: -item.fx[lag100] / 100, y: -item.fy[lag100] / 100 } })
            }
          }
        }, 2)
      }
    }
  }
  return { acc, evalSamples, train }
}

/** 迭代重加权：按当前系数的预测误差（两轴合成的距离）给样本 1 / max(误差, δ) 的权重，逼近“平均距离误差”最小 */
const IRLS_DELTA = 0.005
function weightedAccs(train, coef, grouping) {
  const acc = {}
  for (const s of train) {
    const c = coef[groupKey(grouping, s.joint)]
    HORIZONS.forEach((_, h) => {
      if (Number.isNaN(s.tx[h])) return
      const r = Math.hypot(dot(c.x[h], s.fx) - s.tx[h], dot(c.y[h], s.fy) - s.ty[h])
      const w = 1 / Math.max(r, IRLS_DELTA)
      acc[s.group] ??= { x: [], y: [] }
      const slot = acc[s.group]
      slot.x[h] ??= newAccumulator(s.fx.length)
      slot.y[h] ??= newAccumulator(s.fy.length)
      accumulate(slot.x[h], s.fx, s.tx[h], w)
      accumulate(slot.y[h], s.fy, s.ty[h], w)
    })
  }
  return acc
}
function fitIrls(lsAccs, trains, grouping, lambda, iterations, fallbacks) {
  let coef = fitGroups(lsAccs, grouping, lambda)
  for (let it = 0; it < iterations; it += 1) coef = fitGroups(trains.map((train) => weightedAccs(train, coef, grouping)), grouping, lambda, it === iterations - 1 ? fallbacks : undefined)
  return coef
}

/** 每组样本不足 MIN_GROUP_SAMPLES（含训练片段里根本看不到的腿部）时，改用全部关节合并拟合的系数 */
const MIN_GROUP_SAMPLES = 2000
function fitGroups(accs, grouping, lambda, fallbacks) {
  const coef = {}
  const sum = (members, axis, h) => {
    let total
    for (const acc of accs) for (const member of members) {
      const source = acc[member]?.[axis]?.[h]
      if (!source) continue
      total ??= newAccumulator(source.xty.length)
      addInto(total, source)
    }
    return total
  }
  const pooled = {}
  for (const [group, joints] of Object.entries(grouping)) {
    const members = grouping === GROUPS ? [group] : Object.keys(GROUPS).filter((g) => GROUPS[g].some((j) => joints.includes(j)))
    coef[group] = { x: [], y: [] }
    HORIZONS.forEach((_, h) => {
      for (const axis of ['x', 'y']) {
        let total = sum(members, axis, h)
        if (!total || total.n < MIN_GROUP_SAMPLES) {
          fallbacks?.add(group)
          pooled[`${axis}${h}`] ??= sum(Object.keys(GROUPS), axis, h)
          total = pooled[`${axis}${h}`]
        }
        coef[group][axis][h] = solveRidge(total, lambda)
      }
    })
  }
  return coef
}

function groupKey(grouping, joint) {
  for (const [group, joints] of Object.entries(grouping)) if (joints.includes(joint)) return group
  throw new Error(`joint ${joint} not grouped`)
}

/** 每个验证样本在各提前量的误差（躯干长度单位）；method 为 'model' 或基线 */
function errorsOf(samples, predict) {
  const out = HORIZONS.map(() => [])
  for (const sample of samples) {
    HORIZONS.forEach((h, k) => {
      const truth = sample.truths[k]
      if (!truth) return
      const p = predict(sample, k, h)
      out[k].push({ error: Math.hypot(p.x - truth.x, p.y - truth.y), sample })
    })
  }
  return out
}

// ---- 主流程 ------------------------------------------------------------------------------------------------
const started = Date.now()
const report = { plan: PLAN.id, train: TRAIN, tempos: TEMPOS, shoulderToTorso, candidates: [], baselines: {} }
const results = []
let bestSoFar
const IRLS_ITERATIONS = 3
function evaluateCandidate(perClip, lagName, lags, gate, groupingName, lambda, fit) {
  const grouping = GROUPINGS[groupingName]
  const loco = HORIZONS.map(() => [])
  for (const held of TRAIN) {
    const others = TRAIN.filter((b) => b !== held)
    const lsAccs = others.map((b) => perClip.get(b).acc)
    const coef = fit === 'irls'
      ? fitIrls(lsAccs, others.map((b) => perClip.get(b).train), grouping, lambda, IRLS_ITERATIONS)
      : fitGroups(lsAccs, grouping, lambda)
    const errors = errorsOf(perClip.get(held).evalSamples, (s, k) => {
      const c = coef[groupKey(grouping, s.joint)]
      return { x: dot(c.x[k], s.fx), y: dot(c.y[k], s.fy) }
    })
    errors.forEach((list, k) => { for (const e of list) loco[k].push({ ...e, held }) })
  }
  const perHorizon = loco.map((list) => mean(list.map((e) => e.error)) * 100)
  const score = mean(SELECT.map((k) => perHorizon[k]))
  const params = Object.keys(grouping).length * HORIZONS.length * 2 * (2 * lags.length + (gate ? lags.length : 0) + 1)
  const entry = { lagName, lags, gate, groupingName, lambda, fit, perHorizon, score, params }
  // 只保留当前最优候选的逐样本残差（不确定度标定要用），其余丢掉以省内存
  if (!bestSoFar || score < bestSoFar.score || (score === bestSoFar.score && params < bestSoFar.params)) bestSoFar = { ...entry, loco, perClip }
  results.push(entry)
  report.candidates.push({ lagName, gate, grouping: groupingName, lambda, fit, perHorizon: perHorizon.map((v) => +v.toFixed(3)), score: +score.toFixed(4), params })
  console.log(`${fit.padEnd(4)} ${lagName.padEnd(5)} gate ${gate} ${groupingName.padEnd(6)} λ ${lambda.toExponential(0)} | ${perHorizon.map((v) => v.toFixed(2)).join(' / ')} | 选 ${score.toFixed(3)} | 参数 ${params}`)
}

for (const [lagName, lags] of Object.entries(LAG_SETS)) {
  for (const gate of GATES) {
    const perClip = new Map(TRAIN.map((base) => [base, collect(base, lags, gate)]))
    // 基线只依赖样本，不依赖特征配置：用第一组配置的样本算一次
    if (!report.baselines.hold) {
      const all = TRAIN.flatMap((base) => perClip.get(base).evalSamples)
      const summarize = (errors) => errors.map((list) => mean(list.map((e) => e.error)) * 100)
      report.baselines.hold = summarize(errorsOf(all, () => ({ x: 0, y: 0 })))
      report.baselines.velocity = summarize(errorsOf(all, (s, k, h) => ({ x: s.v100.x * Math.min(h, 300), y: s.v100.y * Math.min(h, 300) })))
      report.baselines.damped = Object.fromEntries(DAMP_TAUS.map((tau) => [tau, summarize(errorsOf(all, (s, k, h) => {
        const reach = tau * (1 - Math.exp(-h / tau))
        return { x: s.v100.x * reach, y: s.v100.y * reach }
      }))]))
      report.baselines.samples = all.length
    }
    for (const groupingName of Object.keys(GROUPINGS)) for (const lambda of LAMBDAS) evaluateCandidate(perClip, lagName, lags, gate, groupingName, lambda, 'ls')
  }
}
// 第二轮：最小二乘排名前三的配置，改用迭代重加权拟合再验证一次
const topConfigs = []
for (const entry of [...results].sort((a, b) => a.score - b.score)) {
  if (topConfigs.some((c) => c.lagName === entry.lagName && c.gate === entry.gate && c.groupingName === entry.groupingName && c.lambda === entry.lambda)) continue
  topConfigs.push(entry)
  if (topConfigs.length === 3) break
}
for (const config of topConfigs) {
  const perClip = new Map(TRAIN.map((base) => [base, collect(base, config.lags, config.gate, true)]))
  evaluateCandidate(perClip, config.lagName, config.lags, config.gate, config.groupingName, config.lambda, 'irls')
}

const fmt = (list) => list.map((v) => v.toFixed(2)).join(' / ')
console.log(`\n基线（% 躯干长度，${HORIZONS.join('/')} ms，训练片段原始速度、未镜像，lite+full）`)
console.log(`保持 ${fmt(report.baselines.hold)}`)
console.log(`v1 速度外推 ${fmt(report.baselines.velocity)}`)
for (const [tau, list] of Object.entries(report.baselines.damped)) console.log(`衰减速度 τ=${tau} ${fmt(list)}`)

const best = bestSoFar
const bestTau = DAMP_TAUS.reduce((a, b) => mean(SELECT.map((k) => report.baselines.damped[b][k])) < mean(SELECT.map((k) => report.baselines.damped[a][k])) ? b : a)
report.selected = { fit: best.fit, lagName: best.lagName, lags: best.lags, gate: best.gate, grouping: best.groupingName, lambda: best.lambda, perHorizon: best.perHorizon, score: best.score }
report.dampedTau = bestTau
console.log(`\n选中：${best.fit} ${best.lagName} gate ${best.gate} ${best.groupingName} λ ${best.lambda} | ${fmt(best.perHorizon)}；衰减速度 τ=${bestTau}`)

// ---- 不确定度标定（留一验证残差） ------------------------------------------------------------------------
const grouping = GROUPINGS[best.groupingName]
const sigmaA = {}
const sigmaB = {}
const r90Scale = []
HORIZONS.forEach((_, k) => {
  const list = best.loco[k]
  const normalized = []
  for (const group of Object.keys(grouping)) {
    let items = list.filter((e) => groupKey(grouping, e.sample.joint) === group)
    // 验证残差太少（腿部在训练片段里看不到）时，用全部关节的残差
    const own = items.length >= 500
    if (!own) items = list
    // 最小二乘拟合 |e| = a + b·speed，保证 a > 0、b ≥ 0
    const n = items.length
    const ms = mean(items.map((e) => e.sample.speed))
    const me = mean(items.map((e) => e.error))
    let sxy = 0
    let sxx = 0
    for (const e of items) { sxy += (e.sample.speed - ms) * (e.error - me); sxx += (e.sample.speed - ms) ** 2 }
    const b = Math.max(0, sxx > 0 ? sxy / sxx : 0)
    const a = Math.max(1e-4, me - b * ms)
    sigmaA[group] ??= []
    sigmaB[group] ??= []
    sigmaA[group][k] = +a.toFixed(6)
    sigmaB[group][k] = +b.toFixed(6)
    if (own) for (const e of items) normalized.push(e.error / (a + b * e.sample.speed))
    void n
  }
  normalized.sort((x, y) => x - y)
  r90Scale[k] = +normalized[Math.floor(normalized.length * 0.9)].toFixed(4)
})
const coverage = HORIZONS.map((_, k) => {
  const list = best.loco[k]
  const inside = list.filter((e) => {
    const group = groupKey(grouping, e.sample.joint)
    return e.error <= r90Scale[k] * (sigmaA[group][k] + sigmaB[group][k] * e.sample.speed)
  }).length
  return +(inside / list.length).toFixed(3)
})
report.uncertainty = { sigmaA, sigmaB, r90Scale, devCoverage: coverage, note: 'calibrated on leave-one-clip-out residuals; dev coverage is in-sample for the scale factor' }
console.log(`90% 半径系数 ${r90Scale.join(' / ')}，验证覆盖 ${coverage.join(' / ')}`)

// ---- 全部训练片段重新拟合 -------------------------------------------------------------------------------
const fallbackGroups = new Set()
const coef = best.fit === 'irls'
  ? fitIrls(TRAIN.map((b) => best.perClip.get(b).acc), TRAIN.map((b) => best.perClip.get(b).train), grouping, best.lambda, IRLS_ITERATIONS, fallbackGroups)
  : fitGroups(TRAIN.map((b) => best.perClip.get(b).acc), grouping, best.lambda, fallbackGroups)
report.pooledFallbackGroups = [...fallbackGroups]
console.log(`样本不足、改用合并系数的部位组：${[...fallbackGroups].join('、') || '无'}`)
const round = (list) => list.map((v) => +v.toPrecision(6))
const weights = {
  id: `wm2-forecaster-${best.fit}-${best.lagName}-g${best.gate}-${best.groupingName}`,
  lagsMs: best.lags, horizonsMs: HORIZONS, groups: grouping, gateSpeed: best.gate,
  coef: Object.fromEntries(Object.entries(coef).map(([g, c]) => [g, { x: c.x.map(round), y: c.y.map(round) }])),
  sigmaA, sigmaB, r90Scale, shoulderToTorso,
}
report.weightsId = weights.id
report.seconds = Math.round((Date.now() - started) / 1000)
console.log(`用时 ${report.seconds} s`)
if (WRITE) {
  const header = '// 由 scripts/engine/wm2/train.mjs 生成，勿手改。训练数据：团队数字人片段（' + TRAIN.join('、') + '），见 docs/engine/WORLD_MODEL_V2.md。\n'
  fs.writeFileSync(path.join(ROOT, 'src/features/worldModel/forecasterWeights.ts'),
    `${header}import type { ForecasterWeights } from './forecaster'\n\nexport const WM2_FORECASTER_WEIGHTS: ForecasterWeights = ${JSON.stringify(weights)}\n`)
  fs.writeFileSync(path.join(ROOT, 'docs/engine/wm2-dev.json'), `${JSON.stringify(report, null, 1)}\n`)
  console.log('已写 forecasterWeights.ts 与 docs/engine/wm2-dev.json')
}
