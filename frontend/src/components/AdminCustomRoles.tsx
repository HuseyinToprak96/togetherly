import { useEffect, useState, type FormEvent } from 'react'
import { createCustomRole, getCustomRoles, setCustomRoleMenus, type CustomRole } from '../lib/api'
import { ADMIN_SECTIONS } from '../lib/adminPermissions'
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
  const [editing, setEditing] = useState<CustomRole | null>(null)
  const [menus, setMenus] = useState<string[]>([])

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

  const saveMenus = async () => {
    if (!editing) return
    setBusy(true)
    setError(null)
    try {
      const updated = await setCustomRoleMenus(editing.id, menus)
      setRoles((current) => current.map((role) => role.id === updated.id ? updated : role))
      setEditing(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Rol yetkileri kaydedilemedi.')
    } finally { setBusy(false) }
  }

  return <section className="admin-chart">
    <h3>Roller ve menü yetkileri</h3>
    <p className="account-empty">Menü yetkisi verilen roller yönetim paneline erişim sağlar; birden fazla rolün yetkileri birleşir. Admin rolü ayrıca admin özelliklerini açar.</p>
    <form className="friend-add-form" onSubmit={(event) => void submit(event)}>
      <label>Rol adı<input required maxLength={50} value={name} onChange={(event) => setName(event.target.value)} disabled={busy || loading} /></label>
      <label>Rozet rengi<input aria-label="Rol rengi" type="color" value={color} onChange={(event) => setColor(event.target.value)} disabled={busy || loading} /></label>
      <button className="secondary-button" disabled={busy || loading || !name.trim()}>Rol oluştur</button>
    </form>
    {!error && (loading ? <p className="account-empty">Roller yükleniyor…</p>
      : roles.length > 0 ? <ul>{roles.map((role) => <li key={role.id}><RoleBadge role={role} />{' '}
        <button type="button" className="secondary-button" disabled={busy} onClick={() => {
          setEditing(role); setMenus(role.menus ?? []); setError(null)
        }}>Menüleri düzenle</button></li>)}</ul>
        : <p className="account-empty">Henüz özel rol yok.</p>)}
    {editing && <div className="account-form">
      <h3>{editing.name} · Yönetim menüleri</h3>
      <fieldset disabled={busy}>
        <legend>Erişebileceği menüler</legend>
        <div className="admin-permission-options">
          {ADMIN_SECTIONS.filter(([key]) => !['administrators', 'activity', 'service-requests', 'bot-settings', 'daily-tasks', 'daily-games'].includes(key)).map(([key, label]) =>
            <label key={key}><input type="checkbox" checked={menus.includes(key)} onChange={(event) =>
              setMenus((current) => event.target.checked ? [...current, key] : current.filter((menu) => menu !== key))} />{label}</label>)}
          <label><input type="checkbox" checked={menus.includes('game-rooms')} onChange={(event) =>
            setMenus((current) => event.target.checked ? [...current, 'game-rooms'] : current.filter((menu) => menu !== 'game-rooms'))} />Oyun Odaları</label>
        </div>
      </fieldset>
      <p className="account-empty">Bot ayarları Public odalar, günlük oyunlar ve görevler Sosyal özellikler yetkisine bağlıdır. Asıl Admin'e özel bölümler devredilemez.</p>
      <button type="button" className="primary-button" disabled={busy} onClick={() => void saveMenus()}>Yetkileri kaydet</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(null)}>Vazgeç</button>
    </div>}
    {error && <><TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>
      <button type="button" className="secondary-button" onClick={() => { setError(null); setLoading(true); setRevision((value) => value + 1) }}>Tekrar dene</button></>}
  </section>
}
