// 远距离反馈手势检查：误触发（合成训练动作、教练关键姿势、四套标准套路轨迹、可选本机录制）与识别（合成）。
// 用法：node scripts/adaptive-training/gestures/check.mjs [--write] [--local 目录]
// --local 的录制只在本机读取，结果只写次数和分钟数，不写文件名和关键点。
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'

const root = resolve(import.meta.dirname, '../../..')
const args = process.argv.slice(2)
const write = args.includes('--write')
const localDir = args.includes('--local') ? args[args.indexOf('--local') + 1] : undefined

const vite = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } })
try {
  const m = await vite.ssrLoadModule('/scripts/adaptive-training/gestures/falseTriggers.ts')
  const sum = (rs) => rs.reduce((a, r) => ({ minutes: a.minutes + r.seconds / 60, confused: a.confused + r.triggers.confused, tired: a.tired + r.triggers.tired, pause: a.pause + r.triggers.pause }), { minutes: 0, confused: 0, tired: 0, pause: 0 })
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 10) / 10 : v]))

  // 1. 合成训练动作：六个动作各 3 分钟，加深蹲不够深的版本
  const exercises = {}
  for (const id of m.EXERCISES) exercises[id] = m.runStream(m.exerciseFrames(id, 180), 16 / 9)
  exercises['squat (squat-depth)'] = m.runStream(m.exerciseFrames('squat', 180, 'squat-depth'), 16 / 9)
  // 2. 教练关键姿势：每个静止保持 5 秒
  const coach = {}
  for (const f of readdirSync(join(root, 'public/assets')).filter(f => /^coach-.*\.pose\.json$/.test(f))) {
    const { frame, aspect } = m.coachPoseFrame(JSON.parse(readFileSync(join(root, 'public/assets', f), 'utf8')))
    coach[f.replace('.pose.json', '')] = m.runStream(m.holdFrames(frame, 5, f.length), aspect)
  }
  // 3. 四套标准套路的姿态轨迹（只作压力测试：套路页不开反馈手势）
  const routines = {}
  for (const f of readdirSync(join(root, 'public/assets/routines')).filter(f => f.endsWith('.pose.json'))) {
    const track = JSON.parse(readFileSync(join(root, 'public/assets/routines', f), 'utf8'))
    const r = m.runStream(m.decodeRoutineTrack(track), track.width / track.height)
    routines[f.replace('-standard.pose.json', '')] = { ...r, events: r.events.filter(e => e.kind !== 'pause').map(e => ({ kind: e.kind, at: Math.round(e.t / 1000) })) }
  }
  // 4. 本机录制（可选）：按类别汇总
  let local
  if (localDir && existsSync(localDir)) {
    const groups = {}
    for (const f of readdirSync(localDir).filter(f => f.endsWith('.json') && !/\.(eng|fit)\.json$/.test(f))) {
      const rec = JSON.parse(readFileSync(join(localDir, f), 'utf8'))
      if (!Array.isArray(rec.frames) || !Array.isArray(rec.frames[0]?.[1])) continue
      const group = f.startsWith('real_') ? '真人体感游戏' : f.startsWith('dh_') ? '数字人套路与动作' : '其他'
      ;(groups[group] ??= []).push(m.runStream(m.decodeLocalRecording(rec), rec.w / rec.h))
    }
    local = Object.fromEntries(Object.entries(groups).map(([g, rs]) => [g, { recordings: rs.length, ...round(sum(rs)) }]))
  }
  // 5. 识别：合成，400 例（没看懂 / 累了 / 合掌 / 自然站立 各 100）
  const cases = m.positiveCases(400, 20261218)
  const by = (g) => cases.filter(c => c.gesture === g)
  const recognition = Object.fromEntries(['confused', 'tired'].map(g => {
    const cs = by(g)
    const lat = cs.filter(c => c.latencyMs !== undefined).map(c => c.latencyMs).sort((a, b) => a - b)
    return [g, { cases: cs.length, recognised: lat.length / cs.length, wrongKind: cs.filter(c => c.triggered.some(k => k !== g)).length, medianLatencyMs: lat[Math.floor(lat.length / 2)] ?? null }]
  }))
  const controls = Object.fromEntries(['start', 'none'].map(g => [g, { cases: by(g).length, feedbackTriggers: by(g).filter(c => c.triggered.some(k => k === 'confused' || k === 'tired')).length }]))

  const ex = sum(Object.values(exercises)), co = sum(Object.values(coach)), ro = sum(Object.values(routines))
  const gates = {
    G1_exercises: { pass: ex.confused + ex.tired === 0, triggers: ex.confused + ex.tired },
    G2_coachPoses: { pass: co.confused + co.tired === 0, triggers: co.confused + co.tired },
    G3_recognition: { pass: recognition.confused.recognised >= 0.98 && recognition.tired.recognised >= 0.98 && recognition.confused.wrongKind + recognition.tired.wrongKind === 0, confused: recognition.confused.recognised, tired: recognition.tired.recognised },
    G4_controls: { pass: controls.start.feedbackTriggers + controls.none.feedbackTriggers === 0 },
  }
  const out = {
    id: 'formpilot-feedback-gestures-check-v1',
    label: 'SYNTHETIC + 仓库姿态轨迹；本机录制只有次数',
    gestures: { confused: '举起一只手，另一只手放下，站定保持 1.5 秒', tired: '双手叉腰，站定保持 2 秒' },
    exercises: Object.fromEntries(Object.entries(exercises).map(([k, r]) => [k, { minutes: Math.round(r.seconds / 6) / 10, ...r.triggers }])),
    coachPoses: Object.fromEntries(Object.entries(coach).map(([k, r]) => [k, r.triggers])),
    routines: Object.fromEntries(Object.entries(routines).map(([k, r]) => [k, { minutes: Math.round(r.seconds / 6) / 10, ...r.triggers, feedbackEvents: r.events }])),
    routinesTotal: round(ro),
    ...(local ? { localRecordings: local } : {}),
    recognition, controls, gates,
    pass: Object.values(gates).every(g => g.pass),
  }
  console.log(JSON.stringify({ exercises: round(ex), coach: round(co), routines: out.routines, routinesTotal: out.routinesTotal, local, recognition, controls, gates }, null, 1))
  if (write) {
    writeFileSync(join(root, 'docs/adaptive-training/gesture-check.json'), JSON.stringify(out, null, 2) + '\n')
    console.log('written gesture-check.json')
  }
} finally {
  await vite.close()
}
