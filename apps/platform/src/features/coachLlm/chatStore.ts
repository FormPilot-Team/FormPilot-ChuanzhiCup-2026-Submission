import type { AgentChatTurn } from '../../components/web/useCoachAgentChat'
import { scopedKey, tabStorage } from '../demoData/recordStorage'
import { parseCoachActions } from './actions'

/**
 * The AI Coach conversation, kept in sessionStorage so it survives going to a training or report page and back. Tab
 * only. Demo data has its own conversation (scopedKey), removed when demo data is turned off.
 */

const KEY = 'formpilot.coach-chat:v1'
const MAX_TURNS = 20
export const INTERRUPTED_TEXT = '离开页面时这个回答还没完成，请重新提问。'

function isObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value) }

function isAnswer(value: unknown): boolean {
  return isObject(value) && typeof value.text === 'string' && typeof value.source === 'string' && isObject(value.validation) && isObject(value.metrics)
    && ['flags', 'citations', 'evidence', 'tools'].every((key) => Array.isArray(value[key]))
}

function isTurn(value: unknown): value is AgentChatTurn {
  return isObject(value) && typeof value.question === 'string' && typeof value.text === 'string' && Array.isArray(value.steps) && typeof value.drafted === 'number'
    && (value.answer === null || isAnswer(value.answer))
}

/** Restored turns get ids 1…n and negative order keys, so everything the new page adds comes after them. */
export function loadChat(): AgentChatTurn[] {
  try {
    const raw = JSON.parse(tabStorage()?.getItem(scopedKey(KEY)) ?? '[]') as unknown
    const turns = (Array.isArray(raw) ? raw.filter(isTurn) : []).slice(-MAX_TURNS)
    return turns.map((turn, index) => ({
      ...turn, id: index + 1, at: index - turns.length, running: false, thinking: false, checking: false,
      steps: turn.steps.filter((step) => !step.pending),
      text: turn.answer ? turn.text : turn.text || INTERRUPTED_TEXT,
      answer: turn.answer ? { ...turn.answer, ...(turn.answer.actions ? { actions: parseCoachActions(turn.answer.actions) } : {}) } : null,
    }))
  } catch { return [] }
}

export function saveChat(turns: readonly AgentChatTurn[]): void {
  try {
    if (turns.length) tabStorage()?.setItem(scopedKey(KEY), JSON.stringify(turns.slice(-MAX_TURNS)))
    else tabStorage()?.removeItem(scopedKey(KEY))
  } catch { /* storage full or blocked: the conversation then lasts until the page is left */ }
}
