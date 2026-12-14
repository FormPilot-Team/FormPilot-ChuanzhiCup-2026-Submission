import { TrainingSession } from '../../src/features/training/TrainingSession'
import { createDraftAction } from '../../src/features/workshop/definition'
import { recordRep, startCustomSession } from '../../src/features/workshop/session'
import { routineRecord } from './routineFixtures'
import { ruleResult, snapshot } from './fixtures'
import type { TrainingRecords } from '../../src/features/migration/format'

/** Synthetic fixtures produced through the current runtime recorders; NEVER a human training claim. */
export function offlineFixtures(): TrainingRecords {
  const now = Date.UTC(2026, 10, 29, 1)
  const warmup = new TrainingSession(now, undefined, ['lateral_raise'], 'synthetic')
  warmup.start()
  warmup.record(ruleResult(), snapshot({ completedRep: { exerciseId: 'lateral_raise', repIndex: 1, startedAt: 1000, completedAt: 4000,
    durationMs: 3000, maxTorsoLean: 2, topHoldMs: 400, peakShoulderL: 90, peakShoulderR: 90, minElbowL: 170, minElbowR: 170, maxSymmetryDiff: 4 } }),
  { id: 'synthetic-feedback', timestamp: 4000, kind: 'correction', exerciseId: 'lateral_raise', code: 'TORSO_LEAN', message: '保持躯干直立', severity: 0.5 })
  const action = { ...createDraftAction(new Date(now), 'custom-synthetic-fixture'), name: '合成测试动作' }
  const custom = startCustomSession(action, { id: `custom-session-${now}-synthetic`, startedAt: now, recognitionMode: 'template-calibrated', source: 'synthetic', mode: 'normal', requirements: ['arms-straight', 'full-return'] })
  recordRep(custom, { index: 1, durationMs: 2000, peakProgress: 1, requirements: [{ id: 'arms-straight', passed: true }, { id: 'full-return', passed: true }], failed: [], passed: true })
  custom.endedAt = now + 10_000; custom.activeMs = 10_000; custom.outcome = 'completed'
  const routine = routineRecord({ id: 'routine-synthetic-migration', startedAt: now, source: 'synthetic' })
  routine.technique = { version: 'scoring-v2', criteria: [{ chapterId: routine.chapters[0].chapterId, criterionId: 'synthetic-criterion', windows: [{ start: 0, end: 2, samples: 12, value: 80.5, score: 72 }] }] }
  routine.analysis = { analyzerId: 'baduanjin', version: 'synthetic-version', chapters: [{ chapterId: routine.chapters[0].chapterId, samples: 12, evaluation: { score: 72, usableSamples: 12, metrics: [{ id: 'synthetic-metric', label: '合成测试指标', value: 80.5, unit: '°', display: '80.5°', target: '合成测试目标', score: 72, weight: 1, evaluated: true }] } }] }
  const finished = warmup.finish(now + 10_000)
  finished.id = 'session-synthetic-migration'
  return { warmup: [finished], routine: [routine], customAction: [custom] }
}
