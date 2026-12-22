import { useEffect, useRef, useState } from 'react'
import { TODAY_PATH } from '../../app/routes'
import type { FamilyMember } from '../../features/family/familyStore'
import { relayTotal, type Relay } from '../../features/family/relay'
import '../../styles/family.css'
import { FamilyAvatar } from './FamilyAvatar'

/** The next person needs a moment to get in front of the camera; nobody has to walk back to a mouse. */
const HANDOVER_SECONDS = 12

function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    let frame = 0
    const from = performance.now()
    const step = (now: number) => {
      const share = Math.min(1, (now - from) / 1100)
      setShown(Math.round(value * (1 - (1 - share) ** 3)))
      if (share < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <>{shown}</>
}

export function RelayPair({ players, active }: { players: readonly [FamilyMember, FamilyMember]; active?: 0 | 1 }) {
  return (
    <span className="rly-pair">
      {players.map((player, index) => <span key={player.id} data-active={active === undefined || active === index}><FamilyAvatar role={player.role} /><b>{player.name}</b></span>)}
    </span>
  )
}

/** Between the two rounds: whose turn it is. After the second: both scores and the sum. */
export function RelayOverlay({ relay, best, onNext, onAgain, onLeave }: { relay: Relay; best: boolean; onNext: () => void; onAgain: () => void; onLeave: () => void }) {
  const done = relay.scores[1] !== null
  const [left, setLeft] = useState(HANDOVER_SECONDS)
  const nextRef = useRef(onNext)
  useEffect(() => { nextRef.current = onNext }, [onNext])
  useEffect(() => {
    if (done) return
    const timer = window.setInterval(() => setLeft((seconds) => seconds - 1), 1000)
    return () => window.clearInterval(timer)
  }, [done])
  useEffect(() => { if (!done && left <= 0) nextRef.current() }, [done, left])
  const [first, second] = relay.players
  if (!done) return (
    <div className="rly" role="dialog" aria-label={`换${second.name}来`} data-testid="relay-handover">
      <div className="rly-card">
        <span className="rly-next" style={{ '--rly-left': Math.max(0, left) / HANDOVER_SECONDS } as React.CSSProperties}>
          <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" /><circle cx="60" cy="60" r="56" pathLength={100} /></svg>
          <FamilyAvatar role={second.role} />
        </span>
        <h2>换{second.name}来</h2>
        <p>{first.name}拿了 <b>{relay.scores[0]}</b> 分，接着往上加</p>
        <button type="button" onClick={onNext} autoFocus data-testid="relay-next">{second.name}准备好了<small>{Math.max(0, left)}</small></button>
      </div>
    </div>
  )
  return (
    <div className="rly" role="dialog" aria-label="接力完成" data-testid="relay-sum">
      <div className="rly-card">
        <div className="rly-scores">
          {relay.players.map((player, index) => <span key={player.id}><FamilyAvatar role={player.role} /><b>{relay.scores[index]}</b><small>{player.name}</small></span>)}
        </div>
        <p className="rly-total" data-testid="relay-total" data-total={relayTotal(relay)}><CountUp value={relayTotal(relay)} /></p>
        <h2>{best ? '你们俩的新纪录' : '两个人，一个总分'}</h2>
        <p>今天的灯，你们一起点亮了</p>
        <div className="rly-actions">
          <a href={TODAY_PATH} onClick={onLeave} data-testid="relay-home">去看看灯</a>
          <button type="button" onClick={onAgain} data-testid="relay-again">再来一轮</button>
        </div>
      </div>
    </div>
  )
}
