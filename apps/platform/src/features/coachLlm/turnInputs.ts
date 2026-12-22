import { collectLocalDecisionInput } from '../coachAgent/decisionModel/engine/platform'
import type { CoachProfile } from '../coachAgent/recommendation/types'
import type { AgentToolContext } from './tools'

/**
 * The decision input behind the recommendation that a coach service receives. The profile is what the user confirmed on
 * the page; history and report summaries may influence it only with the chat's own record consent, otherwise they are
 * removed and the decision engine ranks on the profile alone. With it, they are read again for every question, so a
 * training the user has just finished already counts: this is what adjusts the plan.
 */
export function cloudDecisionInput(context: AgentToolContext): Record<string, unknown> | null {
  let raw: unknown
  try { raw = context.decisionInput?.() } catch { return null }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const input = { ...(raw as Record<string, unknown>) }
  if (input.contract !== 'fp-coach-decision/v1' || !input.profile) return null
  if (context.recordsConsent && context.storage) {
    const local = collectLocalDecisionInput(input.profile as CoachProfile, { storage: context.storage, now: Math.floor(context.now()), consent: 'granted' })
    delete local.gameHistory
    return { ...local }
  }
  delete input.gameHistory
  if (!context.recordsConsent) { delete input.trainingHistory; delete input.latestReport }
  return input
}
