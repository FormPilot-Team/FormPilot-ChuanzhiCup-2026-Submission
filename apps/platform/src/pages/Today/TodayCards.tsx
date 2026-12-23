import { ArrowRight } from 'lucide-react'
import { FamilyAvatar } from '../../components/family/FamilyAvatar'
import { FormPilotMark } from '../../components/layout/FormPilotMark'
import { routineDigitalPoster } from '../../features/demo/useRoutinePresenter'
import type { FamilyMember } from '../../features/family/familyStore'
import type { CardArt, TodayCard, TodayCardId } from '../../features/vitality/cards'

function Art({ art, member, partner }: { art: CardArt; member: FamilyMember; partner?: FamilyMember }) {
  if (art.kind === 'lesson') return <img src="/web-v1/lessons/neck-shoulder.webp" alt="" className="tdc-picture" decoding="async" />
  if (art.kind === 'routine') return <span className="tdc-stage"><img src={routineDigitalPoster(art.programId)} alt="" decoding="async" /></span>
  return (
    <>
      <img src={`/web-v1/game/cards/${art.gameId}.webp`} alt="" className="tdc-picture" decoding="async" />
      {partner ? <span className="tdc-pair"><FamilyAvatar role={member.role} /><FamilyAvatar role={partner.role} /></span> : null}
    </>
  )
}

/** Three cards on the table. They lie face down until the check is done (or somebody turns them over). */
export function TodayCards({ cards, open, member, onTurn, onInvite }: { cards: readonly TodayCard[]; open: ReadonlySet<TodayCardId>; member: FamilyMember; onTurn: () => void; onInvite: () => void }) {
  return (
    <div className="tdc-row" data-testid="today-cards">
      {cards.map((card) => {
        const faceUp = open.has(card.id)
        const front = (
          <>
            <span className="tdc-art"><Art art={card.art} member={member} partner={card.partner} /><span className="tdc-label">{card.label}</span>{card.fresh ? <span className="tdc-fresh">没玩过</span> : null}</span>
            <span className="tdc-text">
              <strong>{card.title}</strong>
              <span className="tdc-reason">{card.reason}</span>
              <span className="tdc-foot"><small>{card.length}</small><i aria-hidden="true"><ArrowRight size={20} /></i></span>
            </span>
          </>
        )
        return (
          <div key={card.id} className="tdc" data-face={faceUp ? 'up' : 'down'} data-card={card.id} data-testid={`today-card-${card.id}`}>
            <div className="tdc-turn">
              <button type="button" className="tdc-back" onClick={onTurn} tabIndex={faceUp ? -1 : 0} aria-hidden={faceUp} aria-label="翻牌" data-air-target={faceUp ? undefined : `today-turn-${card.id}`}>
                <span className="tdc-crest"><FormPilotMark className="size-full" /></span>
              </button>
              {card.href
                ? <a className="tdc-front" href={card.href} tabIndex={faceUp ? 0 : -1} aria-hidden={!faceUp} data-air-target={faceUp ? `today-card-${card.id}` : undefined}>{front}</a>
                : <button type="button" className="tdc-front" onClick={onInvite} tabIndex={faceUp ? 0 : -1} aria-hidden={!faceUp} data-air-target={faceUp ? `today-card-${card.id}` : undefined}>{front}</button>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
