import { LANTERNS, type LanternRound } from '../../features/family/activity'
import type { FamilyMember } from '../../features/family/familyStore'
import { FamilyAvatar } from './FamilyAvatar'
import '../../styles/lantern.css'

/** One paper lantern; lit lanterns glow and sway a little. */
export function Lantern({ lit, fresh = false }: { lit: boolean; fresh?: boolean }) {
  return (
    <svg viewBox="0 0 64 84" className="ltn" data-lit={lit} data-fresh={fresh || undefined} aria-hidden="true">
      <defs>
        <radialGradient id="ltn-light" cx=".5" cy=".55" r=".62"><stop offset="0" stopColor="#fff3b8" /><stop offset=".42" stopColor="#ffb45a" /><stop offset="1" stopColor="#e8553f" /></radialGradient>
        <radialGradient id="ltn-halo"><stop offset="0" stopColor="#ffc56b" stopOpacity=".6" /><stop offset="1" stopColor="#ffc56b" stopOpacity="0" /></radialGradient>
      </defs>
      {lit ? <circle cx="32" cy="38" r="32" fill="url(#ltn-halo)" className="ltn-halo" /> : null}
      <path d="M32 2v10" stroke={lit ? '#8a5a35' : '#b9c6d8'} strokeWidth="2.4" strokeLinecap="round" />
      <rect x="21" y="11" width="22" height="6" rx="3" fill={lit ? '#c98a3c' : '#cfd9e6'} />
      <path d="M22 17c-11 4-15 12-15 21s4 17 15 21h20c11-4 15-12 15-21s-4-17-15-21Z" fill={lit ? 'url(#ltn-light)' : '#eaf0f7'} stroke={lit ? '#b9402f' : '#c3d0e0'} strokeWidth="2" />
      <path d="M32 17v42M22 17c-6 5-8 12-8 21s2 16 8 21M42 17c6 5 8 12 8 21s-2 16-8 21" fill="none" stroke={lit ? 'rgba(150,50,34,.5)' : '#d5dfeb'} strokeWidth="1.8" />
      <rect x="21" y="59" width="22" height="6" rx="3" fill={lit ? '#c98a3c' : '#cfd9e6'} />
      <path d="M27 66v11M32 66v14M37 66v11" stroke={lit ? '#e8553f' : '#d2dce9'} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

/** 七盏灯: one per day somebody in the family moved, with the faces that lit it. */
export function LanternRow({ round, members, fresh = false }: { round: LanternRound; members: readonly FamilyMember[]; fresh?: boolean }) {
  const lit = round.days.length
  return (
    <div className="ltn-row" role="img" aria-label={round.festival ? '七盏灯都亮了，岛上办灯会' : `亮了 ${lit} 盏灯，再亮 ${LANTERNS - lit} 盏，岛上办灯会`} data-testid="lantern-row" data-lit={lit}>
      {Array.from({ length: LANTERNS }, (_, index) => {
        const day = round.days[index]
        return (
          <span key={index} className="ltn-day">
            <Lantern lit={Boolean(day)} fresh={fresh && index === lit - 1} />
            <span className="ltn-faces">{day?.memberIds.slice(0, 3).map((id) => { const member = members.find((item) => item.id === id); return member ? <FamilyAvatar key={id} role={member.role} /> : null })}</span>
          </span>
        )
      })}
    </div>
  )
}
