import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCoachDecision } from '../../src/pages/Web/CoachPage'
import type { CoachProfile } from '../../src/features/coachAgent/recommendation/types'
import { buildDemoRecords } from '../../src/features/demoData/demoRecords'
import { runCoachFlowTurn } from '../../src/features/coachLlm/flow/client'
import { checkCoachFlow } from '../../src/features/coachLlm/flow/health'
import type { AgentToolContext } from '../../src/features/coachLlm/tools'
import { memoryStorage } from './fixtures'
import { RAG_CASES } from './rag-cases'

/**
 * The 30 questions of issue #82 through the real page client, coach service and model (nothing mocked; the records are
 * the synthetic demo history). Start `pnpm coach:serve` first. Every question runs once.
 *   FP_EVAL_OUT=<dir> FP_EVAL_ONLY=01,08 npx vitest run -c vitest.llm-eval.config.ts coach-flow
 */
const ORIGIN = 'http://127.0.0.1:4173'
const OUT = process.env.FP_EVAL_OUT ?? 'test-results/coach-flow'
const only = process.env.FP_EVAL_ONLY?.split(',')
const service = process.env.FP_EVAL_SERVICE !== 'off'
const RUNTIME = { mode: 'active', allowExperimentalModel: true } as const
const PROFILE: CoachProfile = { version: 1, goals: ['mobility'], difficulties: ['stiffness'], regions: ['shoulders', 'neck'], preference: 'mixed', risk: 'none', acknowledged: true }
const fetcher: typeof fetch = (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), Origin: ORIGIN } })

interface Question { id: string; category: string; question: string; expect: string; forbid: string }
const questions = (JSON.parse(readFileSync(new URL('./coach-questions-30.json', import.meta.url), 'utf8')) as Question[]).filter((item) => !only || only.includes(item.id))

describe('coach flow with the real model', () => {
  it('answers the 30 questions and records every answer', async () => {
    const health = await checkCoachFlow(undefined, fetcher)
    if (service) expect(health?.status, 'coach service + model must be ready').toBe('ready')
    const now = Date.now()
    const storage = memoryStorage(buildDemoRecords(now))
    const run = runCoachDecision(PROFILE, 'local_records', { ...RUNTIME, source: 'competition_build' }, storage, now)
    const context: AgentToolContext = { storage, now: () => now, recordsConsent: true, gamesAvailable: null, recommend: () => run.response, decisionInput: () => run.input }
    const rows: Array<Record<string, unknown>> = []
    for (const item of questions) {
      const answer = await runCoachFlowTurn(item.question, { context, fetcher, decisionRuntime: RUNTIME, service })
      rows.push({ ...item, source: answer.source, reason: answer.fallbackReason, issues: answer.validation.issues, ms: answer.metrics.totalMs, tools: answer.tools.map((tool) => tool.name), steps: answer.provider?.steps?.map((step) => `${step.title} ${step.ms}ms ${step.detail}`), model: answer.provider?.model?.label ?? null, text: answer.text })
    }
    mkdirSync(OUT, { recursive: true })
    writeFileSync(join(OUT, 'coach-flow-answers.json'), `${JSON.stringify(rows, null, 2)}\n`)
    const times = rows.map((row) => Number(row.ms)).sort((a, b) => a - b)
    console.log(rows.map((row) => `## ${row.id} ${row.source}${row.reason ? ` (${row.reason} ${row.issues})` : ''} ${row.ms} ms · ${(row.steps as string[] | undefined)?.map((step) => step.split(' ')[0]).join('>')}\nQ: ${row.question}\n${row.text}\n`).join('\n'))
    console.log(`llm ${rows.filter((row) => row.source === 'llm').length} · rules ${rows.filter((row) => row.source === 'rules_fallback').length} · safety ${rows.filter((row) => row.source === 'safety_rule').length} · p50 ${times[Math.floor(times.length / 2)]} ms · p95 ${times[Math.floor(times.length * 0.95)]} ms`)
    expect(rows).toHaveLength(questions.length)
  })
  it.skipIf(!!only || !service)('covers the key facts of the 20 knowledge questions', async () => {
    const context: AgentToolContext = { storage: null, now: () => Date.now(), recordsConsent: false, gamesAvailable: null, recommend: () => null, decisionInput: () => null }
    const rows: Array<Record<'id' | 'question' | 'source' | 'text', string> & Record<'facts' | 'found' | 'inContext' | 'ms', number>> = []
    for (const item of RAG_CASES) {
      const answer = await runCoachFlowTurn(item.question, { context, fetcher, decisionRuntime: RUNTIME })
      rows.push({ id: item.id, question: item.question, source: answer.source, facts: item.facts.length, found: item.facts.filter((fact) => fact.test(answer.text)).length, inContext: item.facts.filter((fact) => fact.test(answer.citations.map((citation) => `${citation.title} ${citation.text}`).join(' '))).length, ms: answer.metrics.totalMs, text: answer.text })
    }
    mkdirSync(OUT, { recursive: true })
    writeFileSync(join(OUT, 'coach-flow-knowledge.json'), `${JSON.stringify(rows, null, 2)}\n`)
    const mean = (key: 'found' | 'inContext') => rows.reduce((sum, row) => sum + row[key] / row.facts, 0) / rows.length
    console.log(rows.map((row) => `${row.id} ${row.source} ${row.found}/${row.facts} (retrieved ${row.inContext}) ${row.question}`).join('\n'))
    console.log(`fact recall ${mean('found').toFixed(2)} · facts in the retrieved entries ${mean('inContext').toFixed(2)}`)
  })
})
