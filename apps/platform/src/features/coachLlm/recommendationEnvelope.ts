import { recommendCoachDecision, type CoachDecisionMode, type CoachDecisionResponse } from '../coachAgent/decisionModel/engine'
import { executeAgentTool, type ToolEvidence } from './tools'

/**
 * The training recommendation the browser computes BEFORE it asks the coach service. The fp-cdm decision engine (M1/M2,
 * safety pool, risk hold, guard) runs on the user's device; the language model may phrase this result but cannot choose
 * other content. The MCP tools (server/mcp) build the same provenance from the same function.
 */

export interface DecisionProvenance {
  decision_origin: 'model' | 'rules'
  status: CoachDecisionResponse['status']
  fallback_reason: string | null
  abstained: boolean
  model_id: string | null
  model_version: string | null
  weights_fingerprint: string | null
  model_tier: string | null
  release: string | null
  guard_checked: boolean
  guard_violations: number
  data_sources: CoachDecisionResponse['dataSources'] | null
  candidate_count: number
  slate: Array<{ id: string; title: string; kind: string; rank: number | null; suitability: number | null }>
}

export interface RecommendationEnvelope {
  ok: boolean
  error_code: string | null
  summary: string
  /** Compact JSON the LLM node reads (identical to the agent tool's recommend_training result). */
  content: string
  evidence: ToolEvidence[]
  provenance: DecisionProvenance
}

export interface DecisionRuntime { mode: CoachDecisionMode; allowExperimentalModel: boolean }

export function decisionProvenance(response: CoachDecisionResponse): DecisionProvenance {
  const result = response.display?.result
  const shown = result ? [...result.chapters, ...result.routines, ...result.games] : []
  const rank = (id: string) => response.ranking.find((item) => item.id === id)
  return {
    decision_origin: response.decisionOrigin,
    status: response.status,
    fallback_reason: response.fallbackReason,
    abstained: response.abstained,
    model_id: response.model?.id ?? null,
    model_version: response.model?.version ?? null,
    weights_fingerprint: response.model?.weightsFingerprint ?? null,
    model_tier: response.model?.tier ?? null,
    release: response.model?.release ?? null,
    guard_checked: response.guard.checked,
    guard_violations: response.guard.violations.length,
    data_sources: response.dataSources ?? null,
    candidate_count: response.ranking.length,
    slate: shown.slice(0, 6).map((item) => ({
      id: item.entry.id, title: item.entry.title, kind: item.entry.kind,
      rank: response.decisionOrigin === 'model' ? rank(item.entry.id)?.rank ?? null : null,
      suitability: response.decisionOrigin === 'model' ? rank(item.entry.id)?.suitability ?? null : null,
    })),
  }
}

/** Run the decision engine on a fp-coach-decision/v1 input; null = no confirmed profile (the coach then asks for it). */
export async function buildRecommendationEnvelope(input: Record<string, unknown> | null, runtime: DecisionRuntime): Promise<RecommendationEnvelope | null> {
  if (!input) return null
  let decision: CoachDecisionResponse
  try { decision = recommendCoachDecision(input, runtime) } catch { return null }
  if (decision.status === 'profile_required' || decision.status === 'error') return null
  const execution = await executeAgentTool({ name: 'recommend_training', arguments: {} }, { storage: null, now: () => Date.now(), recordsConsent: false, gamesAvailable: null, recommend: () => decision, decisionInput: () => input })
  return { ok: execution.ok, error_code: execution.errorCode, summary: execution.summary, content: execution.content, evidence: execution.evidence, provenance: decisionProvenance(decision) }
}
