import { TransientError } from './TransientError'
import { useEffect, useState } from 'react'
import { getAdministrators, type DelegatedAdmin } from '../lib/api'
import { ADMIN_SECTIONS } from '../lib/adminPermissions'
import { AdminCustomRoles } from './AdminCustomRoles'

export function AdminAdministrators() {
  const [administrators, setAdministrators] = useState<DelegatedAdmin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    getAdministrators()
      .then((result) => { if (active) setAdministrators(result) })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Adminler alınamadı.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  const permissionName = (menu: string) => menu === 'game-rooms'
    ? 'Oyun Odaları'
    : ADMIN_SECTIONS.find(([key]) => key === menu)?.[1] ?? menu

  return (
    <section className="admin-section">
      <h2>Admin yönetimi</h2>
      <p className="account-empty">Yalnızca Asıl Admin rolleri ve menü yetkilerini yönetebilir. Admin rolü Üyeler bölümünden atanır.</p>
      <AdminCustomRoles />
      <h3>Admin rolü atanmış üyeler</h3>
      {loading && <p className="account-empty">Adminler yükleniyor…</p>}
      {administrators.map((administrator) => (
        <article className="admin-item" key={administrator.accountId}>
          <div className="owned-room-info">
            <strong>{administrator.displayName} · Admin</strong>
            <small>{administrator.email}</small>
            <small>{administrator.menus.map(permissionName).join(', ') || 'Menü yetkisi yok'}</small>
          </div>
        </article>
      ))}
      {!loading && administrators.length === 0 && <p className="account-empty">Henüz atanmış admin yok.</p>}
      {error && <><TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError><button className="secondary-button" onClick={() => {
        setError(null); setLoading(true); setRevision((value) => value + 1)
      }}>Tekrar dene</button></>}
    </section>
  )
}
