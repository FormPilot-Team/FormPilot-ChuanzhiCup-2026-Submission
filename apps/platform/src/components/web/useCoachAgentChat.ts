import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AgentAnswer, AgentRunEvent, AgentToolTrace } from '../../features/coachLlm/agent'
import { checkCoachFlow } from '../../features/coachLlm/flow/health'
import type { CoachFlowHealth } from '../../features/coachLlm/flow/protocol'
import { loadChat, saveChat } from '../../features/coachLlm/chatStore'
import { parseCoachReportLink } from '../../features/coachLlm/reportLink'
import type { AgentToolContext } from '../../features/coachLlm/tools'
import { agentDeployment, agentFeatureEnabled, checkAgentHealth, createBridgeTransport, type AgentHealth } from '../../features/coachLlm/transport'

export interface AgentChatTurn {
  id: number
  /** Shared ordering key with the page's fixed-question answers. */
  at: number
  question: string
  running: boolean
  thinking: boolean
  steps: Array<AgentToolTrace & { pending?: boolean }>
  /** Characters the model has drafted so far (progress only; the draft itself is not shown before validation). */
  drafted: number
  /** The draft is being checked before it may be shown. */
  checking: boolean
  /** Validated answer text (or the rule answer). Empty until the turn's `final` event. */
  text: string
  answer: AgentAnswer | null
}

export interface ChatTimelineItem { at: number; key: string; node: ReactNode }

export interface CoachAgentChatState {
  health: AgentHealth | null
  /** Coach service state; null = not running, or a build that does not use it. */
  flow: CoachFlowHealth | null
  /**
   * What answers the next question: 'flow' = the coach service with a model, 'local' = the earlier on-device agent
   * bridge, 'rules' = neither is running (rules + knowledge base).
   */
  provider: 'local' | 'flow' | 'rules'
  turns: AgentChatTurn[]
  ready: boolean
  busy: boolean
  ask: (question: string) => Promise<void>
  cancel: () => void
  /** Empties the conversation (also the copy kept for this tab). No effect while an answer is running. */
  clear: () => void
  refresh: () => void
  /** First health probe; called when the chat is first shown, so the page makes no request before that. */
  ensureHealth: () => void
}

/**
 * Chat state for the V1.2 agent, owned by the page so the conversation survives switching coach panels, and kept in
 * sessionStorage (chatStore.ts) so it survives leaving the page for a training or report.
 * `getContext` is read at ask time (latest consent / recommendation); `nextOrder` is shared with the fixed questions.
 *
 * Questions go to FormPilot's own coach service (features/coachLlm/flow), then the local agent bridge, then rules. The
 * input is enabled as soon as the probes finish, because every answer is labelled with what produced it.
 */
