import { COACH_PATH } from '../../app/routes'

/**
 * Report → AI Coach hand-over: `/coach?view=questions&from=report&session=<id>`. The link carries only the record id;
 * the record itself is read on this device, and only after the user's consent on the coach page (tools.ts).
 */

/** Prefilled, never sent automatically. Worded so the router reads the record and the workflow takes the plan branch. */
export const REPORT_QUESTION = '根据我这次训练的报告，帮我调整接下来的计划。'

const SESSION_ID = /^[\w.:-]{1,128}$/u

/** Warm-up and routine reports only (AI Coach cannot read custom-action records). */
export function coachReportPath(sessionId: string): string {
  return `${COACH_PATH}?${new URLSearchParams({ view: 'questions', from: 'report', session: sessionId })}`
}

/** The record a report page handed over, or null. */
export function parseCoachReportLink(search: string): { sessionId: string; question: string } | null {
  const params = new URLSearchParams(search)
  const sessionId = params.get('session') ?? ''
  return params.get('from') === 'report' && SESSION_ID.test(sessionId) ? { sessionId, question: REPORT_QUESTION } : null
}
