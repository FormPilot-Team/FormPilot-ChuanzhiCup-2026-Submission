import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { Check, LoaderCircle, Pause, Play, SkipForward, Square, Volume2, VolumeX } from 'lucide-react'
import type { RoutinePrimaryControl } from '../../features/routines/primaryControl'
import { chapterDisplayName, formatClock } from '../../features/routines/scope'
import type { RoutineChapter, RoutineProgram } from '../../features/routines/types'
import { cn } from '../../lib/cn'
import { ROUTINE_ACCENT } from './routineTheme'

interface RoutineFooterProps {
  program: RoutineProgram
  chapters: ReadonlyArray<RoutineChapter>
  chapter: RoutineChapter
  elapsedSeconds: number
  totalSeconds: number
  primaryControl: RoutinePrimaryControl
  canControl: boolean
  canJump: boolean
  /** The course playback reached its end. The report keeps measured coverage. */
  finished?: boolean
  voiceEnabled: boolean
  voiceAvailable: boolean
  onSelectChapter: (chapterId: string) => void
  onSeek: (elapsedSeconds: number) => void
  onPrimaryAction: () => void
  onToggleVoice: () => void
  onEnd: () => void
}

function stepMark(chapter: RoutineChapter): string {
  if (chapter.kind === 'opening') return '起'
  if (chapter.kind === 'closing') return '收'
  return String(chapter.formNumber ?? chapter.index + 1)
}

/**
 * The chapter rail of the immersive follow-along (Web V1.1, C2): time left in this chapter and the next chapter, the
 * routine as one segmented bar (width = chapter length; tap a chapter to jump when allowed), and the voice / pause /
 * end controls. Same props, behaviour and test hooks as before; only the presentation changed.
 */
