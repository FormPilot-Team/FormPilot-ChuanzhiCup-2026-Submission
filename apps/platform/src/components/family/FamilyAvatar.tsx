import { useId, type ReactNode } from 'react'
import { ROLE_LABELS, type FamilyRole } from '../../features/family/familyStore'
import { cn } from '../../lib/cn'

/** One drawn portrait per role (96 × 96). Drawn here instead of loaded, so a family shows without any picture files. */
interface Look {
  sky: readonly [string, string]
  skin: readonly [string, string]
  hair: readonly [string, string]
  cloth: readonly [string, string]
}

const LOOKS: Readonly<Record<FamilyRole, Look>> = {
  self: { sky: ['#dcecff', '#a9ccff'], skin: ['#ffe1cb', '#f6c3a2'], hair: ['#3c4a68', '#26324d'], cloth: ['#5c9bff', '#2f6be0'] },
  grandpa: { sky: ['#e4eefb', '#b5cdf0'], skin: ['#fbd9bf', '#efb893'], hair: ['#f7f9fc', '#cdd7e4'], cloth: ['#4d6fae', '#304c86'] },
  grandma: { sky: ['#f1e8ff', '#d3bff6'], skin: ['#ffdfca', '#f3bd9d'], hair: ['#eceff5', '#bfc8d8'], cloth: ['#a47bd8', '#7a52b3'] },
  dad: { sky: ['#dcf5ee', '#a5ddcd'], skin: ['#fbd8bb', '#eeb48c'], hair: ['#453a38', '#2a2220'], cloth: ['#2f8f86', '#1c6a64'] },
  mum: { sky: ['#ffeae4', '#ffc4b5'], skin: ['#ffe3d0', '#f8c4a6'], hair: ['#6b4234', '#472a22'], cloth: ['#ff8f7d', '#e96a5a'] },
  boy: { sky: ['#e2f8d8', '#b3e39c'], skin: ['#ffe2c8', '#f7c19a'], hair: ['#5a4034', '#3a2820'], cloth: ['#ffcf5c', '#f2ab2c'] },
  girl: { sky: ['#fff1cf', '#ffd98a'], skin: ['#ffe5d3', '#fac7ab'], hair: ['#7a4a35', '#553022'], cloth: ['#ff9fb8', '#ee6f93'] },
}

const INK = '#3a2f33'

