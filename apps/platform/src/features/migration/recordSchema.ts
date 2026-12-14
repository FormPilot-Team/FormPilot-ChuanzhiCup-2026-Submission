/** A closed, versioned allowlist. Export projects known training fields; import rejects unknown fields.
 * No storage enumeration, camera frames, credentials, user profiles or arbitrary object blobs. */
type Shape =
  | { type: 'string'; values?: readonly string[]; max?: number }
  | { type: 'number'; min?: number; max?: number; integer?: boolean }
  | { type: 'boolean' | 'null' }
  | { type: 'array'; item: Shape; max?: number }
  | { type: 'object'; fields: Record<string, Shape>; optional?: readonly string[] }
  | { type: 'map'; item: Shape }
  | { type: 'union'; choices: Shape[] }

const text: Shape = { type: 'string', max: 2000 }
const id: Shape = { type: 'string', max: 240 }
const num: Shape = { type: 'number' }
const nonnegative: Shape = { type: 'number', min: 0 }
const count: Shape = { type: 'number', min: 0, integer: true }
const score: Shape = { type: 'number', min: 0, max: 100 }
const timestamp: Shape = { type: 'number', min: 0, max: 8_640_000_000_000_000, integer: true }
const bool: Shape = { type: 'boolean' }
const enumeration = (...values: string[]): Shape => ({ type: 'string', values })
const literal = (value: number): Shape => ({ type: 'number', min: value, max: value })
const array = (item: Shape, max = 20_000): Shape => ({ type: 'array', item, max })
const map = (item: Shape): Shape => ({ type: 'map', item })
const object = (fields: Record<string, Shape>, optional: string[] = []): Shape => ({ type: 'object', fields, optional })
const nullable = (item: Shape): Shape => ({ type: 'union', choices: [item, { type: 'null' }] })
const exercise = enumeration('shoulder_rotation', 'overhead_raise', 'lateral_raise', 'step_jack', 'squat', 'knee_raise')
const side = enumeration('left', 'right')
const mode = enumeration('normal', 'fast')
const outcome = enumeration('in_progress', 'completed', 'incomplete')
const requirement = enumeration('arms-straight', 'hands-above-shoulders', 'knees-bent', 'torso-stable', 'symmetric', 'full-return')
const sourceKind = enumeration('workshop', 'imported-file', 'legacy-library')
const goal: Shape = { type: 'union', choices: [object({ type: enumeration('reps'), target: { type: 'number', min: 1, integer: true } }), object({ type: enumeration('duration'), seconds: { type: 'number', min: 1 } })] }
const metric = object({ value: num, score, valid: bool, unit: text }, ['unit'])
const feedback = object({ id, timestamp: nonnegative, kind: enumeration('correction', 'recovery'), exerciseId: exercise, code: id, message: text, side, severity: nonnegative }, ['code', 'side'])

const repBase = { exerciseId: exercise, repIndex: count, startedAt: nonnegative, completedAt: nonnegative, durationMs: nonnegative, maxTorsoLean: num }
const repFields: Record<string, Shape> = {
  ...repBase, topHoldMs: nonnegative, peakShoulderL: num, peakShoulderR: num, minElbowL: num, minElbowR: num, maxSymmetryDiff: num,
  topElbowL: num, topElbowR: num, side, peakOpenRatio: num, peakMeanShoulderAngle: num, maxArmAngleDiff: num, syncGapMs: num,
  wrongSideSequence: bool, incompleteReturn: bool, bottomTime: nonnegative, maxHipDrop: num, minKneeSpreadRatio: num, maxKneeHeightDiff: num,
  depthScore: score, stabilityScore: score, symmetryScore: score, completionScore: score, tempoScore: score, overallScore: score, errors: array(id),
  startTime: nonnegative, topTime: nonnegative, endTime: nonnegative, peakKneeHeight: num, hipShiftMax: num, amplitudeScore: score,
  alternationScore: score, elbowScore: score, synchronizationScore: score,
}
const repVariants: Record<string, string[]> = {
  lateral_raise: ['topHoldMs', 'peakShoulderL', 'peakShoulderR', 'minElbowL', 'minElbowR', 'maxSymmetryDiff'],
  overhead_raise: ['peakShoulderL', 'peakShoulderR', 'minElbowL', 'minElbowR', 'topElbowL', 'topElbowR', 'maxSymmetryDiff', 'amplitudeScore', 'elbowScore', 'synchronizationScore', 'stabilityScore', 'tempoScore', 'overallScore', 'errors'],
  step_jack: ['side', 'peakOpenRatio', 'peakMeanShoulderAngle', 'maxArmAngleDiff', 'syncGapMs', 'wrongSideSequence', 'incompleteReturn'],
  squat: ['bottomTime', 'maxHipDrop', 'minKneeSpreadRatio', 'maxKneeHeightDiff', 'depthScore', 'stabilityScore', 'symmetryScore', 'completionScore', 'tempoScore', 'overallScore', 'errors'],
  knee_raise: ['side', 'startTime', 'topTime', 'endTime', 'peakKneeHeight', 'hipShiftMax', 'amplitudeScore', 'stabilityScore', 'alternationScore', 'symmetryScore', 'tempoScore', 'overallScore', 'errors', 'wrongSideSequence', 'incompleteReturn'],
}
const rep: Shape = { type: 'union', choices: Object.entries(repVariants).map(([exerciseId, names]) => object({
  ...repBase, exerciseId: enumeration(exerciseId), ...Object.fromEntries(names.map((name) => [name, repFields[name]])),
}, exerciseId === 'overhead_raise' ? ['topElbowL', 'topElbowR'] : [])) }
const exerciseResult = object({
  exerciseId: exercise, startedAt: nonnegative, endedAt: nonnegative,
  repetitions: array(object({ rep, score, metrics: map(metric), errors: array(id) })),
  metricAverages: map(score), overallScore: score, topErrors: array(id), feedbackEvents: array(feedback),
  evaluationMode: enumeration('scored', 'guidance'), targetType: enumeration('reps', 'duration', 'cycles'), targetValue: nonnegative, completed: bool,
  guidanceSummary: object({ samples: count, metrics: map(object({ value: num, score })), errorFrames: map(count) }),
}, ['endedAt', 'evaluationMode', 'targetType', 'targetValue', 'completed', 'guidanceSummary'])

