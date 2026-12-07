import { CircleCheck, CirclePause, MoveRight, ScanSearch, TriangleAlert } from 'lucide-react'
import type { CoachDockState } from '../../features/coach/coachDockState'
import { cn } from '../../lib/cn'

const presentation = {
  correcting: { title: '优先调整', detail: '按这条提示修正当前动作', icon: TriangleAlert, tone: 'border-[#ff8f86]/35 bg-[#ff8f86]/12 text-[#ffb8b1]' },
  recovery: { title: '动作正确', detail: '刚才的问题已恢复，继续保持', icon: CircleCheck, tone: 'border-[#91e6d2]/35 bg-[#91e6d2]/12 text-[#bdf5e7]' },
  paused: { title: '训练暂停', detail: '检测已暂停，不会记录当前动作', icon: CirclePause, tone: 'border-white/12 bg-white/[0.05] text-slate-300' },
  transition: { title: '动作完成', detail: '跟随教练准备下一项', icon: MoveRight, tone: 'border-sky-400/30 bg-sky-400/12 text-sky-200' },
  complete: { title: '训练结束', detail: '本次训练记录已停止', icon: CircleCheck, tone: 'border-[#91e6d2]/35 bg-[#91e6d2]/12 text-[#bdf5e7]' },
  preparing: { title: '等待识别', detail: '保持全身在镜头中', icon: ScanSearch, tone: 'border-sky-400/30 bg-sky-400/12 text-sky-200' },
  ready: { title: '动作就绪', detail: '保持位置，训练即将开始', icon: CircleCheck, tone: 'border-sky-400/30 bg-sky-400/12 text-sky-200' },
  active: { title: '动作正确', detail: '未发现需要优先纠正的问题', icon: CircleCheck, tone: 'border-[#91e6d2]/35 bg-[#91e6d2]/12 text-[#bdf5e7]' },
} satisfies Record<CoachDockState['visualState'], { title: string; detail: string; icon: typeof CircleCheck; tone: string }>

export function PrimaryFeedback({ state }: { state: CoachDockState }) {
  const item = presentation[state.visualState]
  const Icon = item.icon

  return (
    <section className={cn('rounded-2xl border p-3.5', item.tone)} aria-labelledby="primary-feedback-title" data-testid="primary-feedback" data-feedback-state={state.visualState}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-white/10" aria-hidden="true"><Icon size={18} /></span>
        <div className="min-w-0">
          <h3 id="primary-feedback-title" className="text-sm font-bold">{item.title}</h3>
          <p className="text-pretty text-xs leading-5 opacity-85">{item.detail}</p>
        </div>
      </div>
      <p className="mt-2.5 text-pretty text-base font-bold leading-6 text-white" aria-live="polite" aria-atomic="true" data-testid="primary-feedback-message">
        {state.primaryMessage}
      </p>
    </section>
  )
}
