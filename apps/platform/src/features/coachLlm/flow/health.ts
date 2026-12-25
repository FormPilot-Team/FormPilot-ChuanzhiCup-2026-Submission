import { COACH_FLOW_PROTOCOL, parseFlowModel, type CoachFlowHealth } from './protocol'

/**
 * Address and health of the coach service. Small on purpose: the page loads it before the first question.
 * VITE_COACH_FLOW_URL=self: the program that serves the page passes questions on (competition-package/Launcher.cs).
 */
type FlowEnv = { VITE_COACH_FLOW_URL?: string }

export function coachFlowUrl(env: FlowEnv = (import.meta.env ?? {}) as FlowEnv): string {
  if (env.VITE_COACH_FLOW_URL === 'self') return ''
  try {
    const url = new URL(env.VITE_COACH_FLOW_URL || 'http://127.0.0.1:4324')
    if (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)) return url.origin
  } catch { /* fall through */ }
  return 'http://127.0.0.1:4324'
}

/** null = the service is not running. */
export async function checkCoachFlow(base = coachFlowUrl(), fetcher: typeof fetch = fetch, timeoutMs = 2500): Promise<CoachFlowHealth | null> {
  try {
    const response = await fetcher(`${base}/v1/coach/flow/health`, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' })
    const body = await response.json() as Partial<CoachFlowHealth>
    if (!response.ok || body.protocol !== COACH_FLOW_PROTOCOL) return null
    const models = (Array.isArray(body.models) ? body.models : []).flatMap((item) => parseFlowModel(item) ?? [])
    return { protocol: COACH_FLOW_PROTOCOL, status: body.status === 'ready' && models.length ? 'ready' : 'no_model', models }
  } catch { return null }
}
