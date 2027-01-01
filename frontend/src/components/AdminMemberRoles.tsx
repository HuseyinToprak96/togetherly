import { useState } from 'react'
import { setAccountCustomRoles, type AdminMember, type CustomRole } from '../lib/api'
import { TransientError } from './TransientError'
import { RoleBadge } from './RoleBadge'

export function AdminMemberRoles({ member, roles, open, onOpen, onClose, onSaved }: {
  member: AdminMember
  roles: CustomRole[]
  open: boolean
  onOpen: () => void
  onClose: () => void
  onSaved: () => void
}) {
  const [selected, setSelected] = useState<string[]>(member.roles.map((role) => role.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cancel = () => {
    setSelected(member.roles.map((role) => role.id))
    setError(null)
    onClose()
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await setAccountCustomRoles(member.id, selected)
      onSaved()
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Roller kaydedilemedi.')
    } finally { setBusy(false) }
  }

  return <div className="admin-role-picker">
    <button type="button" className="secondary-button" aria-controls={`role-list-${member.id}`}
      aria-expanded={open} disabled={busy} onClick={() => {
        if (open) cancel()
        else { setSelected(member.roles.map((role) => role.id)); setError(null); onOpen() }
      }}>Yetki ver</button>
    {open && <div id={`role-list-${member.id}`} className="admin-role-picker-menu">
      {roles.length === 0 ? <p className="account-empty">Önce Admin yönetimi bölümünden rol oluştur.</p>
        : <fieldset className="admin-role-options" disabled={busy}>
          <legend>{member.displayName} rolleri</legend>
          {roles.map((role) => <label key={role.id} className="admin-role-option">
            <input type="checkbox" checked={selected.includes(role.id)}
              disabled={member.isGuest && role.isSystem || !selected.includes(role.id) && selected.length >= 20}
              onChange={(event) => setSelected((current) => event.target.checked
                ? [...current, role.id] : current.filter((id) => id !== role.id))} />
            <RoleBadge role={role} />
          </label>)}
        </fieldset>}
      <div className="admin-role-picker-actions">
        <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>Kaydet</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={cancel}>Vazgeç</button>
      </div>
    </div>}
    {error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
  </div>
}
