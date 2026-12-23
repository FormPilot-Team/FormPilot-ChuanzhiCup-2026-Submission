import { checkedSoFar, checkFlowAnswer, directRecordAnswer, flowContext, flowRuleAnswer, flowSafetyAnswer, planAnswer, questionInContext, tidyAnswer } from '../../src/features/coachLlm/flow/context'
import { flowIntent } from '../../src/features/coachLlm/flow/intent'
import { COACH_FLOW_RESULT, type CoachFlowEvent, type CoachFlowRequest, type CoachFlowResult, type FlowBranch, type FlowStep, type FlowStepId } from '../../src/features/coachLlm/flow/protocol'
import type { FlowModel } from './models'
import { flowMessages, INTENT_BRANCH, INTENT_SYSTEM, rewriteMessage } from './prompts'

/**
 * One coaching turn. The order is fixed and written as ordinary code; the model is asked for at most three short texts
 * (an intent letter when the wording is unclear, the answer, one rewrite) and never decides what may be shown.
 */
export interface FlowOptions {
  /** In order of preference; the next one is used when a call fails. */
  models: readonly FlowModel[]
  onEvent?: (event: CoachFlowEvent) => void
  signal: AbortSignal
  /** Per model call. */
  callTimeoutMs?: number
  now?: () => number
}

const BRANCH_TEXT: Readonly<Record<FlowBranch, string>> = { plan: '安排训练', record: '看训练记录', knowledge: '动作与训练常识', general: '其他问题' }

export async function runCoachFlow(request: CoachFlowRequest, options: FlowOptions): Promise<CoachFlowResult> {
  const now = options.now ?? (() => performance.now())
  const started = now()
  const steps: FlowStep[] = []
  let used: FlowModel | null = null

  async function step<T>(id: FlowStepId, title: string, run: () => Promise<{ value: T; detail: string; ok?: boolean }> | { value: T; detail: string; ok?: boolean }): Promise<T> {
    options.onEvent?.({ type: 'step', phase: 'started', id, title })
    const at = now()
    const { value, detail, ok = true } = await run()
    const done: FlowStep = { id, title, detail, ok, ms: Math.round(now() - at) }
    steps.push(done)
    options.onEvent?.({ type: 'step', phase: 'finished', step: done })
    return value
  }

  /** First model that answers; a failing one is skipped for the rest of the turn. */
  const failed = new Set<FlowModel>()
  async function ask(messages: Parameters<FlowModel['complete']>[0], maxTokens: number, onText?: (text: string) => void): Promise<string | null> {
    for (const model of options.models) {
      if (failed.has(model)) continue
      if (options.signal.aborted) throw new Error('CANCELLED')
      try {
        const signal = AbortSignal.any([options.signal, AbortSignal.timeout(options.callTimeoutMs ?? 60_000)])
        const text = await model.complete(messages, { maxTokens, signal, onText })
        used = model
        return text
      } catch {
        if (options.signal.aborted) throw new Error('CANCELLED')
        failed.add(model)
      }
    }
    return null
  }

  const finish = (result: Pick<CoachFlowResult, 'answer' | 'source' | 'branch' | 'issues' | 'fallbackReason' | 'citations'>): CoachFlowResult =>
    ({ contract: COACH_FLOW_RESULT, ...result, steps, model: result.source === 'llm' ? used?.info ?? null : null, elapsedMs: Math.round(now() - started) })

  const blocked = await step('safety', '安全检查', () => {
    const safety = flowSafetyAnswer(request.question)
    return { value: safety?.answer ?? null, detail: safety ? `${safety.reason}，不问模型` : '没有风险，继续' }
  })
  if (blocked) return finish({ answer: blocked, source: 'safety_rule', branch: null, issues: [], fallbackReason: null, citations: [] })

  const branch = await step<FlowBranch>('intent', '判断问题类型', async () => {
    if (request.records?.length) return { value: 'record', detail: BRANCH_TEXT.record }
    const clear = flowIntent(questionInContext(request.question, request.history))
    if (clear) return { value: clear, detail: BRANCH_TEXT[clear] }
    const letter = /[A-D]/u.exec(await ask([{ role: 'system', content: INTENT_SYSTEM }, { role: 'user', content: request.question.slice(0, 300) }], 4) ?? '')?.[0]
    const value = letter ? INTENT_BRANCH[letter] : 'general'
    return { value, detail: `${BRANCH_TEXT[value]}${letter ? '（由模型判断）' : ''}` }
  })

  const context = flowContext(request, branch)
  if (branch === 'knowledge' || context.knowledge.length) {
    await step('knowledge', '查知识库', () => ({ value: null, ok: context.knowledge.length > 0, detail: context.knowledge.length ? context.knowledge.map((item) => item.chunk.title).slice(0, 3).join('；') : '没有足够相关的条目' }))
  }
  if (context.schedule) await step('schedule', '排时间', () => ({ value: null, detail: `${context.schedule!.assumed ? '没说时间，按' : '按'} ${context.schedule!.budget} 分钟，实际 ${context.schedule!.total} 分钟` }))

  const citations = context.knowledge.map((item) => ({ ref: item.ref, chunkId: item.chunk.id }))
  const rules = (issues: string[], reason: string) => finish({ answer: flowRuleAnswer(request, branch, context), source: 'rules_fallback', branch, issues, fallbackReason: reason, citations })
  const direct = branch === 'record' ? directRecordAnswer(request.records, request.question) : null
  if (direct) return rules([], direct.reason)
  if (!options.models.length) return rules([], 'NO_MODEL')

  const prompt = flowMessages(request, branch, context)
  const messages = [{ role: 'system' as const, content: prompt.system }, { role: 'user' as const, content: prompt.user }]
  // Shown while it is written: only finished sentences, and only as long as everything so far passes the check.
  let shown = ''
  const show = (text: string) => { shown = text; options.onEvent?.({ type: 'partial', text, branch, citations }) }
  const live = () => {
    let seen = 0
    return (text: string) => {
      const end = Math.max(...['。', '！', '？', '\n', ']'].map((mark) => text.lastIndexOf(mark)))
      if (end + 1 <= seen) return
      seen = end + 1
      const part = checkedSoFar(text, request.question, context)
      if (part && part !== shown) show(part)
    }
  }
  const draft = await step('model', '组织回答', async () => {
    const value = await ask(messages, 600, options.onEvent && live())
    return { value, ok: value !== null, detail: value === null ? '模型没有响应' : used!.info.label }
  })
  if (draft === null) return rules(['MODEL_UNAVAILABLE'], 'MODEL_UNAVAILABLE')
  const check = (text: string) => step('check', '核对回答', () => {
    const value = checkFlowAnswer(planAnswer(tidyAnswer(text), context), request.question, context)
    return { value, ok: value.ok, detail: value.ok ? '数字、出处和医疗表述都通过' : `没有通过：${value.issues.join('、')}` }
  })
  let checked = await check(draft)
  if (!checked.ok) {
    if (shown) show('')
    const again = await step('rewrite', '改写一次', async () => {
      const value = await ask([messages[0], { role: 'user', content: `${prompt.user}\n\n${rewriteMessage(draft, checked.issues)}` }], 600, options.onEvent && live())
      return { value, ok: value !== null, detail: value === null ? '模型没有响应' : '按检查意见重写' }
    })
    if (again !== null) checked = await check(again)
  }
  if (!checked.ok) return rules(checked.issues, 'CHECK_FAILED')
  return finish({ answer: checked.text, source: 'llm', branch, issues: checked.issues, fallbackReason: null, citations })
}