export function RoutineFooter({
  program, chapters, chapter, elapsedSeconds, totalSeconds, primaryControl, canControl, canJump, finished = false, voiceEnabled, voiceAvailable,
  onSelectChapter, onSeek, onPrimaryAction, onToggleVoice, onEnd,
}: RoutineFooterProps) {
  const accent = ROUTINE_ACCENT[program.accent]
  const progress = totalSeconds > 0 ? Math.min(1, Math.max(0, elapsedSeconds / totalSeconds)) : 0
  const currentIndex = chapters.indexOf(chapter)
  const next = currentIndex >= 0 && !finished ? chapters[currentIndex + 1] : undefined
  const chapterLength = Math.max(0, chapter.endSeconds - chapter.startSeconds)
  const scopeStart = chapters[0]?.startSeconds ?? 0
  const chapterElapsed = Math.min(chapterLength, Math.max(0, scopeStart + elapsedSeconds - chapter.startSeconds))
  // Keep display countdown consistent with formatClock(chapterLength) (which floors totalSeconds).
  const chapterTotalDisplay = Math.floor(chapterLength)
  const chapterElapsedDisplay = Math.min(chapterTotalDisplay, Math.floor(Math.max(0, chapterElapsed)))
  const chapterRemainingDisplay = Math.max(0, chapterTotalDisplay - chapterElapsedDisplay)
  return (
    <section className="imm-rail" aria-label="训练控制" data-testid="routine-footer">
      <div className="min-w-0 routine-rail-info" data-testid="routine-next-chapter">
        <div className="routine-rail-primary">
          {!finished ? (
            <span className="routine-rail-remain-group">
              <span className="routine-rail-remain-label">本段剩余</span>
              <b className="routine-rail-countdown tabular-nums text-white" data-testid="routine-chapter-remaining">{formatClock(chapterRemainingDisplay)}</b>
            </span>
          ) : null}
          <span data-testid="routine-current-chapter" className="routine-rail-chapter truncate">{chapterDisplayName(chapter)}</span>
        </div>
        <div className="routine-rail-meta">
          <p className="routine-rail-next flex min-w-0 items-center gap-1.5 truncate text-slate-300" title={next ? chapterDisplayName(next) : undefined}>
            <SkipForward size={14} className="shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate">{next ? `下一段 · ${chapterDisplayName(next)}` : finished ? '课程进度已到终点' : chapters.length === 1 ? '单独练习本段' : '这是最后一段'}</span>
          </p>
          <p className="routine-rail-clock tabular-nums text-slate-400"><span data-testid="routine-chapters-done">第 {Math.max(1, currentIndex + 1)} / {chapters.length} 段</span> · <span data-testid="routine-elapsed">{formatClock(elapsedSeconds)} / {formatClock(totalSeconds)}</span></p>
        </div>
      </div>

      <div className="min-w-0">
        <div className="sr-only" role="progressbar" aria-label="整体跟练进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} />
        <ol className="flex min-w-0 gap-1" aria-label={`${program.title}动作段落`} data-testid="routine-ribbon">
          {chapters.map((item, index) => {
            const current = item.id === chapter.id
            const itemDone = finished || index < currentIndex
            const length = Math.max(1, item.endSeconds - item.startSeconds)
            const share = current && chapterLength > 0 ? chapterElapsed / chapterLength : 0
            return (
              <li key={item.id} className="min-w-0" style={{ flex: `${length} 1 0%` }}>
                <button
                  type="button"
                  onClick={() => onSelectChapter(item.id)}
                  disabled={!canJump || current}
                  aria-current={current ? 'step' : undefined}
                  aria-label={`${canJump && !current ? '跳到' : ''}${chapterDisplayName(item)}`}
                  title={chapterDisplayName(item)}
                  className={cn('group block w-full min-w-0 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-default', canJump && !current && 'cursor-pointer')}
                  data-testid={`routine-step-${item.id}`}
                  data-step-state={current ? 'current' : itemDone ? 'done' : 'todo'}
                >
                  <span className={cn('relative block h-3.5 overflow-hidden rounded-md', itemDone ? 'bg-[#91e6d2]' : current ? 'bg-sky-300/30' : 'bg-white/[0.13]', canJump && !current && 'group-hover:bg-white/25')} aria-hidden="true">
                    {current ? <span className={cn('absolute inset-y-0 left-0 rounded-md', accent.fill)} style={{ width: `${share * 100}%` }} /> : null}
                  </span>
                  <span className={cn('imm-hide-sm routine-step-label mt-1.5 flex min-w-0 items-center gap-1 truncate', current ? 'is-current font-bold text-white' : 'text-slate-400')}>
                    {itemDone && !current ? <Check size={11} className="shrink-0" aria-hidden="true" /> : null}
                    <span className="truncate">{stepMark(item)}{item.kind === 'form' ? ` ${item.name.slice(0, 4)}` : ''}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
        <input
          type="range"
          aria-label="跟练进度"
          aria-valuetext={formatClock(elapsedSeconds) + ' / ' + formatClock(totalSeconds)}
          min={0}
          max={totalSeconds}
          step="any"
          value={Math.min(elapsedSeconds, totalSeconds)}
          onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
          disabled={finished}
          className="mt-2 block h-3 w-full cursor-pointer accent-sky-300 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:cursor-default"
          data-testid="routine-progress-seek"
        />
      </div>

      <div className="flex items-center justify-center gap-3 lg:justify-end">
        <button type="button" onClick={onToggleVoice} disabled={!voiceAvailable} aria-pressed={!voiceEnabled} aria-label={voiceAvailable ? voiceEnabled ? '静音' : '开启语音' : '语音不可用'} title={voiceAvailable ? voiceEnabled ? '语音提示已开启' : '语音提示已关闭' : '语音不可用'} className="imm-round">
          {voiceEnabled && voiceAvailable ? <Volume2 size={19} aria-hidden="true" /> : <VolumeX size={19} aria-hidden="true" />}
          <span className="imm-control-label imm-hide-md">语音</span>
        </button>
        <button type="button" onClick={onPrimaryAction} disabled={primaryControl.disabled} aria-label={primaryControl.label} title={primaryControl.hint} className="imm-round imm-round-main content-center gap-0.5" data-testid="routine-primary-control" data-action={primaryControl.action}>
          {primaryControl.pending ? <LoaderCircle size={21} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : primaryControl.action === 'pause' ? <Pause size={21} fill="currentColor" aria-hidden="true" /> : <Play size={21} fill="currentColor" aria-hidden="true" />}
          <span className="text-sm font-bold leading-none">{primaryControl.shortLabel}</span>
        </button>
        <AlertDialog.Root>
          <AlertDialog.Trigger asChild><button type="button" disabled={!canControl} aria-label="结束训练" className="imm-round"><Square size={17} fill="currentColor" aria-hidden="true" /><span className="imm-control-label imm-hide-md">结束</span></button></AlertDialog.Trigger>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="fixed inset-0 z-40 bg-slate-950/65 backdrop-blur-[2px]" />
            <AlertDialog.Content className="routine-end-dialog fixed left-1/2 top-1/2 z-50 w-[min(92vw,440px)] -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-white p-7 shadow-2xl">
              <AlertDialog.Title className="text-balance text-lg font-bold text-slate-900">确认结束本次跟练？</AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-pretty text-sm leading-6 text-slate-500">当前正在进行 {chapterDisplayName(chapter)}，已跟练 {formatClock(elapsedSeconds)}。结束后会保存已完成的部分，并标记为未完成。</AlertDialog.Description>
              <div className="mt-6 flex justify-end gap-3"><AlertDialog.Cancel asChild><button type="button" className="secondary-button">继续训练</button></AlertDialog.Cancel><AlertDialog.Action asChild><button type="button" onClick={onEnd} className="danger-button">结束并保存</button></AlertDialog.Action></div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </div>
    </section>
  )
}
