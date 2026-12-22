import { createCoachSessionReader } from '../../coachAgent/sessionReader'
import type { SessionKind } from '../../coachAgent/readerTypes'
import type { AgentToolCall } from '../protocol'
import { focusedKind, type AgentToolContext } from '../tools'

/** Which of the page's own read-only record tools a record question needs. The page runs them, and only after consent. */

const COUNT = /(几次|多少次|多少(个)?(分钟|小时)|多久|多长时间|一共|总共|总时长|练了几天)/u
const COMPARE = /(进步|退步|提升|提高|变化|比较|对比|趋势|变好|比上次|比上回|比之前|两次)/u

function period(question: string): string | null {
  if (/上个?月/u.test(question)) return 'last_month'
  if (/(这个|本)月/u.test(question)) return 'this_month'
  if (/上个?(周|星期|礼拜)/u.test(question)) return 'last_week'
  if (/(这|本)个?(周|星期|礼拜)/u.test(question)) return 'this_week'
  return null
}

/** The kind the question names, else the report's, else whichever was trained last. */
function kindOf(question: string, context: AgentToolContext): SessionKind {
  if (/(功法|跟练|八段锦|太极|五禽|易筋|式|势)/u.test(question)) return 'routine'
  if (/热身/u.test(question)) return 'warmup'
  const focused = focusedKind(context)
  // Only the warm-up course has an overall score.
  if (!focused && /总分|综合分/u.test(question)) return 'warmup'
  if (focused || !context.storage) return focused ?? 'warmup'
  const reader = createCoachSessionReader({ storage: context.storage, now: () => Math.floor(context.now()) })
  const latest = (kind: SessionKind): number => {
    const history = reader.readHistory({ kind, limit: 64 })
    return history.ok ? Math.max(0, ...history.data.sessions.map((item) => item.summary.startedAt.value)) : 0
  }
  return latest('routine') > latest('warmup') ? 'routine' : 'warmup'
}

export function recordCalls(question: string, context: AgentToolContext): AgentToolCall[] {
  const calls: AgentToolCall[] = []
  const range = period(question)
  if (COUNT.test(question) || range) calls.push({ name: 'summarize_training', arguments: { period: range ?? 'this_week' } })
  const kind = kindOf(question, context)
  if (COMPARE.test(question)) calls.push({ name: 'compare_recent_training', arguments: { kind } })
  if (!calls.length || (!COUNT.test(question) && !range) || /报告|总分|得分|评分/u.test(question)) calls.push({ name: 'read_last_training', arguments: { kind } })
  return calls
}
