import { TransientError } from './TransientError'
import { useEffect, useState } from 'react'
import { getAdminAnalytics, getAdminDailyActivity, type AdminAnalytics as Analytics, type AdminDailyActivityUser } from '../lib/api'
import { useSocialFeatures } from '../lib/socialFeatures'
import { AdminGameAnalytics } from './AdminGameAnalytics'

const number = (value: number) => value.toLocaleString('tr-TR')

function DailyChart({ title, data, first, second, firstLabel, secondLabel }: {
  title: string
  data: Analytics['daily']
  first: 'members' | 'goldAdded' | 'roomJoins' | 'averageOccupants' | 'averageRooms'
  second: 'guests' | 'goldSpent' | 'roomUsers' | 'peakOccupants' | 'peakRooms'
  firstLabel: string
  secondLabel: string
}) {
  const max = Math.max(1, ...data.flatMap((day) => [day[first], day[second]]))
  return (
    <section className="admin-chart">
      <h3>{title}</h3>
      <p className="account-empty"><span className="chart-key chart-key-first" /> {firstLabel} <span className="chart-key chart-key-second" /> {secondLabel} · Son 30 gün, UTC</p>
      <div className="chart-bars" aria-hidden="true">
        {data.map((day) => (
          <div className="chart-day" key={day.date} title={`${day.date}: ${firstLabel} ${number(day[first])}, ${secondLabel} ${number(day[second])}`}>
            <span className="chart-bar chart-bar-first" style={{ height: `${day[first] ? Math.max(2, day[first] / max * 100) : 0}%` }} />
            <span className="chart-bar chart-bar-second" style={{ height: `${day[second] ? Math.max(2, day[second] / max * 100) : 0}%` }} />
          </div>
        ))}
      </div>
      <div className="chart-axis"><span>{data[0]?.date}</span><span>{data.at(-1)?.date}</span></div>
      <details>
        <summary>Günlük değerleri göster</summary>
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead><tr><th>Tarih (UTC)</th><th>{firstLabel}</th><th>{secondLabel}</th></tr></thead>
            <tbody>{data.map((day) => <tr key={day.date}><td>{day.date}</td><td>{number(day[first])}</td><td>{number(day[second])}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

function DailyActivityReport() {
  const today = new Date().toISOString().slice(0, 10)
  const earliest = new Date(Date.now() - 89 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const [date, setDate] = useState(today)
  const [report, setReport] = useState<Awaited<ReturnType<typeof getAdminDailyActivity>> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    getAdminDailyActivity(date)
      .then((result) => { if (!cancelled) setReport(result) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Günlük kullanıcı hareketleri alınamadı.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [date, revision])

  const renderUsers = (users: AdminDailyActivityUser[], active: boolean) => users.length === 0
    ? <p className="account-empty">{active ? 'Bu gün etkin kullanıcı yok.' : 'Bu gün pasif kullanıcı yok.'}</p>
    : <div className="admin-table-scroll">
      <table className="admin-table">
        <thead><tr><th>Kullanıcı</th><th>Hesap türü</th><th>{active ? 'Son etkinlik (UTC)' : 'Durum'}</th></tr></thead>
        <tbody>{users.map((user) => (
          <tr key={user.accountId}>
            <td>{user.displayName}</td>
            <td>{user.isGuest ? 'Misafir profili' : 'Üye'}</td>
            <td>{user.lastActiveAt ? new Date(user.lastActiveAt).toLocaleString('tr-TR', { timeZone: 'UTC' }) : 'Etkinlik kaydı yok'}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>

  return (
    <section className="admin-chart">
      <div className="admin-section-heading">
        <div><h3>Günlük aktif ve pasif kullanıcılar</h3>
          <p className="account-empty">UTC gününde en az bir etkinlik kaydı olanlar aktif sayılır. Bot hesapları hariçtir.</p></div>
        <button type="button" className="secondary-button" disabled={loading} onClick={() => setRevision((value) => value + 1)}>Yenile</button>
      </div>
      <label className="admin-report-duration">Gün (UTC)
        <input type="date" min={earliest} max={today} value={date}
          onChange={(event) => setDate(event.target.value)} />
      </label>
      {loading && <p className="account-empty">Kullanıcı hareketleri yükleniyor…</p>}
      {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
      {report && !loading && !error && report.date === date && <>
        <p className="account-empty">{report.date} · {number(report.activeUsers.length)} aktif · {number(report.inactiveUsers.length)} pasif</p>
        <div className="admin-chart-grid">
          <section className="admin-chart"><h3>Aktif kullanıcılar</h3>{renderUsers(report.activeUsers, true)}</section>
          <section className="admin-chart"><h3>Pasif kullanıcılar</h3>{renderUsers(report.inactiveUsers, false)}</section>
        </div>
      </>}
    </section>
  )
}

export function AdminAnalytics({ isPrimaryAdmin = false }: { isPrimaryAdmin?: boolean }) {
  const { features } = useSocialFeatures()
  const goldEnabled = features?.gold === true
  const [data, setData] = useState<Analytics | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let cancelled = false
    getAdminAnalytics()
      .then((result) => { if (!cancelled) setData(result) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Analizler alınamadı.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [revision])
  const refresh = () => { setError(null); setLoading(true); setRevision((value) => value + 1) }
  return (
    <section className="admin-section">
      <div className="admin-section-heading"><h2>Genel bakış ve analizler</h2><button className="secondary-button" disabled={loading} onClick={refresh}>Yenile</button></div>
      {loading && <p className="account-empty">Analizler yükleniyor…</p>}
      {error && <TransientError message={error}><p className="form-error">{error}</p></TransientError>}
      {data && (
        <>
          <p className="account-empty">Son güncelleme: {new Date(data.generatedAt).toLocaleString('tr-TR')} · Anlık değerler yenilemeyle güncellenir.</p>
          <div className="admin-metrics">
            {[
              ['Kayıtlı üye', data.registeredMembers], ['Misafir profili', data.guestProfiles],
              ['Açık public oda', data.publicRooms], ['Açık özel oda', data.privateRooms],
              ['Odalardaki bağlantılar', data.roomOccupants], ...(goldEnabled ? [['Cüzdan bakiyeleri toplamı', data.goldBalance]] : []),
            ].map(([label, value]) => <div className="admin-metric" key={label}><span>{label}</span><strong>{number(Number(value))}</strong></div>)}
          </div>
          <div className="admin-chart-grid">
            <DailyChart title="Yeni hesaplar" data={data.daily} first="members" second="guests" firstLabel="Üye" secondLabel="Misafir" />
            <DailyChart title="Oda kullanımı" data={data.daily} first="roomJoins" second="roomUsers" firstLabel="Oda girişi" secondLabel="Benzersiz oyuncu" />
            <DailyChart title="Geçmiş oda doluluğu" data={data.daily} first="averageOccupants" second="peakOccupants" firstLabel="Ortalama bağlantı" secondLabel="Günlük zirve" />
            <DailyChart title="Aktif oda sayısı" data={data.daily} first="averageRooms" second="peakRooms" firstLabel="Ortalama aktif oda" secondLabel="Günlük zirve" />
            {goldEnabled && <DailyChart title="Altın hareketleri" data={data.daily} first="goldAdded" second="goldSpent" firstLabel="Eklenen" secondLabel="Harcanan" />}
            <section className="admin-chart">
              <h3>Günlük bulmacalar</h3>
              <p className="account-empty">Son 30 günde İz Rotası ve Sayı Örgüsü katılımı. Süre yalnızca tamamlayan oyuncuların ortalamasıdır.</p>
              {data.dailyPuzzles.map((puzzle) => (
                <div className="admin-topic" key={puzzle.game}>
                  <div><strong>{puzzle.game === 'zip' ? 'İz Rotası' : 'Sayı Örgüsü'}</strong>
                    <span>{number(puzzle.attempts)} deneme · {number(puzzle.completions)} tamamlandı · {number(puzzle.uniquePlayers)} oyuncu · {number(Math.round(puzzle.averageCompletionMilliseconds / 1000))} sn ortalama</span></div>
                </div>
              ))}
            </section>
            <section className="admin-chart">
              <h3>Oda türleri ve doluluk</h3>
              <p className="account-empty">Şu anda açık odalar ve bu odalardaki bağlantılar.</p>
              {([['Public', data.publicRooms, data.publicOccupants], ['Özel', data.privateRooms, data.privateOccupants]] as const).map(([label, rooms, occupants]) => (
                <div className="admin-topic" key={label}>
                  <div><strong>{label}</strong><span>{number(rooms)} oda · {number(occupants)} bağlantı</span></div>
                  <div className="admin-topic-track"><span style={{ width: `${occupants / Math.max(1, data.publicOccupants, data.privateOccupants) * 100}%` }} /></div>
                </div>
              ))}
            </section>
            <section className="admin-chart">
              <h3>Public odalar ve anlık doluluk</h3>
              <p className="account-empty">Konuya göre açık oda ve bağlantı sayısı.</p>
              {data.topics.length === 0 ? <p className="account-empty">Açık public oda yok.</p> : data.topics.map((topic) => (
                <div className="admin-topic" key={topic.name}>
                  <div><strong>{topic.name}</strong><span>{number(topic.occupants)} bağlantı · {number(topic.rooms)} oda</span></div>
                  <div className="admin-topic-track"><span style={{ width: `${topic.occupants / Math.max(1, ...data.topics.map((item) => item.occupants)) * 100}%` }} /></div>
                </div>
              ))}
            </section>
            {goldEnabled && <section className="admin-chart">
              <h3>Altın kaynakları ve harcama</h3>
              <p className="account-empty">{number(data.walletCount)} mevcut cüzdandaki işlem kayıtları; TL geliri değildir.</p>
              {([['Satın alınan', data.purchased], ['Yönetici tanımlaması', data.granted], ['Üyelik hediyesi', data.welcome], ['Harcanan', data.spent]] as const).map(([label, value]) => (
                <div className="admin-topic" key={label}>
                  <div><strong>{label}</strong><span>{number(value)} altın</span></div>
                  <div className="admin-topic-track"><span style={{ width: `${value / Math.max(1, data.purchased, data.granted, data.welcome, data.spent) * 100}%` }} /></div>
                </div>
              ))}
            </section>}
          </div>
          {isPrimaryAdmin && <DailyActivityReport />}
          <p className="account-empty admin-analytics-note">Hesap ve oda{goldEnabled ? ' ve cüzdan' : ''} rakamları mevcut kayıtlardır; silinen kayıtları içermez. O anki oda bağlantıları benzersiz kişi sayısı değildir. Günlük benzersiz oyuncu sayısı başarılı oda girişlerinden hesaplanır; günlükler 90 gün saklanır.</p>
        </>
      )}
      <AdminGameAnalytics />
    </section>
  )
}
