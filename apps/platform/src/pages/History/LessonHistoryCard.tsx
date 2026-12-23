import { ArrowRight, Check, CircleDashed, Clock3, TrendingUp } from 'lucide-react'
import { lessonReportPath } from '../../app/routes'
import { lessonHeadline, type LessonSessionRecord } from '../../features/lessons/session'
import { cn } from '../../lib/cn'
import { formatDate, formatDuration } from '../Report/reportPresentation'

/** One short lesson in 我的训练: no score, only what the head reached. */
export function LessonHistoryCard({ record }: { record: LessonSessionRecord }) {
  const incomplete = record.outcome !== 'completed'
  const CompletionIcon = incomplete ? CircleDashed : Check
  return (
    <article data-testid={`history-card-${record.id}`} data-kind="lesson">
      <a
        href={lessonReportPath(record.lessonId, record.id)}
        className="group block rounded-2xl border border-slate-200 bg-white p-5 hover:border-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:p-6"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <time className="text-base font-bold text-slate-950" dateTime={new Date(record.startedAt).toISOString()}>{formatDate(record.startedAt)}</time>
              <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800" data-testid="history-lesson-label">短课 · {record.title}</span>
              <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold', incomplete ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50 text-emerald-800')}>
                <CompletionIcon size={13} aria-hidden="true" />{incomplete ? '训练未完成' : '训练完成'}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-700"><Clock3 size={16} className="text-slate-400" aria-hidden="true" />{formatDuration(record.activeMs)}</span>
              <span className="inline-flex items-center gap-2 font-bold tabular-nums text-slate-950"><TrendingUp size={16} className="text-blue-600" aria-hidden="true" />{lessonHeadline(record)}</span>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-2 self-start text-sm font-bold text-blue-700 group-hover:text-blue-800 lg:self-center">查看报告<ArrowRight size={17} aria-hidden="true" /></span>
        </div>
      </a>
    </article>
  )
}