const regionNumbers = object({ arms: nonnegative, torso: nonnegative, legs: nonnegative })
const chapter = object({ chapterId: id, totalSeconds: count, coveredSeconds: count, samples: count, insufficientSamples: count,
  similaritySum: nonnegative, regionSums: regionNumbers, regionSamples: regionNumbers,
  statusCounts: object({ in_sync: count, ahead: count, behind: count, mismatch: count }), mirroredSamples: count })
const technique = object({ version: id, criteria: array(object({ criterionId: id, chapterId: id, windows: array(object({ start: nonnegative, end: nonnegative, samples: count, value: nullable(num), score: nullable(score) })) })) })
const analysisMetric = object({ id, label: text, value: nullable(num), unit: text, display: text, target: text, score: nullable(score), weight: nonnegative, evaluated: bool, note: text }, ['note'])
const analysis = object({ analyzerId: id, version: id, chapters: array(object({ chapterId: id, samples: count, evaluation: nullable(object({ score: nullable(score), usableSamples: count, metrics: array(analysisMetric) })) })) })

export const RECORD_SCHEMAS: Record<'warmup' | 'routine' | 'customAction', Shape> = {
  warmup: object({ schemaVersion: literal(2), id, source: enumeration('live', 'demo', 'synthetic'), mode,
    rulesVersion: object({ spec: id, threshold: id }), startedAt: timestamp, endedAt: timestamp,
    status: enumeration('ready', 'active', 'paused', 'completed'), courseId: id, courseVersion: id, courseStatus: outcome,
    courseOverallScore: score, totalDurationMs: nonnegative, totalFeedbackCount: count, topRecurringErrors: array(id),
    exerciseOrder: array(exercise, 6), activeExerciseId: exercise, exercises: array(exerciseResult, 6),
  }, ['mode', 'rulesVersion', 'endedAt', 'courseId', 'courseVersion', 'courseStatus', 'courseOverallScore', 'totalDurationMs', 'totalFeedbackCount', 'topRecurringErrors']),
  routine: object({ schemaVersion: literal(1), kind: enumeration('routine'), id, programId: enumeration('baduanjin', 'taijiquan', 'wuqinxi', 'yijinjing'), programVersion: id,
    scope: { type: 'union', choices: [object({ kind: enumeration('full') }), object({ kind: enumeration('form'), chapterId: id })] }, source: enumeration('live', 'synthetic'), mode,
    matcher: object({ version: id, available: bool }), startedAt: timestamp, endedAt: timestamp, activeMs: nonnegative, outcome, chapters: array(chapter, 100), technique, analysis,
  }, ['endedAt', 'technique', 'analysis']),
  customAction: object({ schemaVersion: literal(1), kind: enumeration('custom-action'), id, actionId: id, actionName: text, actionSource: sourceKind,
    bodyArea: enumeration('upper', 'lower', 'full', 'core'), goal, recognitionMode: enumeration('pose-match', 'template-calibrated', 'template'), source: enumeration('live', 'synthetic'), mode,
    startedAt: timestamp, endedAt: timestamp, activeMs: nonnegative, outcome, reps: count, passedReps: count, holdMs: nonnegative,
    requirements: array(object({ id: requirement, checked: count, passed: count }), 6), feedbackCounts: map(count),
  }, ['endedAt']),
}

export class MigrationError extends Error {}
export function fail(path: string, message: string): never { throw new MigrationError(`${path}：${message}`) }
export function isObject(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) }
const unsafeKey = /^(?:__proto__|prototype|constructor)$/u

