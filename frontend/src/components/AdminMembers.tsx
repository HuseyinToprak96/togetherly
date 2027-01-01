import { TransientError } from './TransientError'
import { useEffect, useState, type FormEvent } from 'react'
import {
  approveUsernameChange, getAdminDailyLoginNotifications, getAdminMembers, getCustomRoles,
  getUsernameChanges, grantRoomCard, markUsernameChangeInappropriate,
  type AdminDailyLoginNotification, type AdminDailyLoginNotificationPage, type AdminMember, type AdminMembersPage, type CustomRole, type UsernameChange,
} from '../lib/api'
import { useSocialFeatures } from '../lib/socialFeatures'
import { AdminBulkRights } from './AdminBulkRights'
import { AdminMemberRoles } from './AdminMemberRoles'
import { Avatar } from '../lib/Avatar'
import { RoleBadge } from './RoleBadge'
import { AdminDeviceBans } from './AdminDeviceBans'

type MemberAction = 'gold' | 'recovery' | 'ban'

export function AdminMembers({ onAction, allowedActions, accountId, isPrimaryAdmin = false, newMemberNotifications }: {
  onAction: (action: MemberAction, member: AdminMember) => void
  allowedActions: MemberAction[]
  accountId: string | null
  isPrimaryAdmin?: boolean
  newMemberNotifications: AdminDailyLoginNotification[]
}) {
  const { features } = useSocialFeatures()
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<AdminMembersPage | null>(null)
  const [roleCatalog, setRoleCatalog] = useState<CustomRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [cardTarget, setCardTarget] = useState<AdminMember | null>(null)
  const [ipBanTarget, setIpBanTarget] = useState<AdminMember | null>(null)
  const [roleTarget, setRoleTarget] = useState<string | null>(null)
  const [cardUnlimited, setCardUnlimited] = useState(false)
  const [cardBusy, setCardBusy] = useState(false)
  const [cardMessage, setCardMessage] = useState<string | null>(null)
  const [cardOperationId, setCardOperationId] = useState<string | null>(null)
  const [dailyLogins, setDailyLogins] = useState<AdminDailyLoginNotificationPage | null>(null)
  const [dailyLoginsError, setDailyLoginsError] = useState<string | null>(null)
  const [usernameChanges, setUsernameChanges] = useState<UsernameChange[]>([])
  const [usernameChangeBusy, setUsernameChangeBusy] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    const loadMembers = isPrimaryAdmin
      ? Promise.all([getAdminMembers(search, page), getCustomRoles()])
      : getAdminMembers(search, page).then((value) => [value, [] as CustomRole[]] as const)
    loadMembers
      .then(([value, roles]) => { if (!cancelled) { setResult(value); setRoleCatalog(roles) } })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Üyeler alınamadı.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [search, page, revision, isPrimaryAdmin])
  useEffect(() => {
    if (!isPrimaryAdmin) return
    let cancelled = false
    getAdminDailyLoginNotifications()
      .then((daily) => { if (!cancelled) setDailyLogins(daily) })
      .catch((e: unknown) => {
        if (!cancelled) {
          setDailyLoginsError(e instanceof Error ? e.message : 'Günlük giriş bildirimleri alınamadı.')
        }
      })
    return () => { cancelled = true }
  }, [isPrimaryAdmin])
  useEffect(() => {
    if (!isPrimaryAdmin) return
    let cancelled = false
    getUsernameChanges()
      .then((changes) => { if (!cancelled) setUsernameChanges(changes) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [isPrimaryAdmin, revision])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const next = input.trim()
    if (next === search && page === 1) return
    setError(null)
    setLoading(true)
    setSearch(next)
    setPage(1)
  }
  const changePage = (next: number) => { setError(null); setLoading(true); setPage(next) }
  const grantCard = async () => {
    if (!cardTarget || !cardOperationId) return
    setCardBusy(true)
    setError(null)
    try {
      await grantRoomCard(cardTarget.id, cardOperationId, cardUnlimited)
      setCardMessage(`${cardTarget.displayName} hesabına oda kartı tanımlandı.`)
      setCardTarget(null)
      setCardOperationId(null)
    } catch (e) { setError(e instanceof Error ? e.message : 'Oda kartı tanımlanamadı.') }
    finally { setCardBusy(false) }
  }
  return (
    <section className="admin-section">
      <h2>Üyeler</h2>
      <p className="account-empty">Kayıtlı üyeleri ve misafir profillerini kullanıcı adı, e-posta veya hesap ID’si ile ara.</p>
      {isPrimaryAdmin && <AdminDeviceBans key={ipBanTarget?.id ?? 'none'} target={ipBanTarget} onClose={() => setIpBanTarget(null)} />}
      {isPrimaryAdmin && <section className="admin-chart">
        <h3>Yeni üyeler</h3>
        <p className="account-empty">Üyeler menüsünü açana kadar bildirim sayacı korunur.</p>
        {newMemberNotifications.length === 0
          ? <p className="account-empty">Okunmamış yeni üye bildirimi yok.</p>
          : <ul>{newMemberNotifications.map((notification) => (
            <li key={notification.accountId}>
              <strong>{notification.displayName}</strong> · {new Date(notification.timestamp).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}
            </li>
          ))}</ul>}
      </section>}
      {isPrimaryAdmin && <section className="admin-chart">
        <h3>Güncellenen kullanıcı adları</h3>
        <p className="account-empty">Yeni ad hemen gösterilir. Onayla veya uygunsuz işaretleyerek eski ada döndür.</p>
        {usernameChanges.length === 0
          ? <p className="account-empty">Bekleyen kullanıcı adı değişikliği yok.</p>
          : <ul>{usernameChanges.map((change) => (
            <li key={change.id}>
              <strong>{change.previousName}</strong> → <strong>{change.newName}</strong>
              <small> · {new Date(change.createdAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}</small>
              <div className="admin-member-actions">
                <button type="button" className="secondary-button" disabled={usernameChangeBusy !== null} onClick={async () => {
                  setUsernameChangeBusy(change.id)
                  setError(null)
                  try {
                    await approveUsernameChange(change.accountId, change.id)
                    setUsernameChanges((current) => current.filter((item) => item.id !== change.id))
                  } catch (reason) { setError(reason instanceof Error ? reason.message : 'Kullanıcı adı onaylanamadı.') }
                  finally { setUsernameChangeBusy(null) }
                }}>Onayla</button>
                <button type="button" className="delete-room-button" disabled={usernameChangeBusy !== null} onClick={async () => {
                  setUsernameChangeBusy(change.id)
                  setError(null)
                  try {
                    await markUsernameChangeInappropriate(change.accountId, change.id)
                    setUsernameChanges((current) => current.filter((item) => item.id !== change.id))
                    setRevision((value) => value + 1)
                  } catch (reason) { setError(reason instanceof Error ? reason.message : 'Uygunsuz ad işaretlenemedi.') }
                  finally { setUsernameChangeBusy(null) }
                }}>Uygunsuz</button>
              </div>
            </li>
          ))}</ul>}
      </section>}
      {isPrimaryAdmin && <section className="admin-chart">
        <h3>12:00’den bu yana ilk kez giriş yapanlar</h3>
        <p className="account-empty">Bildirim dönemi Türkiye saatiyle 12:00–ertesi gün 12:00 arasındadır. Aynı kullanıcı dönem içinde bir kez listelenir.</p>
        {dailyLoginsError && <p className="form-error" role="alert">{dailyLoginsError}</p>}
        {!dailyLoginsError && dailyLogins && (dailyLogins.notifications.length === 0
          ? <p className="account-empty">Bu dönemde ilk giriş yapan üye yok.</p>
          : <ul>{dailyLogins.notifications.map((notification) => (
            <li key={notification.accountId}>
              <strong>{notification.displayName}</strong> · {new Date(notification.timestamp).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}
            </li>
          ))}</ul>)}
      </section>}
      {accountId && <AdminBulkRights key={accountId} accountId={accountId} canGrantGold={allowedActions.includes('gold')} />}
      {cardMessage && <p role="status">{cardMessage}</p>}
      {cardTarget && <div className="account-form">
        <h3>{cardTarget.displayName} · Oda kartı tanımla</h3>
        <label className="welcome-popup-enabled"><input type="checkbox" checked={cardUnlimited} disabled={cardBusy}
          onChange={(event) => setCardUnlimited(event.target.checked)} />Süresiz kart</label>
        {!cardUnlimited && <p className="account-empty">Kart tanımlandıktan sonra 24 saat geçerlidir.</p>}
        <button type="button" className="primary-button" disabled={cardBusy} onClick={() => void grantCard()}>Kart tanımla</button>
        <button type="button" className="secondary-button" disabled={cardBusy} onClick={() => setCardTarget(null)}>Vazgeç</button>
      </div>}
      <form className="friend-add-form" onSubmit={submit}>
        <input aria-label="Üye ara" maxLength={100} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Kullanıcı adı, e-posta veya ID" />
        <button className="secondary-button" disabled={loading}>Ara</button>
      </form>
      {loading && <p className="account-empty">Üyeler yükleniyor…</p>}
      {error && <><TransientError message={error}><p className="form-error">{error}</p></TransientError><button className="secondary-button" onClick={() => { setError(null); setLoading(true); setRevision((value) => value + 1) }}>Tekrar dene</button></>}
      {!loading && result && !error && (
        <>
          <p className="account-empty">{result.total.toLocaleString('tr-TR')} hesap</p>
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead><tr><th>Kullanıcı</th><th>E-posta</th><th>Roller</th><th>İşlemler</th></tr></thead>
              <tbody>{result.members.map((member) => (
                <tr key={member.id}>
                  <td><div className="admin-member-identity"><Avatar avatarId={member.avatarId} name={member.displayName} className="admin-member-avatar" /><div><strong>{member.displayName}</strong><br /><small>{member.isGuest ? 'Misafir' : 'Üye'} · {member.id}</small><br /><small>{member.createdAt > 0 ? new Date(member.createdAt).toLocaleDateString('tr-TR') : 'Bilinmiyor'}</small></div></div></td>
                  <td>{member.email || '—'}</td>
                  <td><div className="admin-member-roles">{member.roles.map((role) =>
                    <RoleBadge key={role.id} role={role} />)}</div></td>
                  <td><div className="admin-member-actions">
                    {isPrimaryAdmin && <button className="secondary-button" onClick={() => {
                      setIpBanTarget(member)
                      document.getElementById('admin-device-bans')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }}>Cihaz banı</button>}
                    {isPrimaryAdmin && <AdminMemberRoles key={`${member.id}:${member.roles.map((role) => role.id).join(',')}`}
                      member={member} roles={roleCatalog} open={roleTarget === member.id}
                      onOpen={() => setRoleTarget(member.id)} onClose={() => setRoleTarget(null)}
                      onSaved={() => { setLoading(true); setRevision((value) => value + 1) }} />}
                    {!member.isGuest && <button className="secondary-button" onClick={() => {
                      if (!globalThis.crypto?.randomUUID) { setError('Kart tanımlamak için HTTPS gerekli.'); return }
                      setCardTarget(member); setCardUnlimited(false); setCardMessage(null); setError(null)
                      setCardOperationId(globalThis.crypto.randomUUID())
                    }}>Oda kartı</button>}
                    {!member.isGuest && features?.gold && allowedActions.includes('gold') && <button className="secondary-button" onClick={() => onAction('gold', member)}>Altın</button>}
                    {!member.isGuest && allowedActions.includes('recovery') && <button className="secondary-button" onClick={() => onAction('recovery', member)}>Kurtarma</button>}
                    {!member.isGuest && allowedActions.includes('ban') && <button className="secondary-button" onClick={() => onAction('ban', member)}>Ban</button>}
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {result.total === 0 && <p className="account-empty">Eşleşen hesap bulunamadı.</p>}
          <div className="admin-pagination">
            <button className="secondary-button" disabled={page <= 1} onClick={() => changePage(page - 1)}>Önceki</button>
            <span>Sayfa {page} / {Math.max(1, Math.ceil(result.total / result.pageSize))}</span>
            <button className="secondary-button" disabled={page * result.pageSize >= result.total} onClick={() => changePage(page + 1)}>Sonraki</button>
          </div>
        </>
      )}
    </section>
  )
}
