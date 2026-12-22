import { Check, Pencil, Plus, Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ME_SETTINGS_PATH } from '../../app/routes'
import { MAX_MEMBERS, switchMember } from '../../features/family/familyStore'
import { useFamily } from '../../features/family/useFamily'
import { FamilyAvatar } from './FamilyAvatar'
import { MemberDialog, type MemberDialogRequest } from './MemberDialog'
import '../../styles/family.css'

/** Top bar: who is training. One tap opens the family, a second one changes the person. */
export function FamilySwitcher() {
  const { members, active } = useFamily()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [request, setRequest] = useState<MemberDialogRequest | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape) }
  }, [open])

  const ask = (next: MemberDialogRequest) => { setOpen(false); setEditing(false); setRequest(next) }
  return (
    <div className="fpf-switch" ref={root}>
      <button
        type="button" className="fpf-avatar-button" aria-haspopup="dialog" aria-expanded={open} aria-label={`正在练的是${active.name}，点开切换家人`} title={`${active.name} · 切换家人`}
        onClick={() => { setOpen((value) => !value); setEditing(false) }} data-testid="family-switcher" data-air-target="family-switcher"
      >
        <FamilyAvatar key={active.id} role={active.role} />
      </button>
      {open ? (
        <div className="fpf-panel" role="dialog" aria-label="家人" data-testid="family-panel">
          <div className="fpf-panel-head">
            <strong>{editing ? '改谁的档案？' : '谁在练？'}</strong>
            <button type="button" onClick={() => setEditing((value) => !value)} aria-pressed={editing} data-testid="family-edit"><Pencil size={13} aria-hidden="true" />{editing ? '好了' : '改档案'}</button>
          </div>
          <div className="fpf-people">
            {members.map((member) => (
              <button
                key={member.id} type="button" className={`fpf-person${member.id === active.id ? ' is-active' : ''}`} aria-current={member.id === active.id || undefined}
                onClick={() => { if (editing) ask({ mode: 'edit', member }); else { setOpen(false); switchMember(member.id) } }} data-testid={`family-member-${member.id}`} data-air-target={`family-member-${member.id}`}
              >
                <span className="fpf-face"><FamilyAvatar role={member.role} />{editing ? <i aria-hidden="true"><Pencil size={12} /></i> : member.id === active.id ? <i aria-hidden="true"><Check size={12} strokeWidth={3} /></i> : null}</span>
                <span className="fpf-person-name">{member.name}</span>
              </button>
            ))}
            {members.length < MAX_MEMBERS ? (
              <button type="button" className="fpf-person is-add" onClick={() => ask({ mode: 'add' })} data-testid="family-add" data-air-target="family-add">
                <span className="fpf-face"><Plus size={22} aria-hidden="true" /></span><span className="fpf-person-name">添加</span>
              </button>
            ) : null}
          </div>
          <p className="fpf-note">每个人的训练记录和建议都分开存，只留在这台设备上。</p>
          <a className="fpf-settings" href={ME_SETTINGS_PATH} data-testid="family-settings"><Settings size={15} aria-hidden="true" />设备与设置</a>
        </div>
      ) : null}
      <MemberDialog request={request} onClose={() => setRequest(null)} />
    </div>
  )
}