export function useCoachAgentChat(getContext: () => AgentToolContext, nextOrder: () => number): CoachAgentChatState {
  const usesFlow = agentFeatureEnabled() && agentDeployment() !== 'public-demo'
  const [health, setHealth] = useState<AgentHealth | null>(null)
  /** undefined while the probe runs. */
  const [flow, setFlow] = useState<CoachFlowHealth | null | undefined>(usesFlow ? undefined : null)
  const [turns, setTurns] = useState<AgentChatTurn[]>(loadChat)
  const controller = useRef<AbortController | null>(null)
  const transport = useMemo(() => createBridgeTransport(), [])
  const nextId = useRef(turns.length + 1)
  const latest = useRef({ getContext, nextOrder })
  latest.current = { getContext, nextOrder }
  const probed = useRef(false)
  const mounted = useRef(true)

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort() } }, [])
  const probe = () => {
    if (usesFlow) {
      setFlow(undefined)
      void checkCoachFlow().then((value) => { if (mounted.current) setFlow(value) })
    }
    if (!agentFeatureEnabled()) { setHealth({ status: 'disabled', model: null }); return }
    setHealth(null)
    void checkAgentHealth().then((value) => { if (mounted.current) setHealth(value) })
  }
  // While the bridge is preloading the model, re-check every 5 s so the status turns to 已就绪 by itself.
  useEffect(() => {
    if (health?.warm !== 'loading') return undefined
    const timer = window.setTimeout(() => { void checkAgentHealth().then((value) => { if (mounted.current) setHealth(value) }) }, 5000)
    return () => window.clearTimeout(timer)
  }, [health])

  const busy = turns.some((turn) => turn.running)
  // On ask and on finish; the progress updates in between are not worth a write.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { saveChat(turns) }, [turns.length, busy])
  const provider: CoachAgentChatState['provider'] = flow?.status === 'ready' ? 'flow' : usesFlow && health !== null && health.status !== 'ready' ? 'rules' : 'local'
  const ready = usesFlow ? flow?.status === 'ready' || (flow !== undefined && health !== null) : health?.status === 'ready'
  const update = (id: number, change: (turn: AgentChatTurn) => AgentChatTurn) => setTurns((items) => items.map((turn) => (turn.id === id ? change(turn) : turn)))

  const ask = async (question: string) => {
    const text = question.trim()
    if (!text || busy || !ready || controller.current) return
    const id = nextId.current++
    const context: AgentToolContext = { ...latest.current.getContext(), focusSessionId: parseCoachReportLink(window.location.search)?.sessionId ?? null }
    // An earlier answer based on training records goes along as context only while the record consent is given.
    const usedRecords = (turn: AgentChatTurn) => turn.answer!.evidence.some((item) => item.kind === 'record' || item.kind === 'comparison')
    const history = turns.filter((turn) => turn.answer && (context.recordsConsent || !usedRecords(turn))).slice(-3).map((turn) => ({ question: turn.question, answer: turn.answer!.text }))
    setTurns((items) => [...items, { id, at: latest.current.nextOrder(), question: text, running: true, thinking: true, steps: [], drafted: 0, checking: false, text: '', answer: null }])
    const own = new AbortController()
    controller.current = own
    const onEvent = (event: AgentRunEvent) => {
      if (event.type === 'thinking') update(id, (turn) => ({ ...turn, thinking: true }))
      else if (event.type === 'tool_start') update(id, (turn) => ({ ...turn, thinking: false, steps: [...turn.steps, { name: event.name, label: event.label, arguments: event.arguments, ok: true, summary: '', errorCode: null, elapsedMs: 0, routed: false, pending: true }] }))
      else if (event.type === 'tool_end') update(id, (turn) => {
        // Replace the matching pending step; steps may finish out of order.
        const index = turn.steps.findIndex((step) => step.pending && step.name === event.trace.name)
        const at = index >= 0 ? index : turn.steps.length - 1
        return { ...turn, steps: turn.steps.map((step, i) => (i === at ? { ...event.trace } : step)) }
      })
      else if (event.type === 'drafting') update(id, (turn) => ({ ...turn, drafted: event.chars }))
      else if (event.type === 'checking') update(id, (turn) => ({ ...turn, thinking: false, checking: true }))
      else if (event.type === 'partial') update(id, (turn) => ({ ...turn, text: event.text, thinking: !event.text }))
      else if (event.type === 'final') update(id, (turn) => ({ ...turn, running: false, thinking: false, checking: false, text: event.answer.text, answer: event.answer }))
    }
    try {
      // Code-split: the agent, knowledge base and tools load on the first question, not with the page.
      const { runAgentTurn } = await import('../../features/coachLlm/agent')
      if (provider === 'flow' || provider === 'rules') {
        const { runCoachFlowTurn } = await import('../../features/coachLlm/flow/client')
        await runCoachFlowTurn(text, { context, history, signal: own.signal, onEvent, service: provider === 'flow' })
      } else {
        await runAgentTurn(text, { transport, context, history, signal: own.signal, onEvent })
      }
    } finally {
      if (controller.current === own) controller.current = null
      update(id, (turn) => (turn.running ? { ...turn, running: false, thinking: false, checking: false } : turn))
    }
  }

  return {
    health, flow: flow ?? null, provider, turns, ready, busy, ask,
    cancel: () => controller.current?.abort(),
    clear: () => { if (!controller.current) setTurns([]) },
    refresh: probe,
    ensureHealth: () => { if (!probed.current) { probed.current = true; probe() } },
  }
}
