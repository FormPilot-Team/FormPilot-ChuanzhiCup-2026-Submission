import { Check, Plus } from 'lucide-react'
import { useState } from 'react'
import { TODAY_PATH } from '../../app/routes'
import { MAX_MEMBERS, switchMember } from '../../features/family/familyStore'
import { useFamily } from '../../features/family/useFamily'
import { FamilyAvatar } from './FamilyAvatar'
import { MemberDialog, type MemberDialogRequest } from './MemberDialog'
import '../../styles/family.css'

/** Home: tap a face and walk in. Whoever already moved today carries a small green mark. */
export function FamilyDoor({ movedToday }: { movedToday: ReadonlySet<string> }) {
  const { members } = useFamily()
  const [request, setRequest] = useState<MemberDialogRequest | null>(null)
  return (
    <div className="fpf-door" data-testid="family-door">
      <p className="fpf-door-title" id="family-door-title">今天谁来动一动？</p>
      <div className="fpf-door-row" role="group" aria-labelledby="family-door-title">
        {members.map((member) => (
          <a
            key={member.id} href={TODAY_PATH} className="fpf-door-person" onClick={() => { switchMember(member.id) }}
            data-testid={`family-door-${member.id}`} data-air-target={`family-door-${member.id}`}
          >
            <span className="fpf-face"><FamilyAvatar role={member.role} />{movedToday.has(member.id) ? <i className="is-done" title="今天动过了"><Check size={12} strokeWidth={3.2} aria-hidden="true" /><span className="sr-only">今天动过了</span></i> : null}</span>
            <span className="fpf-person-name">{member.name}</span>
          </a>
        ))}
        {members.length < MAX_MEMBERS ? (
          <button type="button" className="fpf-door-person is-add" onClick={() => setRequest({ mode: 'add' })} data-testid="family-door-add" data-air-target="family-door-add">
            <span className="fpf-face"><Plus size={22} aria-hidden="true" /></span><span className="fpf-person-name">添加家人</span>
          </button>
        ) : null}
      </div>
      <MemberDialog request={request} onClose={() => setRequest(null)} />
    </div>
  )
}
