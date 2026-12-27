import { useEffect, useState } from 'react'
import { getActivityFilters, getServiceRequests, type ActivityAuditFilters, type ServiceRequestPage } from '../lib/api'

const today = () => new Date().toISOString().slice(0, 10)
const oldest = () => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10)
const findName = (entries: Record<string, string>, id: string | null) =>
  id ? entries[id.replaceAll('-', '')] ?? 'Adı kaydedilmedi' : 'Bilgi yok'

export function AdminServiceRequests() {
  const [date, setDate] = useState(today)
  const [outcome, setOutcome] = useState('')
  const [direction, setDirection] = useState('')
  const [service, setService] = useState('')
  const [accountId, setAccountId] = useState('')
  const [roomId, setRoomId] = useState('')
  const [filters, setFilters] = useState<ActivityAuditFilters>({ users: {}, rooms: {} })
  const [filterError, setFilterError] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string>()
  const [previous, setPrevious] = useState<(string | undefined)[]>([])
  const [page, setPage] = useState<ServiceRequestPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    getServiceRequests(date, outcome, cursor, direction, service, accountId, roomId).then((result) => {
      if (active) { setPage(result); setError(null) }
    }).catch((failure: unknown) => {
      if (active) { setPage(null); setError(failure instanceof Error ? failure.message : 'Servis istekleri alınamadı.') }
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [date, outcome, cursor, direction, service, accountId, roomId, revision])
  useEffect(() => {
    let active = true
    getActivityFilters(date).then((result) => {
      if (active) { setFilters(result); setFilterError(null) }
    }).catch((failure: unknown) => {
      if (active) { setFilters({ users: {}, rooms: {} }); setFilterError(failure instanceof Error ? failure.message : 'Kullanıcı ve oda filtreleri alınamadı.') }
    })
    return () => { active = false }
  }, [date, revision])
  const reset = () => { setLoading(true); setCursor(undefined); setPrevious([]) }
  return <section className="admin-section">
    <h2>Servis istekleri</h2>
    <p className="account-empty">Son 30 gün · Yeniden eskiye · Tarihler UTC. İstek içerikleri, adres parametreleri ve kimlik bilgileri kaydedilmez. HTTP başarısı, işlemin uygulama düzeyinde başarılı olduğunu garanti etmez. Arka plan isteklerinde kullanıcı veya oda bilgisi olmayabilir; filtre listeleri işlem günlüklerinden alınır. Kayıtlar sunucu kapanırken veya Firebase erişilemezken kaybolabilir.</p>
    <div className="admin-log-filters">
      <label>Tarih <input type="date" min={oldest()} max={today()} value={date}
        onChange={(event) => { setDate(event.target.value); setAccountId(''); setRoomId(''); setFilters({ users: {}, rooms: {} }); reset() }} /></label>
      <label>Yön <select value={direction} onChange={(event) => { setDirection(event.target.value); reset() }}>
        <option value="">Tümü</option><option value="inbound">Uygulama → sunucu</option><option value="outbound">Sunucu → servis</option>
      </select></label>
      <label>Servis <select value={service} onChange={(event) => { setService(event.target.value); reset() }}>
        <option value="">Tüm servisler</option>
        {['Uygulama sunucusu', 'Firebase', 'YouTube', 'iyzico', 'Web Push', 'Medya bilgisi (oEmbed)'].map((name) =>
          <option value={name} key={name}>{name}</option>)}
      </select></label>
      <label>Kullanıcı <select value={accountId} onChange={(event) => { setAccountId(event.target.value); reset() }}>
        <option value="">Tüm kullanıcılar</option>
        {Object.entries(filters.users).sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([id, name]) =>
          <option value={id} key={id}>{name} · {id.slice(0, 8)}</option>)}
      </select></label>
      <label>Oda <select value={roomId} onChange={(event) => { setRoomId(event.target.value); reset() }}>
        <option value="">Tüm odalar</option>
        {Object.entries(filters.rooms).sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([id, name]) =>
          <option value={id} key={id}>{name} · {id.slice(0, 8)}</option>)}
      </select></label>
      <label>Sonuç <select value={outcome} onChange={(event) => { setOutcome(event.target.value); reset() }}>
        <option value="">Tümü</option><option value="success">HTTP başarılı</option><option value="error">Hatalar</option>
      </select></label>
      <button type="button" className="secondary-button" onClick={() => { setLoading(true); setRevision((value) => value + 1) }}>Yenile</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {filterError && <p className="form-error" role="alert">{filterError}</p>}
    {page && page.dropped > 0 && <p className="form-error" role="alert">Bu sunucuda {page.dropped} istek kaydı saklanamadı.</p>}
    {loading ? <p className="account-empty">İstekler yükleniyor…</p> : page && <>
      {page.entries.length === 0 ? <p className="account-empty">Bu sayfada filtrelere uygun kayıt yok.{page.nextCursor ? ' Daha eski kayıtlar için Sonraki düğmesine basın.' : ''}</p> :
        <ul className="admin-log-list">{page.entries.map((entry) => <li className="admin-log-card" key={entry.id}>
          <div className="admin-log-heading">
            <time dateTime={new Date(entry.timestamp).toISOString()}>{new Date(entry.timestamp).toISOString().slice(11, 19)} UTC</time>
            <span className={entry.outcome === 'error' ? 'admin-log-error' : ''}>{entry.outcome === 'success' ? 'İstek yanıtlandı' : entry.outcome === 'redirect' ? 'İstek yönlendirildi' : 'İstek başarısız'}</span>
          </div>
          <strong>{entry.description}</strong>
          <p><b>Servis:</b> {entry.service === 'Medya bilgisi (oEmbed)' ? 'Medya bilgisi' : entry.service}</p>
          <p><b>Yön:</b> {entry.direction === 'inbound' ? 'Uygulamadan sunucuya' : 'Sunucudan servise'}</p>
          <p><b>Kullanıcı:</b> {findName(filters.users, entry.accountId)} · <b>Oda:</b> {findName(filters.rooms, entry.roomId)}</p>
          {entry.reason && <p className="admin-log-note"><b>Bildirilmiş neden:</b> {entry.reason}. Kesin neden farklı olabilir.</p>}
          <details><summary>Teknik ayrıntılar</summary>
            <p>İşlem kodu: {entry.operation}</p>
            {entry.statusCode !== null && <p>Yanıt kodu: {entry.statusCode}</p>}
            <p>Süre: {entry.durationMs} ms</p>
            {entry.accountId && <p>Kullanıcı kimliği: {entry.accountId}</p>}
            {entry.roomId && <p>Oda kimliği: {entry.roomId}</p>}
            {entry.requestId && <p>İstek kimliği: {entry.requestId}</p>}
          </details>
        </li>)}</ul>}
      <div className="admin-pagination">
        <button type="button" className="secondary-button" disabled={!previous.length} onClick={() => {
          setLoading(true); setCursor(previous[previous.length - 1]); setPrevious(previous.slice(0, -1))
        }}>Önceki</button>
        <button type="button" className="secondary-button" disabled={!page.nextCursor} onClick={() => {
          setLoading(true); setPrevious([...previous, cursor]); setCursor(page.nextCursor ?? undefined)
        }}>Sonraki</button>
      </div>
    </>}
  </section>
}