function project(shape: Shape, value: unknown, path: string, importing: boolean): unknown {
  switch (shape.type) {
    case 'union': {
      for (const choice of shape.choices) { try { return project(choice, value, path, importing) } catch { /* try next closed variant */ } }
      return fail(path, '格式或字段不受支持')
    }
    case 'null': if (value !== null) fail(path, '应为 null'); return null
    case 'boolean': if (typeof value !== 'boolean') fail(path, '应为布尔值'); return value
    case 'string':
      if (typeof value !== 'string' || value.length > (shape.max ?? 240) || (shape.values && !shape.values.includes(value))) fail(path, '文字或枚举值不受支持')
      return value
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value) || (shape.min !== undefined && value < shape.min) || (shape.max !== undefined && value > shape.max) || (shape.integer && !Number.isSafeInteger(value))) fail(path, '数值无效或超出范围')
      return value
    case 'array':
      if (!Array.isArray(value) || value.length > (shape.max ?? 20_000)) fail(path, '数组无效或过长')
      return value.map((item, index) => project(shape.item, item, `${path}[${index}]`, importing))
    case 'map': {
      if (!isObject(value) || Object.keys(value).length > 100) fail(path, '指标字典无效')
      const result: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(value)) {
        if (unsafeKey.test(key) || !/^[A-Za-z][A-Za-z0-9_-]{0,79}$/u.test(key)) fail(path, '指标名称无效')
        result[key] = project(shape.item, item, `${path}.${key}`, importing)
      }
      return result
    }
    case 'object': {
      if (!isObject(value)) fail(path, '应为对象')
      if (importing) for (const key of Object.keys(value)) if (!Object.hasOwn(shape.fields, key)) fail(`${path}.${key}`, '包含未支持的字段，请使用兼容版本导出')
      const result: Record<string, unknown> = {}
      for (const [key, field] of Object.entries(shape.fields)) {
        if (value[key] === undefined && shape.optional?.includes(key)) continue
        result[key] = project(field, value[key], `${path}.${key}`, importing)
      }
      return result
    }
  }
}

export function projectRecord(kind: keyof typeof RECORD_SCHEMAS, value: unknown, importing: boolean): unknown {
  const result = project(RECORD_SCHEMAS[kind], value, kind, importing) as Record<string, unknown>
  if (!result.id || (typeof result.id === 'string' && result.id.trim() !== result.id)) fail(kind, 'Session ID 不能为空或带首尾空格')
  if (typeof result.endedAt === 'number' && result.endedAt < (result.startedAt as number)) fail(kind, '结束时间早于开始时间')
  if (kind === 'warmup') {
    const seen = new Set<string>()
    for (const row of result.exercises as Record<string, unknown>[]) {
      const exerciseId = row.exerciseId as string
      if (seen.has(exerciseId)) fail(kind, '同一训练中出现重复动作汇总')
      seen.add(exerciseId)
      for (const repetition of row.repetitions as { rep: Record<string, unknown> }[]) {
        if (repetition.rep.exerciseId !== exerciseId) fail(kind, '次数记录与动作类型不一致')
        if ((repetition.rep.completedAt as number) < (repetition.rep.startedAt as number)) fail(kind, '次数记录结束时间早于开始时间')
      }
    }
  }
  if (kind === 'customAction') {
    if ((result.passedReps as number) > (result.reps as number)) fail(kind, '达标次数超过完成次数')
    const seen = new Set<string>()
    for (const row of result.requirements as { id: string; checked: number; passed: number }[]) {
      if (seen.has(row.id) || row.passed > row.checked) fail(kind, '识别重点重复或达标次数无效')
      seen.add(row.id)
    }
  }
  return result
}

/** Export a standard JSON Schema for reviewers and non-Web implementations. */
export function toJsonSchema(shape: Shape): Record<string, unknown> {
  switch (shape.type) {
    case 'union': return { anyOf: shape.choices.map(toJsonSchema) }
    case 'string': return { type: 'string', maxLength: shape.max ?? 240, ...(shape.values ? { enum: shape.values } : {}) }
    case 'number': return { type: shape.integer ? 'integer' : 'number', ...(shape.min !== undefined ? { minimum: shape.min } : {}), ...(shape.max !== undefined ? { maximum: shape.max } : {}) }
    case 'array': return { type: 'array', maxItems: shape.max, items: toJsonSchema(shape.item) }
    case 'object': return { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries(shape.fields).map(([key, field]) => [key, toJsonSchema(field)])), required: Object.keys(shape.fields).filter((key) => !shape.optional?.includes(key)) }
    case 'map': return { type: 'object', maxProperties: 100, propertyNames: { pattern: '^[A-Za-z][A-Za-z0-9_-]{0,79}$', not: { enum: ['__proto__', 'prototype', 'constructor'] } }, additionalProperties: toJsonSchema(shape.item) }
    default: return { type: shape.type }
  }
}
