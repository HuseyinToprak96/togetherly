import { useEffect, useState } from 'react'
import { getActivityAudit, getActivityFilters, type ActivityAuditFilters, type ActivityAuditPage } from '../lib/api'
import { TransientError } from './TransientError'

const today = () => new Date().toISOString().slice(0, 10)
const oldest = () => new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10)

export function AdminActivity() {
  const [date, setDate] = useState(today)
  const [accountId, setAccountId] = useState('')
  const [roomId, setRoomId] = useState('')
  const [errorsOnly, setErrorsOnly] = useState(false)
  const [source, setSource] = useState('')
  const [action, setAction] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [cursor, setCursor] = useState<string | undefined>()
  const [previous, setPrevious] = useState<(string | undefined)[]>([])
  const [filters, setFilters] = useState<ActivityAuditFilters>({ users: {}, rooms: {} })
  const [page, setPage] = useState<ActivityAuditPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    getActivityFilters(date).then((value) => { if (active) setFilters(value) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Filtreler alınamadı.') })
    return () => { active = false }
  }, [date, revision])

  useEffect(() => {
    let active = true
    getActivityAudit(date, accountId, roomId, errorsOnly, cursor, source, actionFilter)
      .then((value) => { if (active) setPage(value) })
      .catch((cause: unknown) => { if (active) { setPage(null); setError(cause instanceof Error ? cause.message : 'Günlük alınamadı.') } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [date, accountId, roomId, errorsOnly, cursor, source, actionFilter, revision])

  const startLoading = () => { setLoading(true); setError(null) }
  const resetPage = () => { startLoading(); setCursor(undefined); setPrevious([]) }
  return <section className="admin-section">
    <h2>İşlem günlükleri</h2>
    <p className="account-empty">Son 90 gün · Tarihler UTC’dir. Mesaj ve form içerikleri kaydedilmez. Ekran hareketleri istemci bildirimidir.</p>
    <div className="friend-add-form">
      <label>Tarih <input type="date" aria-label="Günlük tarihi" min={oldest()} max={today()} value={date}
        onChange={(event) => { setDate(event.target.value); setAccountId(''); setRoomId(''); resetPage() }} /></label>
      <label>Kullanıcı <select aria-label="Günlük kullanıcısı" value={accountId}
        onChange={(event) => { setAccountId(event.target.value); resetPage() }}>
        <option value="">Tüm kullanıcılar</option>
        {Object.entries(filters.users).sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([id, name]) =>
          <option value={id} key={id}>{name} · {id.slice(0, 8)}</option>)}
      </select></label>
      <label>Oda <select aria-label="Günlük odası" value={roomId}
        onChange={(event) => { setRoomId(event.target.value); resetPage() }}>
        <option value="">Tüm odalar</option>
        {Object.entries(filters.rooms).sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([id, name]) =>
          <option value={id} key={id}>{name} · {id.slice(0, 8)}</option>)}
      </select></label>
      <label>Kaynak <select aria-label="Günlük kaynağı" value={source}
        onChange={(event) => { setSource(event.target.value); resetPage() }}>
        <option value="">Tüm kaynaklar</option><option value="hub">Oda işlemleri</option>
        <option value="http">HTTP istekleri</option><option value="ui">Arayüz hareketleri</option>
      </select></label>
      <label>İşlem <input aria-label="İşlem filtresi" value={action}
        onChange={(event) => setAction(event.target.value)} placeholder="İşlem adında ara" /></label>
      <button type="button" className="secondary-button" onClick={() => {
        setActionFilter(action.trim()); resetPage()
      }}>Uygula</button>
      <label><input type="checkbox" checked={errorsOnly} onChange={(event) => { setErrorsOnly(event.target.checked); resetPage() }} /> Yalnızca hatalar</label>
      <button type="button" className="secondary-button" onClick={() => { startLoading(); setRevision((value) => value + 1) }}>Yenile</button>
    </div>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {page && page.writeFailures > 0 && <TransientError message={String(page.writeFailures)}><p className="form-error" role="alert">
      Bu sunucu çalışırken {page.writeFailures} günlük kaydı yazılamadı; sunucu günlüklerini kontrol edin.
    </p></TransientError>}
    {loading ? <p className="account-empty">Günlük yükleniyor…</p> : page && <>
      {page.entries.length === 0 ? <p className="account-empty">Bu filtrelere uygun kayıt yok.</p> :
        <div className="admin-table-scroll"><table className="admin-table">
          <thead><tr><th>Saat (UTC)</th><th>Kullanıcı</th><th>Oda</th><th>İşlem</th><th>Sonuç</th></tr></thead>
          <tbody>{page.entries.map((entry) => <tr key={entry.id}>
            <td>{new Date(entry.timestamp).toISOString().slice(11, 19)}</td>
            <td>{entry.accountName ?? 'Bilinmiyor'}{entry.accountId && <><br /><small>{entry.accountId}</small></>}</td>
            <td>{entry.roomName ?? (entry.roomId ? 'Oda' : '—')}{entry.roomId && <><br /><small>{entry.roomId}</small></>}</td>
            <td><small>{entry.source}</small><br />{entry.action}</td>
            <td>{entry.outcome === 'error' ? 'Hata' : entry.outcome === 'success' ? 'Başarılı' : 'İstemci bildirimi'}{entry.statusCode ? ` (${entry.statusCode})` : ''}</td>
          </tr>)}</tbody>
        </table></div>}
      <div className="admin-pagination">
        <button className="secondary-button" disabled={!previous.length} onClick={() => {
          startLoading(); setCursor(previous[previous.length - 1]); setPrevious(previous.slice(0, -1))
        }}>Önceki</button>
        <button className="secondary-button" disabled={!page.nextCursor} onClick={() => {
          startLoading(); setPrevious([...previous, cursor]); setCursor(page.nextCursor ?? undefined)
        }}>Sonraki</button>
      </div>
    </>}
  </section>
}
