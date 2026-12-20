import { TransientError } from './TransientError'
import { useEffect, useState, type FormEvent } from 'react'
import { getAdminMembers, type AdminMember, type AdminMembersPage } from '../lib/api'
import { useSocialFeatures } from './SocialFeaturesProvider'

type MemberAction = 'gold' | 'recovery' | 'ban'

export function AdminMembers({ onAction, allowedActions }: {
  onAction: (action: MemberAction, member: AdminMember) => void
  allowedActions: MemberAction[]
}) {
  const { features } = useSocialFeatures()
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<AdminMembersPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let cancelled = false
    getAdminMembers(search, page)
      .then((value) => { if (!cancelled) setResult(value) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Üyeler alınamadı.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [search, page, revision])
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
  return (
    <section className="admin-section">
      <h2>Üyeler</h2>
      <p className="account-empty">Kayıtlı üyeleri ve misafir profillerini kullanıcı adı, e-posta veya hesap ID’si ile ara.</p>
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
              <thead><tr><th>Kullanıcı</th><th>Hesap türü</th><th>Oluşturulma</th><th>İşlemler</th></tr></thead>
              <tbody>{result.members.map((member) => (
                <tr key={member.id}>
                  <td><strong>{member.displayName}</strong><br /><small>{member.email || 'E-posta yok'}</small><br /><small>{member.id}</small></td>
                  <td>{member.isGuest ? 'Misafir' : 'Üye'}</td>
                  <td>{member.createdAt > 0 ? new Date(member.createdAt).toLocaleDateString('tr-TR') : 'Bilinmiyor'}</td>
                  <td>{!member.isGuest && <div className="admin-member-actions">
                    {features?.gold && allowedActions.includes('gold') && <button className="secondary-button" onClick={() => onAction('gold', member)}>Altın</button>}
                    {allowedActions.includes('recovery') && <button className="secondary-button" onClick={() => onAction('recovery', member)}>Kurtarma</button>}
                    {allowedActions.includes('ban') && <button className="secondary-button" onClick={() => onAction('ban', member)}>Ban</button>}
                  </div>}</td>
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
