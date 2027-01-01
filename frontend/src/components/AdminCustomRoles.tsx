import { useEffect, useState, type FormEvent } from 'react'
import { createCustomRole, getCustomRoles, type CustomRole } from '../lib/api'
import { TransientError } from './TransientError'
import { RoleBadge } from './RoleBadge'

export function AdminCustomRoles() {
  const [roles, setRoles] = useState<CustomRole[]>([])
  const [name, setName] = useState('')
  const [color, setColor] = useState('#64748b')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getCustomRoles()
      .then((result) => { if (active) setRoles(result) })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Roller alınamadı.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const role = await createCustomRole(name.trim(), color)
      setName('')
      setRoles((current) => [...current, role].sort((a, b) => a.name.localeCompare(b.name, 'tr')))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Rol oluşturulamadı.')
    } finally { setBusy(false) }
  }

  return <section className="admin-chart">
    <h3>Özel roller</h3>
    <p className="account-empty">Özel roller ek yetki vermez ve mevcut hesap türünü değiştirmez. Üyeler bölümünden kullanıcılara atanır.</p>
    <form className="friend-add-form" onSubmit={(event) => void submit(event)}>
      <label>Rol adı<input required maxLength={50} value={name} onChange={(event) => setName(event.target.value)} disabled={busy || loading} /></label>
      <label>Rozet rengi<input aria-label="Rol rengi" type="color" value={color} onChange={(event) => setColor(event.target.value)} disabled={busy || loading} /></label>
      <button className="secondary-button" disabled={busy || loading || !name.trim()}>Rol oluştur</button>
    </form>
    {!error && (loading ? <p className="account-empty">Roller yükleniyor…</p>
      : roles.length > 0 ? <ul>{roles.map((role) => <li key={role.id}><RoleBadge role={role} /></li>)}</ul>
        : <p className="account-empty">Henüz özel rol yok.</p>)}
    {error && <><TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>
      <button type="button" className="secondary-button" onClick={() => { setError(null); setLoading(true); setRevision((value) => value + 1) }}>Tekrar dene</button></>}
  </section>
}
