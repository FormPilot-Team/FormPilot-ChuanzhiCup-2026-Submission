import { useEffect, useId, useRef, useState } from 'react'
import { Activity, ArrowRight, Check, ChevronDown, CircleDashed, FileText, Layers, ListChecks, Play, ShieldCheck, Sparkles, TrendingUp } from 'lucide-react'
import { HISTORY_PATH, reportPath, routinePath, routineTrainingPath } from '../../app/routes'
import { coachReportPath } from '../../features/coachLlm/reportLink'
import { ROUTINE_ACCENT } from '../../components/routines/routineTheme'
import { DigitalHumanPoseFrame } from '../../components/web/DigitalHumanPoseFrame'
import type { FollowAlongRegion } from '../../features/routines/followAlong/matcher'
import {
  REGION_LABEL, SIMILARITY_BAND_LABEL, type RoutineChapterReport, type RoutineComparison, type RoutineReport, type SimilarityBand,
} from '../../features/routines/report/routineReport'
import { chapterDisplayName, formatClock, scopeTitle } from '../../features/routines/scope'
import { cn } from '../../lib/cn'
import { formatDate, formatDuration, formatShortDate, scoreTone } from './reportPresentation'
import { RoutineAnalyzerSection } from './RoutineAnalyzerSection'
import { MiniBar, ReportLayout, type ScoreTone } from './reportShell'
import { RoutineTechniqueSection } from './scoreExplanation'

const REGIONS: ReadonlyArray<FollowAlongRegion> = ['arms', 'torso', 'legs']

const BAND_BADGE: Readonly<Record<SimilarityBand, string>> = {
  high: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80',
  fair: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80',
  low: 'bg-coral-50 text-coral-600 ring-1 ring-coral-500/30',
}

/** Original vibrant segment bar colors restored from b510eac */
const STRIP_FILL: Readonly<Record<SimilarityBand, string>> = {
  high: 'bg-emerald-400/85 text-emerald-950',
  fair: 'bg-amber-300/90 text-amber-950',
  low: 'bg-coral-500/80 text-white',
}

const RING_GRADIENTS: Readonly<Record<ScoreTone, [string, string, string]>> = {
  good: ['#10b981', '#14b8a6', '#38bdf8'],
  fair: ['#3b82f6', '#6366f1', '#38bdf8'],
  low: ['#ff735c', '#f97316', '#fbbf24'],
  none: ['#cbd5e1', '#cbd5e1', '#cbd5e1'],
}

function percent(value: number): number {
  return Math.round(value * 100)
}

function deltaText(delta: number | null, trend: RoutineComparison['similarityTrend'], unit: string): string | null {
  if (delta === null || trend === null) return null
  if (trend === 'flat') return '基本持平'
  return delta > 0 ? `提升 ${delta}${unit}` : `下降 ${Math.abs(delta)}${unit}`
}

function tempoLabel(tempo: RoutineReport['tempo']): string {
  if (tempo === 'behind') return '常慢于视频'
  if (tempo === 'ahead') return '常快于视频'
  return '基本跟上视频'
}

/** One sentence from the report's own numbers: how much was followed, how closely and in what rhythm. */
function routineSummary(report: RoutineReport): string {
  const followed = report.complete && report.coverage >= 0.9 ? '完整跟练了本次内容' : `跟练了 ${percent(report.coverage)}% 的内容`
  if (report.similarity === null) return `${followed}，识别数据不足，暂时无法给出跟练相似度。`
  const band = SIMILARITY_BAND_LABEL[report.band as SimilarityBand]
  return `${followed}，与标准视频${band}（${report.similarity}%），节奏${tempoLabel(report.tempo)}。`
}

function formatActivityDuration(ms: number): string {
  return ms > 0 && ms < 1000 ? '不足 1 秒' : formatDuration(ms)
}

