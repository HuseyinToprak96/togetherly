import { TransientError } from './TransientError'
import { useEffect, useState, type FormEvent } from 'react'
import { getAdministrators, removeAdministrator, setAdministrator, type DelegatedAdmin } from '../lib/api'
import { ADMIN_SECTIONS } from '../lib/adminPermissions'
import { AdminCustomRoles } from './AdminCustomRoles'

export function AdminAdministrators() {
  const [administrators, setAdministrators] = useState<DelegatedAdmin[]>([])
  const [email, setEmail] = useState('')
  const [menus, setMenus] = useState<string[]>([])
  const [editing, setEditing] = useState<DelegatedAdmin | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    getAdministrators()
      .then((result) => { if (active) setAdministrators(result) })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Adminler alınamadı.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  const reset = () => { setEditing(null); setEmail(''); setMenus([]) }
  const permissionName = (menu: string) => menu === 'game-rooms'
    ? 'Oyun Odaları'
    : ADMIN_SECTIONS.find(([key]) => key === menu)?.[1] ?? menu
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await setAdministrator(email.trim(), menus)
      setAdministrators(await getAdministrators())
      setMessage(editing ? 'Admin yetkileri güncellendi.' : 'Admin atandı.')
      reset()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Admin kaydedilemedi.')
    } finally { setBusy(false) }
  }
  const remove = async (administrator: DelegatedAdmin) => {
    if (!window.confirm(`${administrator.displayName} hesabının adminliği kaldırılsın mı?`)) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await removeAdministrator(administrator.accountId)
      setAdministrators(await getAdministrators())
      if (editing?.accountId === administrator.accountId) reset()
      setMessage('Adminlik kaldırıldı.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Adminlik kaldırılamadı.')
    } finally { setBusy(false) }
  }

  return (
    <section className="admin-section">
      <h2>Admin yönetimi</h2>
      <p className="account-empty">Yalnızca Asıl Admin admin atayabilir ve yetkilerini değiştirebilir. Seçilmeyen menüler ve ilgili işlemler erişime kapalıdır.</p>
      <AdminCustomRoles />
      <form className="account-form" onSubmit={(event) => void submit(event)}>
        <h3>{editing ? `${editing.displayName} · Yetkileri düzenle` : 'Yeni admin ata'}</h3>
        <label>E-posta<input type="email" required disabled={busy || loading || editing !== null} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <fieldset disabled={busy || loading}>
          <legend>Erişebileceği menüler</legend>
          <div className="admin-permission-options">
            {ADMIN_SECTIONS.filter(([key]) => key !== 'administrators' && key !== 'bot-settings' && key !== 'daily-tasks').map(([key, label]) => (
              <label key={key}>
                <input type="checkbox" checked={menus.includes(key)} onChange={(event) =>
                  setMenus((current) => event.target.checked ? [...current, key] : current.filter((menu) => menu !== key))} />
                {label}
              </label>
            ))}
            <label>
              <input type="checkbox" checked={menus.includes('game-rooms')} onChange={(event) =>
                setMenus((current) => event.target.checked ? [...current, 'game-rooms'] : current.filter((menu) => menu !== 'game-rooms'))} />
              Oyun Odaları
            </label>
          </div>
        </fieldset>
        <p className="account-empty">Oyun Odaları yetkisi Public Odalardaki tüm oyunları gösterir ve bu odalara girmeye izin verir. Bot ayarları Public odalar yetkisine, günlük görevler Sosyal özellikler yetkisine dahildir. Hiç menü seçilmezse admin hesabı yönetim bölümlerine erişemez. Admin avatarlarını kullanabilir.</p>
        <button className="primary-button" disabled={busy || loading}>{busy ? 'Kaydediliyor…' : editing ? 'Yetkileri güncelle' : 'Admin ata'}</button>
        {editing && <button type="button" className="secondary-button" disabled={busy} onClick={reset}>Vazgeç</button>}
      </form>
      {loading && <p className="account-empty">Adminler yükleniyor…</p>}
      {administrators.map((administrator) => (
        <article className="admin-item" key={administrator.accountId}>
          <div className="owned-room-info">
            <strong>{administrator.displayName} · Admin</strong>
            <small>{administrator.email}</small>
            <small>{administrator.menus.map(permissionName).join(', ') || 'Menü yetkisi yok'}</small>
          </div>
          <div className="admin-item-actions">
            <button type="button" className="secondary-button" disabled={busy} onClick={() => {
              setEditing(administrator); setEmail(administrator.email); setMenus([...administrator.menus]); setMessage(null)
            }}>Yetkileri düzenle</button>
            <button type="button" className="delete-room-button" disabled={busy} onClick={() => void remove(administrator)}>Adminliği kaldır</button>
          </div>
        </article>
      ))}
      {!loading && administrators.length === 0 && <p className="account-empty">Henüz atanmış admin yok.</p>}
      {message && <p className="social-message" role="status">{message}</p>}
      {error && <><TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError><button className="secondary-button" disabled={busy} onClick={() => {
        setError(null); setLoading(true); setRevision((value) => value + 1)
      }}>Tekrar dene</button></>}
    </section>
  )
}
