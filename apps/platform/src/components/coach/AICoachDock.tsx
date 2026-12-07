import type { ReactNode } from 'react'
import { Bot, Radio, Volume2 } from 'lucide-react'
import type { CoachDockState } from '../../features/coach/coachDockState'
import { cn } from '../../lib/cn'
import { PrimaryFeedback } from './PrimaryFeedback'

/**
 * The full standing coach for the warm-up dock's large portrait slot only. Small round avatars use
 * COACH_AVATAR_ASSET through CoachAvatar (coachIdentity.ts).
 */
export const STATIC_AI_COACH_ASSET = '/assets/overhead-raise-demo-start.png'

const statusTone: Record<CoachDockState['severity'], string> = {
  neutral: 'bg-white/[0.08] text-slate-200 ring-1 ring-white/15',
  info: 'bg-sky-400/15 text-sky-200 ring-1 ring-sky-400/35',
  warning: 'bg-[#ff8f86]/15 text-[#ffc2bc] ring-1 ring-[#ff8f86]/40',
  success: 'bg-[#91e6d2]/15 text-[#bdf5e7] ring-1 ring-[#91e6d2]/35',
}

interface AICoachDockProps {
  state: CoachDockState
  metrics: ReactNode
  adaptive?: ReactNode
}

export function AICoachDock({ state, metrics, adaptive }: AICoachDockProps) {
  return (
    <section className="imm-panel flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[22px] p-0 text-[#eef3fb]" aria-labelledby="ai-coach-title" data-testid="ai-coach-dock" data-coach-state={state.visualState}>
      <div className="flex min-w-0 items-center gap-2.5 px-4 pt-4">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-sky-400/15 text-[#79b8ff] ring-1 ring-sky-400/25"><Bot size={18} /></span>
        <div className="min-w-0">
          <h2 id="ai-coach-title" className="truncate text-base font-bold text-white">AI 教练</h2>
          <p className="truncate text-xs text-slate-400">正在观察 · {state.exerciseContext}</p>
        </div>
        <span className={cn('ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', statusTone[state.severity])} data-testid="coach-status-label">
          <Radio size={12} aria-hidden="true" />{state.isSpeaking ? '语音指导中' : state.statusLabel}
        </span>
      </div>

      <div className="grid min-h-0 grid-cols-[minmax(108px,0.72fr)_minmax(0,1.28fr)] gap-3 px-4 py-3.5" data-testid="static-ai-coach-slot">
        <div className="relative min-h-[152px] overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_50%_75%,rgba(121,184,255,0.16),rgba(13,20,32,0.72)_72%)] ring-1 ring-white/10" data-testid="coach-identity">
          <img
            src={STATIC_AI_COACH_ASSET}
            alt="FormPilot AI 教练示范站姿"
            className="size-full object-contain object-bottom"
            draggable={false}
          />
        </div>
        <div className="flex min-w-0 flex-col justify-center">
          <p className="text-xs font-semibold tracking-wide text-[#79b8ff]">教练指导</p>
          <p className="mt-2 text-pretty text-lg font-bold leading-7 text-white" data-testid="coach-primary-message">{state.primaryMessage}</p>
          {state.isSpeaking && state.currentSpokenMessage ? (
            <div className="mt-3 rounded-xl bg-sky-400/12 px-3 py-2 text-sm text-sky-100 ring-1 ring-sky-400/25" role="status" aria-live="polite" data-testid="coach-spoken-message">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#79b8ff]"><Volume2 size={14} aria-hidden="true" />正在说话</p>
              <p className="mt-1 text-pretty leading-5">{state.currentSpokenMessage}</p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="px-4 pb-3.5" data-testid="realtime-feedback-slot">
        <PrimaryFeedback state={state} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto border-t border-white/10 p-3.5" data-testid="detailed-metrics">
        {adaptive}
        {metrics}
      </div>
    </section>
  )
}