/** Enlarged ~152px gradient SVG progress ring for the score card. */
function GradientScoreRing({ value, tone }: { value: number | null; tone: ScoreTone }) {
  const gradId = useId()
  const [c1, c2, c3] = RING_GRADIENTS[tone]
  const radius = 62
  const circumference = 2 * Math.PI * radius
  const share = value === null ? 0 : Math.min(100, Math.max(0, value)) / 100
  return (
    <svg viewBox="0 0 152 152" className="size-full -rotate-90 drop-shadow-[0_6px_14px_rgba(75,104,135,0.16)]" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c1} />
          <stop offset="55%" stopColor={c2} />
          <stop offset="100%" stopColor={c3} />
        </linearGradient>
      </defs>
      <circle cx="76" cy="76" r={radius} fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="12" />
      {value === null ? null : (
        <circle
          cx="76"
          cy="76"
          r={radius}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${circumference * share} ${circumference}`}
        />
      )}
    </svg>
  )
}

/**
 * First screen: Three rich cards — 成绩 (~152px gradient ring), 最主要的问题 (soft coral + routine poster),
 * 下一步 (original warm gradient + dark primary CTA + lime secondary CTA + 「更多」).
 */
export function RoutineReportHero({ report }: { report: RoutineReport }) {
  const { record, program } = report
  const comparison = report.comparison
  const similarityChange = deltaText(comparison.similarityDelta, comparison.similarityTrend, ' 分')
  const chapterCount = report.chapters.length
  const StatusIcon = report.complete ? Check : CircleDashed
  const score = report.similarity
  const tone = scoreTone(score)

  const weakest = report.weakestChapter
  const primaryFocus = report.focusItems[0]
  const focusChapterId = primaryFocus?.chapterId ?? (weakest && weakest.similarity !== null && weakest.band !== 'high' ? weakest.chapter.id : null)
  const focusChapter = focusChapterId ? program.chapters.find((chapter) => chapter.id === focusChapterId) : undefined
  const below = weakest && weakest.similarity !== null && report.similarity !== null ? report.similarity - weakest.similarity : null

  const scope = record.scope
  const poseChapterId = scope.kind === 'form'
    ? scope.chapterId
    : (weakest && weakest.similarity !== null && weakest.band !== 'high' ? weakest.chapter.id : null)
  const poseChapter = poseChapterId ? program.chapters.find((chapter) => chapter.id === poseChapterId) : undefined
  const poseStageRef = useRef<HTMLDivElement>(null)
  const [shadowStyle, setShadowStyle] = useState<{ left: string; width: string } | null>(null)

  useEffect(() => {
    setShadowStyle(null)
    const stage = poseStageRef.current
    if (!stage) return

    let frame = 0
    const measure = () => {
      const video = stage.querySelector('video[data-pose-frame="ready"]') as HTMLVideoElement | null
      const img = video ? null : (stage.querySelector('img') as HTMLImageElement | null)
      const media = video ?? img
      if (!media) return

      const natW = video ? video.videoWidth : img!.naturalWidth
      const natH = video ? video.videoHeight : img!.naturalHeight
      const stageW = stage.clientWidth
      const stageH = stage.clientHeight
      if (!natW || !natH || !stageW || !stageH) return

      const cw = 96
      const ch = Math.max(48, Math.round((cw * natH) / natW))
      const canvas = document.createElement('canvas')
      canvas.width = cw
      canvas.height = ch
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      let data: Uint8ClampedArray
      try {
        ctx.drawImage(media, 0, 0, cw, ch)
        data = ctx.getImageData(0, 0, cw, ch).data
      } catch {
        return
      }

      let bottomY = -1
      for (let y = ch - 1; y >= 0 && bottomY < 0; y -= 1) {
        const row = y * cw * 4
        for (let x = 0; x < cw; x += 1) {
          if (data[row + x * 4 + 3] > 40) {
            bottomY = y
            break
          }
        }
      }
      if (bottomY < 0) return

      const topY = Math.max(0, bottomY - Math.max(4, Math.round(ch * 0.1)))
      let minX = cw
      let maxX = -1
      for (let y = topY; y <= bottomY; y += 1) {
        const row = y * cw * 4
        for (let x = 0; x < cw; x += 1) {
          if (data[row + x * 4 + 3] > 40) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
          }
        }
      }
      if (minX > maxX) return

      const cx = ((minX + maxX) / 2 + 0.5) / cw
      const span = (maxX - minX + 1) / cw
      const transform = window.getComputedStyle(media).transform
      const match = /^matrix\(([^,]+)/.exec(transform)
      const parsedScale = match ? Math.abs(Number(match[1])) : 1
      const scaleX = Number.isFinite(parsedScale) && parsedScale > 0 ? parsedScale : 1
      const fitW = Math.min(stageW, stageH * (natW / natH))
      const dx = (cx - 0.5) * fitW * scaleX
      const leftPct = Math.min(72, Math.max(28, 50 + (dx / stageW) * 100))
      const widthPx = Math.round(Math.min(220, Math.max(96, span * fitW * scaleX + 28)))
      setShadowStyle({ left: `${leftPct.toFixed(1)}%`, width: `${widthPx}px` })
    }

    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }

    schedule()
    const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver(schedule) : null
    observer?.observe(stage, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-pose-frame', 'src'] })
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    resizeObserver?.observe(stage)
    stage.addEventListener('load', schedule, true)

    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      resizeObserver?.disconnect()
      stage.removeEventListener('load', schedule, true)
    }
  }, [program.id, poseChapterId])

  const coachHref = coachReportPath(record.id)
  const canSingleForm = Boolean(focusChapter && focusChapter.kind === 'form' && !(scope.kind === 'form' && scope.chapterId === focusChapter.id))
  const secondaryHref = canSingleForm && focusChapter
    ? routineTrainingPath(program.id, focusChapter.id)
    : routineTrainingPath(program.id, scope.kind === 'form' ? scope.chapterId : undefined)
  const secondaryLabel = canSingleForm && focusChapter ? `单练${focusChapter.label}` : (scope.kind === 'full' ? '整套再练一次' : '再练这一段')
  const secondaryTestId = canSingleForm ? 'routine-next-form' : 'routine-next-again'

  const region = report.weakestRegion
  const hasProblem = Boolean((weakest && weakest.similarity !== null && weakest.band !== 'high') || (region && (report.regions[region] ?? 100) < 70))

  return (
    <section className="min-w-0" aria-labelledby="report-title" data-testid="report-summary" data-report-kind="routine">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold', report.complete ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80' : 'bg-white/80 text-[#5d6b7d] ring-1 ring-slate-200/80')}>
              <StatusIcon size={14} aria-hidden="true" />
              {report.complete ? '跟练完成' : '本次跟练未完整完成'}
            </span>
            <span className="rounded-full bg-white/75 px-3 py-1 text-xs font-semibold text-[#5d6b7d] ring-1 ring-white/90">
              {scopeTitle(program, scope)}
            </span>
            <span className="text-xs font-medium text-[#5d6b7d]">{formatDate(record.startedAt)}</span>
          </div>
          <h1 id="report-title" className="mt-2.5 text-balance text-3xl font-extrabold tracking-tight text-[#162033] sm:text-4xl">
            {program.title}跟练报告
          </h1>
        </div>
      </div>

      {/* Three-Card Hero Bento */}
      <div className="mt-5 grid min-w-0 gap-5 lg:grid-cols-12">
        {/* Card 1: 成绩 (~152px gradient score ring + 4 key facts) */}
        <article className="fp-card flex min-w-0 flex-col p-6 lg:col-span-4" aria-label="练得怎么样" data-testid="report-q-result">
          <p className="text-xs font-bold tracking-[0.08em] text-[#5d6b7d]">练得怎么样</p>
          <div className="mt-4 flex items-center gap-5" data-testid="routine-report-similarity">
            <span className="relative grid size-[152px] shrink-0 place-items-center">
              <span className="absolute inset-0"><GradientScoreRing value={score} tone={tone} /></span>
              {score === null ? (
                <span className="relative px-2 text-center text-sm font-semibold text-[#5d6b7d]">暂无</span>
              ) : (
                <span className="relative flex flex-col items-center">
                  <span className="text-4xl font-extrabold tabular-nums tracking-tight text-[#162033]">
                    {score}<span className="text-xl font-bold">%</span>
                  </span>
                  <span className="mt-0.5 text-xs font-semibold text-[#5d6b7d]">{SIMILARITY_BAND_LABEL[report.band as SimilarityBand]}</span>
                </span>
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold leading-snug text-[#162033]">
                {score === null ? '暂无跟练相似度' : '跟练相似度'}
              </p>
              {comparison.available ? (
                <span className={cn('mt-2 inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold', comparison.similarityTrend === 'down' ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80' : comparison.similarityTrend === 'up' ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80' : 'bg-slate-100 text-slate-600')}>
                  相比上次{similarityChange ?? '基本持平'}
                </span>
              ) : (
                <p className="mt-1.5 text-xs leading-5 text-[#5d6b7d]">{comparison.reason}</p>
              )}
              {comparison.available && comparison.previousStartedAt !== null ? (
                <p className="mt-1.5 text-xs text-[#5d6b7d]">对比 {formatShortDate(comparison.previousStartedAt)}</p>
              ) : null}
            </div>
          </div>

          <p className="mt-4 text-pretty text-sm font-medium leading-6 text-[#162033]">{routineSummary(report)}</p>
          {report.pacing ? (
            <p className="mt-2 text-xs leading-5 text-[#5d6b7d]" data-testid="routine-report-pacing" data-slowdowns={report.pacing.slowdowns} data-slowed-seconds={report.pacing.slowedSeconds}>
              {report.pacing.text}
            </p>
          ) : null}

          <dl className="mt-auto grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-200/60 pt-4 text-sm" data-testid="report-facts">
            <div>
              <dt className="text-xs text-[#5d6b7d]">完成度</dt>
              <dd className="mt-0.5 font-bold tabular-nums text-[#162033]">{percent(report.coverage)}% · {formatClock(report.coveredSeconds)} / {formatClock(report.totalSeconds)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5d6b7d]">训练时间</dt>
              <dd className="mt-0.5 font-bold tabular-nums text-[#162033]">{formatDuration(record.activeMs > 0 ? record.activeMs : null)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5d6b7d]">章节数</dt>
              <dd className="mt-0.5 font-bold tabular-nums text-[#162033]">{chapterCount > 1 ? `${chapterCount} 段` : '单独一段'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5d6b7d]">节奏同步</dt>
              <dd className="mt-0.5 font-bold tabular-nums text-[#162033]">{report.syncShare === null ? '—' : `${report.syncShare}%`}</dd>
            </div>
          </dl>
        </article>

        {/* Card 2: 最主要的问题 (soft coral card + ~220px matching pose frame, no duplicate avg comparison) */}
        <article
          className={cn('fpr-problem-card flex min-w-0 flex-col justify-between p-6 lg:col-span-4', !hasProblem && 'is-good')}
          aria-label="最主要的问题"
          data-testid="routine-report-focus"
        >
          <div className="relative z-10 min-w-0" data-testid="report-q-problem">
            <p className={cn('text-xs font-bold tracking-[0.08em]', hasProblem ? 'text-coral-600' : 'text-emerald-700')}>
              最主要的问题
            </p>
            {weakest && weakest.similarity !== null && weakest.band !== 'high' ? (
              <div className="mt-3" data-testid="routine-report-problem" data-chapter-id={weakest.chapter.id}>
                <h2 className="text-balance text-xl font-extrabold leading-snug text-[#162033]">{chapterDisplayName(weakest.chapter)}</h2>
                <p className="mt-2.5">
                  <span className={cn('inline-flex rounded-full px-3 py-1 text-xs font-bold tabular-nums', BAND_BADGE[weakest.band as SimilarityBand])}>
                    相似度 {weakest.similarity}%{below !== null && below > 0 ? ` · 比本次平均低 ${below} 个百分点` : ''}
                  </span>
                </p>
                <p className="mt-3 text-pretty text-sm font-medium leading-6 text-[#162033]">要领：{weakest.chapter.cue}</p>
                {weakest.tempo ? (
                  <p className="mt-1 text-xs font-medium text-[#5d6b7d]">节奏：{weakest.tempo === 'behind' ? '这一段常慢于视频' : '这一段常快于视频'}</p>
                ) : null}
              </div>
            ) : region && (report.regions[region] ?? 100) < 70 ? (
              <div className="mt-3">
                <h2 className="text-balance text-xl font-extrabold text-[#162033]">{REGION_LABEL[region]}与示范差异最大（{report.regions[region]}%）</h2>
                {primaryFocus?.detail ? <p className="mt-2.5 text-sm leading-6 text-[#162033]">{primaryFocus.detail}</p> : null}
              </div>
            ) : (
              <div className="mt-3">
                <h2 className="text-balance text-xl font-extrabold text-[#162033]">
                  {report.similarity !== null ? '本次没有明显薄弱的段落或部位' : '本次识别数据不足，暂时无法判断主要问题'}
                </h2>
                {primaryFocus?.detail ? <p className="mt-2.5 text-sm leading-6 text-[#5d6b7d]">{primaryFocus.detail}</p> : null}
              </div>
            )}
          </div>

          {/* Enlarged uncropped full-body pose frame with foot-aligned floor shadow */}
          <div className="mt-1 flex items-end justify-center">
            <div
              ref={poseStageRef}
              className="fpr-pose-stage relative h-[288px] w-full max-w-[356px] shrink-0 overflow-hidden"
              data-pose-chapter={poseChapterId ?? ''}
            >
              <span
                className="pointer-events-none absolute bottom-0.5 left-1/2 z-0 h-3.5 w-40 -translate-x-1/2 rounded-full bg-[#162033]/18 blur-[6px]"
                style={shadowStyle ?? undefined}
                data-testid="routine-report-pose-shadow"
                aria-hidden="true"
              />
              <DigitalHumanPoseFrame
                programId={program.id}
                chapterId={poseChapterId}
                formLabel={poseChapter ? chapterDisplayName(poseChapter) : undefined}
                className="relative z-10 size-full object-contain object-bottom drop-shadow-[0_10px_18px_rgba(22,32,51,0.14)]"
              />
            </div>
          </div>
        </article>

        {/* Card 3: 下一步 (original warm gradient + dark primary CTA + lime secondary CTA + 更多; no repeated cue) */}
        <article className="fpr-next-card flex min-w-0 flex-col p-6 lg:col-span-4" aria-label="下一步做什么" data-testid="report-q-next">
          <p className="text-xs font-bold tracking-[0.08em] text-[#5d6b7d]">下一步做什么</p>
          <h2 className="mt-3 text-balance text-xl font-extrabold leading-snug text-[#162033]">
            {primaryFocus ? primaryFocus.title : '结合本次报告调整下一次练习计划'}
          </h2>
          <p className="mt-2 text-pretty text-sm leading-6 text-[#5d6b7d]">
            下一次会生成新的独立报告，并与本次对比。
          </p>

          <div className="mt-auto flex flex-col gap-2.5 pt-6">
            <a href={coachHref} className="fp-cta-dark w-full py-3.5 text-[15px]" data-testid="report-ask-coach">
              <Sparkles size={16} className="text-[#d9f54a]" aria-hidden="true" />
              <span>让 AI 教练调整计划</span>
              <ArrowRight size={15} aria-hidden="true" />
            </a>
            <a href={secondaryHref} className="fp-cta w-full py-3 text-[15px]" data-testid={secondaryTestId}>
              <span>{secondaryLabel}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </a>
            <details className="fpc-more w-full" data-testid="routine-report-more">
              <summary className="secondary-button flex w-full cursor-pointer items-center justify-center gap-1.5 py-2.5">
                <span>更多操作</span>
                <ChevronDown size={15} aria-hidden="true" />
              </summary>
              <div className="fpc-more-menu" style={{ left: 0, right: 0 }}>
                {canSingleForm ? (
                  <a className="fpc-more-item" href={routineTrainingPath(program.id, scope.kind === 'form' ? scope.chapterId : undefined)} data-testid="routine-next-again">
                    {scope.kind === 'full' ? '整套再练一次' : '再练这一段'}
                  </a>
                ) : null}
                <a className="fpc-more-item" href={routinePath(program.id)} data-testid="routine-next-detail">看示范与动作要领</a>
                <a className="fpc-more-item" href={HISTORY_PATH}>查看训练记录</a>
                {comparison.available && comparison.previousId ? (
                  <a className="fpc-more-item" href={reportPath(comparison.previousId)}>查看上次报告</a>
                ) : null}
              </div>
            </details>
          </div>
        </article>
      </div>
    </section>
  )
}

/** 分段表现: vibrant original colors + full 4-item legend including 「数据不足」. */
function SegmentsSection({ report }: { report: RoutineReport }) {
  if (report.chapters.length < 2) return null
  const flex = (item: RoutineChapterReport) => `${Math.max(1, item.chapter.endSeconds - item.chapter.startSeconds)} 1 0%`
  return (
    <section className="report-panel p-5 sm:p-6" aria-labelledby="routine-segments-title" data-testid="routine-report-segments">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="routine-segments-title" className="text-lg font-bold text-[#162033]">分段表现</h2>
          <span className="text-xs text-[#5d6b7d]">宽度 = 段落时长 · 颜色 = 跟练相似度</span>
        </div>
        <div className="flex flex-wrap gap-3.5 text-xs font-medium text-[#5d6b7d]" aria-label="颜色说明">
          <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-emerald-400" aria-hidden="true" />≥ 80% {SIMILARITY_BAND_LABEL.high}</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-amber-300" aria-hidden="true" />60–79% {SIMILARITY_BAND_LABEL.fair}</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-coral-500" aria-hidden="true" />&lt; 60% {SIMILARITY_BAND_LABEL.low}</span>
          <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-slate-200" aria-hidden="true" />数据不足</span>
        </div>
      </div>
      <div className="mt-4 flex h-12 gap-1.5" role="img" aria-label={report.chapters.map((item) => `${chapterDisplayName(item.chapter)} ${item.similarity === null ? '数据不足' : `${item.similarity}%`}`).join('，')}>
        {report.chapters.map((item) => (
          <div
            key={item.chapter.id}
            className={cn('grid min-w-0 place-items-center overflow-hidden rounded-xl text-sm font-bold tabular-nums', item.band ? STRIP_FILL[item.band] : 'bg-slate-200/80 text-slate-600')}
            style={{ flex: flex(item) }}
            title={chapterDisplayName(item.chapter)}
            data-segment-id={item.chapter.id}
            data-segment-band={item.band ?? 'none'}
          >
            {item.similarity ?? '—'}
          </div>
        ))}
      </div>
      <div className="mt-2 hidden gap-1.5 text-xs text-[#5d6b7d] sm:flex" aria-hidden="true">
        {report.chapters.map((item) => (
          <span key={item.chapter.id} className={cn('min-w-0 truncate', report.weakestChapter?.chapter.id === item.chapter.id && 'font-bold text-coral-600')} style={{ flex: flex(item) }}>
            {item.chapter.kind === 'form' ? `${item.chapter.formNumber} ${item.chapter.name.slice(0, 4)}` : item.chapter.label}
          </span>
        ))}
      </div>
    </section>
  )
}

function ChapterRow({ item, report }: { item: RoutineChapterReport; report: RoutineReport }) {
  const accent = ROUTINE_ACCENT[report.program.accent]
  const { chapter } = item
  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,0.95fr)_auto]" data-testid={`routine-report-chapter-${chapter.id}`}>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold tabular-nums', chapter.kind === 'form' ? accent.chip : 'bg-slate-100 text-slate-500')}>{chapter.kind === 'form' ? chapter.formNumber : chapter.kind === 'opening' ? '起' : '收'}</span>
        <p className="min-w-0 truncate text-sm font-semibold text-[#162033]" title={chapterDisplayName(chapter)}>{chapterDisplayName(chapter)}</p>
      </div>
      <div className="order-last col-span-2 flex min-w-0 items-center gap-2 text-xs text-[#5d6b7d] sm:order-none sm:col-span-1">
        <span className="w-16 shrink-0 sm:w-auto sm:flex-1"><MiniBar value={percent(item.coverage)} tone="fair" /></span>
        <span className="tabular-nums">{percent(item.coverage)}%</span>
      </div>
      <div className="hidden min-w-0 flex-wrap items-center gap-1.5 text-xs sm:flex">
        {item.similarity === null ? (
          <span className="text-[#5d6b7d]">{item.coverage > 0 ? '数据不足' : '未跟练'}</span>
        ) : (
          <>
            <span className="font-bold tabular-nums text-[#162033]">{item.similarity}%</span>
            <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold', BAND_BADGE[item.band as SimilarityBand])}>{SIMILARITY_BAND_LABEL[item.band as SimilarityBand]}</span>
            {item.tempo ? <span className="font-medium text-amber-700">{item.tempo === 'behind' ? '偏慢' : '偏快'}</span> : null}
          </>
        )}
      </div>
      <div className="flex items-center justify-end gap-2">
        <span className="text-xs font-bold tabular-nums text-[#162033] sm:hidden">{item.similarity === null ? '—' : `${item.similarity}%`}</span>
        {chapter.kind === 'form' ? (
          <a href={routineTrainingPath(report.program.id, chapter.id)} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#162033] transition hover:bg-[#192233] hover:text-white" aria-label={`单独练习 ${chapterDisplayName(chapter)}`}><Play size={11} aria-hidden="true" />单练</a>
        ) : <span className="w-10" aria-hidden="true" />}
      </div>
    </li>
  )
}

function FoldCard({ icon: Icon, title, summary, testId, children }: {
  icon: typeof ListChecks
  title: string
  summary: string
  testId?: string
  children: React.ReactNode
}) {
  return (
    <details className="group fpr-fold-card min-w-0" data-testid={testId}>
      <summary className="flex cursor-pointer list-none items-center gap-3.5 px-5 py-4 marker:content-none">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-sky-100/90 to-indigo-100/75 text-[#2d66b8] ring-1 ring-white/90" aria-hidden="true">
          <Icon size={18} strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold text-[#162033]">{title}</h3>
          <p className="mt-0.5 truncate text-xs text-[#5d6b7d]">{summary}</p>
        </div>
        <ChevronDown size={18} className="shrink-0 text-[#5d6b7d] transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="border-t border-slate-200/60 px-5 py-4">{children}</div>
    </details>
  )
}

export function RoutineReportView({ report }: { report: RoutineReport }) {
  const comparison = report.comparison
  const { activity } = report.record
  const regionSummary = REGIONS.map((region) => `${REGION_LABEL[region]} ${report.regions[region] ?? '—'}`).join(' · ')

  return (
    <ReportLayout dataRoutine={report.program.id}>
      <RoutineReportHero report={report} />
      <SegmentsSection report={report} />

      {/* Four folded detail cards arranged in a clean 2x2 grid (zero scores/notes changed or deleted) */}
      <div className="grid items-start gap-4 md:grid-cols-2" data-testid="routine-report-folds">
        <FoldCard icon={ListChecks} title="分段明细" summary={`共 ${report.chapters.length} 段 · 展开查看每式相似度与单练入口`} testId="routine-report-chapters">
          <ol className="divide-y divide-slate-100">
            {report.chapters.map((item) => <ChapterRow key={item.chapter.id} item={item} report={report} />)}
          </ol>
        </FoldCard>

        <FoldCard icon={Layers} title="分区表现" summary={regionSummary} testId="routine-report-overview">
          <p className="flex items-start gap-2 text-xs leading-5 text-[#5d6b7d]">
            <Activity size={15} className="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
            跟练相似度：你与标准视频在同一时刻的身体姿态与节奏的视觉接近程度，不等于动作规范评价；数值只来自识别可靠的时刻。
          </p>
          <dl className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50/90 p-3">
              <dt className="text-xs text-[#5d6b7d]">跟练相似度</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-[#162033]">{report.similarity === null ? '—' : `${report.similarity}%`}</dd>
              <div className="mt-1.5"><MiniBar value={report.similarity} tone={scoreTone(report.similarity)} /></div>
            </div>
            <div className="rounded-xl bg-slate-50/90 p-3">
              <dt className="text-xs text-[#5d6b7d]">节奏同步</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-[#162033]">{report.syncShare === null ? '—' : `${report.syncShare}%`}</dd>
              <p className="mt-1 text-[11px] text-[#5d6b7d]">{report.syncShare === null ? '识别数据不足' : tempoLabel(report.tempo)}</p>
            </div>
            {REGIONS.map((region) => {
              const value = report.regions[region]
              const weakest = report.weakestRegion === region && (value ?? 100) < 70
              return (
                <div key={region} className={cn('rounded-xl bg-slate-50/90 p-3', weakest && 'ring-2 ring-coral-500/40')}>
                  <dt className="text-xs text-[#5d6b7d]">{REGION_LABEL[region]}</dt>
                  <dd className="mt-1 text-lg font-bold tabular-nums text-[#162033]">{value ?? '—'}</dd>
                  <div className="mt-1.5"><MiniBar value={value} tone={scoreTone(value)} /></div>
                </div>
              )
            })}
          </dl>
        </FoldCard>

        <FoldCard
          icon={ShieldCheck}
          title="评分说明 · 动作规范检查"
          summary={report.technique.score === null ? '查看动作要求与扣分依据' : `动作规范 ${report.technique.score} 分 · 展开查看细项`}
          testId="routine-technique-fold"
        >
          <RoutineTechniqueSection report={report} />
        </FoldCard>

        <FoldCard
          icon={FileText}
          title="数据说明与比对方式"
          summary={`比对规则 ${report.record.matcher.version} · 标准视频 v${report.record.programVersion}`}
          testId="routine-report-notes"
        >
          <div className="space-y-3.5">
            {activity ? (
              <dl className="grid gap-2.5 text-xs sm:grid-cols-3" data-testid="routine-report-activity">
                <div className="rounded-xl bg-slate-50/90 px-3 py-2.5"><dt className="text-[#5d6b7d]">数字人跟练</dt><dd className="mt-1 text-sm font-bold tabular-nums text-[#162033]">{formatActivityDuration(activity.demonstrationMs)}</dd></div>
                <div className="rounded-xl bg-slate-50/90 px-3 py-2.5"><dt className="text-[#5d6b7d]">有效动作评估</dt><dd className="mt-1 text-sm font-bold tabular-nums text-[#162033]">{activity.assessmentMs > 0 ? formatActivityDuration(activity.assessmentMs) : '未评估'}</dd></div>
                {report.pacing ? (
                  <div className="rounded-xl bg-slate-50/90 px-3 py-2.5"><dt className="text-[#5d6b7d]">示范等你</dt><dd className="mt-1 text-sm font-bold tabular-nums text-[#162033]">放慢 {report.pacing.slowdowns} 次 · 共 {report.pacing.slowedSeconds} 秒</dd></div>
                ) : null}
                {report.program.id === 'wuqinxi' && report.chapters.some((item) => item.chapter.id === 'wqx-close') ? (
                  <div className="rounded-xl bg-slate-50/90 px-3 py-2.5"><dt className="text-[#5d6b7d]">自主收势放松</dt><dd className="mt-1 text-sm font-bold tabular-nums text-[#162033]">{formatActivityDuration(activity.relaxationMs)}</dd></div>
                ) : null}
              </dl>
            ) : null}
            <ul className="m-0 space-y-1.5 pl-4 text-xs leading-5 text-[#5d6b7d]">
              {report.notes.map((note) => <li key={note}>{note}</li>)}
              <li>比对规则：{report.record.matcher.version}；标准视频章节：{report.program.title} v{report.record.programVersion}。</li>
            </ul>
          </div>
        </FoldCard>

        {report.analysis ? (
          <FoldCard
            icon={Activity}
            title={`专项分析 · ${report.analysis.title}`}
            summary={report.analysis.score === null ? '识别数据不足' : `均分 ${report.analysis.score}`}
          >
            <RoutineAnalyzerSection report={report} />
          </FoldCard>
        ) : null}

        {comparison.available && comparison.previousId && comparison.previousStartedAt !== null ? (
          <FoldCard
            icon={TrendingUp}
            title="相比上次"
            summary={`对比 ${formatShortDate(comparison.previousStartedAt)} 同一练习范围`}
            testId="routine-report-progress"
          >
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50/90 px-3.5 py-2.5"><dt className="text-xs text-[#5d6b7d]">跟练相似度</dt><dd className="mt-1 text-sm font-bold text-[#162033]">{deltaText(comparison.similarityDelta, comparison.similarityTrend, ' 分') ?? '—'}</dd></div>
              <div className="rounded-xl bg-slate-50/90 px-3.5 py-2.5"><dt className="text-xs text-[#5d6b7d]">节奏同步</dt><dd className="mt-1 text-sm font-bold text-[#162033]">{deltaText(comparison.syncDelta, comparison.syncTrend, ' 个百分点') ?? '—'}</dd></div>
            </dl>
            <a href={reportPath(comparison.previousId)} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline">查看上次报告 →</a>
          </FoldCard>
        ) : null}
      </div>
    </ReportLayout>
  )
}
