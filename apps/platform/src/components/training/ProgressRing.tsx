import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

const RADIUS = 52
const LENGTH = 2 * Math.PI * RADIUS

/** One number inside one ring: the only read-out that has to be legible from across the room. */
export function ProgressRing({ value, target, unit, complete = false, className, children }: { value: number; target: number; unit: string; complete?: boolean; className?: string; children: ReactNode }) {
  const share = target > 0 ? Math.min(1, Math.max(0, value / target)) : 0
  return (
    <div className={cn('imm-ring', className)} data-complete={complete ? 'true' : 'false'} role="img" aria-label={`${value} / ${target} ${unit}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={RADIUS} className="imm-ring-track" />
        <circle cx="60" cy="60" r={RADIUS} className="imm-ring-value" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - (complete ? 1 : share))} transform="rotate(-90 60 60)" />
      </svg>
      <div className="imm-ring-label">{children}</div>
    </div>
  )
}
