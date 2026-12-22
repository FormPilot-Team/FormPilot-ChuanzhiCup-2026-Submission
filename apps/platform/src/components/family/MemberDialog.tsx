import { Check, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  FAMILY_ROLES, MAX_NAME_LENGTH, ROLE_LABELS, addMember, removeMember, switchMember, updateMember, type FamilyMember, type FamilyRole,
} from '../../features/family/familyStore'
import { FIRST_MEMBER_ID } from '../../features/family/memberScope'
import { FamilyAvatar } from './FamilyAvatar'

export type MemberDialogRequest = { mode: 'add' } | { mode: 'edit'; member: FamilyMember }

/** Add someone (portrait + name, two taps) or change them. A new person becomes the active one. */
export function MemberDialog({ request, onClose }: { request: MemberDialogRequest | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (request && !element.open) element.showModal()
    if (!request && element.open) element.close()
  }, [request])
  return (
    <dialog ref={dialog} className="fpf-dialog" aria-labelledby="family-dialog-title" onCancel={onClose} onClose={onClose} data-testid="family-dialog">
      {request ? <MemberForm key={request.mode === 'edit' ? request.member.id : 'add'} request={request} onClose={onClose} /> : null}
    </dialog>
  )
}

function MemberForm({ request, onClose }: { request: MemberDialogRequest; onClose: () => void }) {
  const editing = request.mode === 'edit' ? request.member : null
  const [role, setRole] = useState<FamilyRole>(editing?.role ?? 'mum')
  const [name, setName] = useState(editing?.name ?? ROLE_LABELS.mum)
  const [named, setNamed] = useState(Boolean(editing && editing.name !== ROLE_LABELS[editing.role]))
  const [confirming, setConfirming] = useState(false)

  const choose = (next: FamilyRole) => {
    setRole(next)
    // The name follows the portrait until someone types their own.
    if (!named) setName(ROLE_LABELS[next])
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (editing) updateMember(editing.id, { name, role })
    else {
      const member = addMember({ name, role })
      if (member) switchMember(member.id)
    }
    onClose()
  }

  return (
    <form className="fpf-form" onSubmit={submit}>
      <div className="fpf-form-head">
        <h2 id="family-dialog-title">{editing ? '改一改档案' : '添加家人'}</h2>
        <button type="button" className="fpf-close" onClick={onClose} aria-label="关闭"><X size={18} aria-hidden="true" /></button>
      </div>
      <fieldset className="fpf-roles">
        <legend>选一个头像</legend>
        {FAMILY_ROLES.map((item) => (
          <label key={item} className={`fpf-role${role === item ? ' is-chosen' : ''}`}>
            <input type="radio" name="family-role" value={item} checked={role === item} onChange={() => choose(item)} data-testid={`family-role-${item}`} />
            <FamilyAvatar role={item} />
            <span>{ROLE_LABELS[item]}</span>
            {role === item ? <i aria-hidden="true"><Check size={13} strokeWidth={3} /></i> : null}
          </label>
        ))}
      </fieldset>
      <label className="fpf-name">
        <span>怎么称呼</span>
        <input value={name} maxLength={MAX_NAME_LENGTH} onChange={(event) => { setName(event.target.value); setNamed(true) }} data-testid="family-name" autoComplete="off" />
      </label>
      {confirming && editing ? (
        <div className="fpf-confirm" role="alert">
          <p>移除{editing.name}，TA 的训练记录会一起删掉。</p>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>先不移除</button>
          <button type="button" className="btn fpf-danger" onClick={() => { removeMember(editing.id); onClose() }} data-testid="family-remove-confirm">移除并删除记录</button>
        </div>
      ) : (
        <div className="fpf-actions">
          {editing && editing.id !== FIRST_MEMBER_ID ? <button type="button" className="fpf-remove" onClick={() => setConfirming(true)} data-testid="family-remove"><Trash2 size={15} aria-hidden="true" />移除</button> : <span />}
          <button type="submit" className="btn btn-dark" data-testid="family-save">{editing ? '保存' : '加入'}</button>
        </div>
      )}
    </form>
  )
}