function Eyes({ y, gap = 6.8, size = 1 }: { y: number; gap?: number; size?: number }) {
  return (
    <g>
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(${48 + side * gap} ${y}) scale(${size})`}>
          <ellipse rx="1.75" ry="2.25" fill={INK} />
          <circle cx=".62" cy="-.85" r=".68" fill="#fff" />
        </g>
      ))}
    </g>
  )
}

function Cheeks({ y, gap = 10.6, colour = '#ff9c8a' }: { y: number; gap?: number; colour?: string }) {
  return <g fill={colour} opacity=".42"><ellipse cx={48 - gap} cy={y} rx="3.3" ry="2.1" /><ellipse cx={48 + gap} cy={y} rx="3.3" ry="2.1" /></g>
}

const stroke = (width: number, colour = INK) => ({ fill: 'none', stroke: colour, strokeWidth: width, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const })

/** Everything between the background and the shoulders is drawn back to front: hair behind, head, face, hair in front. */
function parts(role: FamilyRole, id: string): { behind?: ReactNode; cloth: ReactNode; front: ReactNode; child?: boolean } {
  const hair = `url(#${id}-hair)`
  const cloth = `url(#${id}-cloth)`
  switch (role) {
    case 'grandpa':
      return {
        behind: <path d="M28.6 44C26 30 33 19.5 48 19.5S70 30 67.4 44c-.5 4-1.7 6.4-3 7.6H31.6c-1.3-1.2-2.5-3.6-3-7.6Z" fill={hair} />,
        cloth: (
          <>
            <path d="M13 96c1.2-13.5 11-19.6 24-22l11 5.2L59 74c13 2.4 22.8 8.5 24 22Z" fill={cloth} />
            <path d="M39.8 72.6c2 3.4 4.8 5.2 8.2 5.2s6.2-1.8 8.2-5.2l3.4 1.5-3.7 7.2-7.9-2.6-7.9 2.6-3.7-7.2Z" fill="#263f73" />
            <path d="M48 79v17" {...stroke(1.3, '#263f73')} />
            <g fill="#f1d48a"><rect x="44.4" y="84" width="7.2" height="1.9" rx=".95" /><rect x="44.4" y="91" width="7.2" height="1.9" rx=".95" /></g>
          </>
        ),
        front: (
          <>
            <path d="M31 41.5c.2-6.2 1.7-10 4.7-12.6 2.4 1.5 3.3 2 4.3 1.6-4.2 2.6-6.9 6.2-9 11Z M65 41.5c-.2-6.2-1.7-10-4.7-12.6-2.4 1.5-3.3 2-4.3 1.6 4.2 2.6 6.9 6.2 9 11Z" fill={hair} />
            <path d="M37 38.7c2.3-1.8 5-1.9 7.6-.6M59 38.7c-2.3-1.8-5-1.9-7.6-.6" {...stroke(2.1, '#d5dde8')} />
            <Eyes y={45} gap={6.9} />
            <g {...stroke(1.35, '#6d5341')}><circle cx="41" cy="45.2" r="5.9" fill="rgba(255,255,255,.2)" /><circle cx="55" cy="45.2" r="5.9" fill="rgba(255,255,255,.2)" /><path d="M46.9 44.6q1.1-.9 2.2 0M35.1 44.4l-3.8-1M60.9 44.4l3.8-1" /></g>
            <Cheeks y={52.6} gap={11.2} />
            <path d="M46.7 50.3q1.3 1 2.6 0" {...stroke(1.1, '#d98f6d')} />
            <path d="M39.8 56.2c2.4-3.2 5.7-3.8 8.2-1.6 2.5-2.2 5.8-1.6 8.2 1.6-2.7.7-5.7.6-8.2-1-2.5 1.6-5.5 1.7-8.2 1Z" fill="#f4f7fb" stroke="#c9d3df" strokeWidth=".6" />
            <path d="M44.6 58.7q3.4 2.3 6.8 0" {...stroke(1.3, '#a9563f')} />
          </>
        ),
      }
    case 'grandma':
      return {
        behind: (
          <>
            <circle cx="48" cy="14.5" r="8.4" fill={hair} />
            <path d="M42 11.5c3-2.6 8.6-2.6 12 .3M41 15.5c4 1.6 9.6 1.6 14 .2" {...stroke(.9, '#aeb8c8')} />
            <path d="M27.4 46.5C24.6 29.5 33.6 18.5 48 18.5s23.4 11 20.6 28c-.4 5.3-2.6 9.5-5.2 10.9H32.6c-2.6-1.4-4.8-5.6-5.2-10.9Z" fill={hair} />
          </>
        ),
        cloth: (
          <>
            <path d="M14 96c1-13 10.6-19 23.4-21.5C40 78 43.8 79.6 48 79.6S56 78 58.6 74.5C71.4 77 81 83 82 96Z" fill={cloth} />
            <path d="M37.4 74.5c-2.6 5-4 11.5-4.2 21.5M58.6 74.5c2.6 5 4 11.5 4.2 21.5" {...stroke(1.2, 'rgba(255,255,255,.45)')} />
            <g fill="#fffaf0" stroke="#e2d3bd" strokeWidth=".4">{[[39.2, 77.5], [42.1, 80], [45.1, 81.5], [48.2, 82], [51.3, 81.5], [54.2, 80], [56.9, 77.5]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="1.55" />)}</g>
          </>
        ),
        front: (
          <>
            <path d="M30.3 43.5C28.7 29.5 35.7 20.2 48 20.2s19.3 9.3 17.7 23.3c-2.4-5.2-6.2-8.2-11.2-9.5-3.7 1.9-8.1 2.6-13 2.1-4.8-.2-8.7 2.4-11.2 7.4Z" fill={hair} />
            <path d="M38 31.5c4-2.6 9.5-3.3 15-2" {...stroke(.9, '#b3bccb')} />
            <path d="M37.8 40.3q3.2-1.6 6.2-.3M58.2 40.3q-3.2-1.6-6.2-.3" {...stroke(1.1, '#a99a94')} />
            <path d="M38.7 45.9q2.5-2.7 5 0M52.3 45.9q2.5-2.7 5 0" {...stroke(1.7)} />
            <g {...stroke(1.1, '#c8954f')}><rect x="35.5" y="41.2" width="11" height="8.7" rx="4.1" fill="rgba(255,255,255,.18)" /><rect x="49.5" y="41.2" width="11" height="8.7" rx="4.1" fill="rgba(255,255,255,.18)" /><path d="M46.5 44.8q1.5-1 3 0" /></g>
            <Cheeks y={53} colour="#ff8f86" />
            <path d="M46.8 50.8q1.2.9 2.4 0" {...stroke(1.05, '#dc9474')} />
            <path d="M42.8 55.7q5.2 4.6 10.4 0" {...stroke(1.5, '#b4534a')} />
          </>
        ),
      }
    case 'dad':
      return {
        behind: <path d="M29.2 42C26.6 26 35 16.2 48 16.2S69.4 26 66.8 42l-2 6H31.2Z" fill={hair} />,
        cloth: (
          <>
            <path d="M12 96c1-14 11.4-20 25.4-22.2L48 84l10.6-10.2C72.6 76 83 82 84 96Z" fill={cloth} />
            <path d="M38 73.6 48 85l10-11.4 4.3 1.3L54.5 91 48 85l-6.5 6-7.8-16.1Z" fill="#fff" />
            <path d="M38 73.6 48 85l10-11.4" {...stroke(.9, '#cfe0dd')} />
          </>
        ),
        front: (
          <>
            <path d="M29.9 43C27.2 27.5 34.6 17.8 48 17.8S68.8 27.5 66.1 43c-1.3-4.7-3-8-5.6-10-6.5 1.5-15.7.8-21.7-2.8-4.4 2.5-7.4 6.5-8.9 12.8Z" fill={hair} />
            <path d="M40 23.5c5.5-3.2 13-3 18 .8" {...stroke(1.1, 'rgba(255,255,255,.22)')} />
            <path d="M37 40.3c2.2-1.6 5-1.8 7.3-.7M59 40.3c-2.2-1.6-5-1.8-7.3-.7" {...stroke(2, '#3a2f2c')} />
            <Eyes y={45.6} gap={7} />
            <path d="M48 47.2c1.3 2 1.5 3.6.1 4.4" {...stroke(1.1, '#d08f68')} />
            <Cheeks y={52.7} gap={11.3} />
            <path d="M42.6 56q5.5 4.4 10.8 0" {...stroke(1.6, '#a14c3c')} />
            <path d="M33 53.5c1.7 7.2 7.6 11.8 15 11.8s13.3-4.6 15-11.8" {...stroke(2, 'rgba(69,58,56,.07)')} />
          </>
        ),
      }
    case 'mum':
      return {
        behind: <path d="M25 66C20.5 40 27 16 48 16s27.5 24 23 50c-.8 5.8-6 8.5-11.6 7.5H36.6C31 74.5 25.8 71.8 25 66Z" fill={hair} />,
        cloth: (
          <>
            <path d="M14 96c1-13.6 11-19.3 24-21.7C40.6 78.6 44 80.6 48 80.6s7.4-2 10-6.3C71 76.7 81 82.4 82 96Z" fill={cloth} />
            <path d="M38 74.3C40.6 78.6 44 80.6 48 80.6s7.4-2 10-6.3" {...stroke(1.3, 'rgba(255,255,255,.55)')} />
            <circle cx="48" cy="84.4" r="1.5" fill="#fff3d6" />
          </>
        ),
        front: (
          <>
            <path d="M30.1 47.5C27.6 31 34 19.5 46.6 19c-.4 9.5-6.6 17-13.9 19.4-1.3 2.7-2 5.6-2.6 9.1ZM46.2 19c13.9-.6 21.9 10.9 19.7 28.5-1.3-6.5-4.5-10.7-8.7-13C51.2 31.8 47 26.5 46.2 19Z" fill={hair} />
            <path d="M50 21.5c8.5 1.3 13.8 6.4 15.4 14M42 22c-6 1.6-9.8 5.4-11.4 11" {...stroke(1.1, 'rgba(255,255,255,.2)')} />
            <path d="M38.3 40.9q3-1.7 5.9-.4M57.7 40.9q-3-1.7-5.9-.4" {...stroke(1.3, '#5b3a30')} />
            <Eyes y={46.2} />
            <path d="M38.6 44.7q-1-.4-1.5-1.2M57.4 44.7q1-.4 1.5-1.2" {...stroke(.9)} />
            <Cheeks y={52.4} />
            <path d="M47 50.9q1 .8 2 0" {...stroke(1.05, '#dd9477')} />
            <path d="M43 55.6q5 4.7 10 0c-2.3 1-7.7 1-10 0Z" fill="#fff" stroke="#c8564f" strokeWidth="1.3" strokeLinejoin="round" />
            <circle cx="30.6" cy="53.5" r="1.3" fill="#ffd36e" /><circle cx="65.4" cy="53.5" r="1.3" fill="#ffd36e" />
          </>
        ),
      }
    case 'boy':
      return {
        child: true,
        behind: <path d="M27.5 48C24 31 32.5 19.5 48 19.5S72 31 68.5 48l-2.5 5H30Z" fill={hair} />,
        cloth: (
          <>
            <path d="M17 96c1-11.5 9.6-17 20.6-18.7 2.6 3 6 4.5 10.4 4.5s7.8-1.5 10.4-4.5C69.4 79 78 84.5 79 96Z" fill={cloth} />
            <path d="M37.6 77.3c2.6 3 6 4.5 10.4 4.5s7.8-1.5 10.4-4.5" {...stroke(2.2, '#fff')} />
          </>
        ),
        front: (
          <>
            <path d="M28.4 49C26 33 32.5 21.5 45.5 19.6c-1.5-4.200.8-8.100 6.5-9-2.100 2.900-1.900 5.900.6 8.800C64.5 21.300 69.5 33.5 67.6 49c-1-5.6-2.7-9.5-5.3-12.2-2.8.6-4.7.2-6.6-1.6-1.8 1.9-4.3 2.5-7.3 1.5-2.7 1.8-5.9 1.8-8.5.2-1.6 1.7-3.5 2.2-5.7 1.6-2.7 2.4-4.6 5.7-5.8 10.5Z" fill={hair} />
            <path d="M37 27.7c3.5-2.4 7.5-3.3 12-2.7" {...stroke(1.2, 'rgba(255,255,255,.24)')} />
            <path d="M37.6 44q2.7-1.7 5.3-.5M58.4 44q-2.7-1.7-5.3-.5" {...stroke(1.5, '#4a342a')} />
            <Eyes y={50.2} gap={7.5} size={1.35} />
            <Cheeks y={57.2} gap={12.5} colour="#ff8f7d" />
            <path d="M47 55q1 .9 2 0" {...stroke(1.05, '#dd9166')} />
            <path d="M42.2 58.7h11.6c-.4 4-2.7 6-5.8 6s-5.4-2-5.8-6Z" fill="#b34a44" /><path d="M43.2 58.9h9.6l-.5 1.7h-8.6Z" fill="#fff" />
          </>
        ),
      }
    case 'girl':
      return {
        child: true,
        behind: (
          <>
            <ellipse cx="22" cy="45" rx="9" ry="11.5" transform="rotate(18 22 45)" fill={hair} /><ellipse cx="74" cy="45" rx="9" ry="11.5" transform="rotate(-18 74 45)" fill={hair} />
            <path d="M27.2 49C23.8 31 32.5 19.2 48 19.2S72.2 31 68.8 49l-3 6H30.2Z" fill={hair} />
          </>
        ),
        cloth: (
          <>
            <path d="M18 96c1-11.5 9-17 20-18.7 2.5 3 5.8 4.5 10 4.5s7.5-1.5 10-4.5C69 79 77 84.5 78 96Z" fill={cloth} />
            <path d="M38 77.3c.8 4.2 4.6 7.2 10 4.5 5.4 2.7 9.2-.3 10-4.5" {...stroke(2, '#fff')} />
          </>
        ),
        front: (
          <>
            <path d="M28.6 50C26.8 34 34.5 23.4 48 23.4S69.2 34 67.4 50c-1-6-2.8-10-5.4-12.6-9 1.7-19.5 1.7-28 0-2.6 2.6-4.4 6.6-5.4 12.6Z" fill={hair} />
            <path d="M36.5 28.7c4.5-2.8 10.5-3.5 16.5-1.9" {...stroke(1.2, 'rgba(255,255,255,.26)')} />
            <g fill="#ff6f8f"><circle cx="28.2" cy="37" r="2.6" /><circle cx="67.8" cy="37" r="2.6" /><path d="m28.2 37-4.6-3.2v5.8ZM28.2 37l3.6-4.3 1.2 5.2ZM67.8 37l4.6-3.2v5.8ZM67.8 37l-3.6-4.3-1.2 5.2Z" /></g>
            <path d="M38 44.5q2.6-1.5 5-.4M58 44.5q-2.6-1.5-5-.4" {...stroke(1.15, '#6a412f')} />
            <Eyes y={50.6} gap={7.5} size={1.4} />
            <path d="M37.7 48.6l-1.9-1.3M58.3 48.6l1.9-1.3" {...stroke(1)} />
            <Cheeks y={57.5} gap={12.5} colour="#ff8296" />
            <path d="M47.1 55.3q.9.8 1.8 0" {...stroke(1, '#e0957a')} />
            <path d="M43.2 59.2q4.8 4.6 9.6 0" {...stroke(1.5, '#c24f5c')} />
          </>
        ),
      }
    default:
      return {
        behind: <path d="M27.6 55C22.6 32 31 17.8 48 17.8S73.4 32 68.4 55c-.5 3.2-2.4 5.3-5 5.3H32.6c-2.6 0-4.5-2.1-5-5.3Z" fill={hair} />,
        cloth: (
          <>
            <path d="M13 96c1-13.8 11-19.7 24.6-22.2L48 80l10.4-6.2C72 76.3 82 82.2 83 96Z" fill={cloth} />
            <path d="M35.5 74.3C36 81.5 41 86 48 86s12-4.5 12.5-11.7L57 73.5c-1.6 4-4.7 6.3-9 6.3s-7.4-2.3-9-6.3Z" fill="#2458c4" opacity=".55" />
            <path d="M44 85.5v6.5M52 85.5v6.5" {...stroke(1.4, '#e8f1ff')} />
          </>
        ),
        front: (
          <>
            <path d="M29.9 49C26.6 31.5 33.4 19 48 19s21.4 12.5 18.1 30c-.9-6.3-2.9-10.7-6-13.5-4 1.5-8.4.9-12.3-2-4 3.7-8.6 5-13.3 3.9-2.5 2.6-4 6.4-4.6 11.6Z" fill={hair} />
            <path d="M38 27.7c4.6-2.7 10.5-3 16-.8" {...stroke(1.2, 'rgba(255,255,255,.24)')} />
            <path d="M38 41.3q3-1.6 6-.4M58 41.3q-3-1.6-6-.4" {...stroke(1.5, '#33405c')} />
            <Eyes y={46.5} />
            <Cheeks y={52.7} />
            <path d="M47 51q1 .9 2 0" {...stroke(1.05, '#d99072')} />
            <path d="M42.8 55.8q5.2 4.4 10.4 0" {...stroke(1.5, '#b0514a')} />
          </>
        ),
      }
  }
}

export function FamilyAvatar({ role, className, label }: { role: FamilyRole; className?: string; label?: string }) {
  const id = `fa${useId().replace(/[^\w-]/gu, '')}`
  const look = LOOKS[role]
  const { behind, cloth, front, child } = parts(role, id)
  const gradient = (name: string, [from, to]: readonly [string, string]) => (
    <linearGradient id={`${id}-${name}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={from} /><stop offset="1" stopColor={to} /></linearGradient>
  )
  return (
    <svg viewBox="0 0 96 96" className={cn('block', className)} data-role={role} {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label || ROLE_LABELS[role] })}>
      <defs>
        {gradient('sky', look.sky)}{gradient('skin', look.skin)}{gradient('hair', look.hair)}{gradient('cloth', look.cloth)}
        <clipPath id={`${id}-clip`}><circle cx="48" cy="48" r="48" /></clipPath>
      </defs>
      <g clipPath={`url(#${id}-clip)`}>
        <rect width="96" height="96" fill={`url(#${id}-sky)`} />
        <circle cx="30" cy="20" r="26" fill="#fff" opacity=".28" />
        <g transform="translate(48 62) scale(1.1) translate(-48 -62)">
        {behind}
        <path d={child ? 'M42 64h12v13.5c-1.5 3.2-3.4 4.7-6 4.7s-4.5-1.5-6-4.7Z' : 'M41.3 60h13.4v14.5c-1.8 4-4 6-6.7 6s-4.9-2-6.7-6Z'} fill={look.skin[1]} />
        {cloth}
        {child ? (
          <g fill={`url(#${id}-skin)`}><circle cx="29" cy="51.5" r="4" /><circle cx="67" cy="51.5" r="4" /><path d="M48 25.5c11.5 0 19.5 8.7 19.5 21.5 0 13-8 22.5-19.5 22.5S28.5 60 28.5 47c0-12.8 8-21.5 19.5-21.5Z" /></g>
        ) : (
          <g fill={`url(#${id}-skin)`}><circle cx="30.3" cy="47" r="3.9" /><circle cx="65.7" cy="47" r="3.9" /><path d="M48 22.5c10.8 0 18 8 18 20.5 0 13.5-7.5 23.7-18 23.7S30 56.5 30 43c0-12.5 7.2-20.5 18-20.5Z" /></g>
        )}
        {front}
        </g>
      </g>
    </svg>
  )
}
