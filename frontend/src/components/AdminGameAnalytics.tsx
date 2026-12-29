import { useEffect, useState, type FormEvent } from 'react'
import { getGameAnalytics, type GameAnalyticsPage } from '../lib/api'
import { TransientError } from './TransientError'

const gameLabels: Record<string, string> = {
  backgammon: 'Tavla',
  'memory-match': 'Hafıza Eşleşmesi',
  okey101: '101 Okey',
  taboo: 'Tabu',
  pisti: 'Pişti',
  batak: 'Batak',
  'draw-guess': 'Çiz ve Tahmin Et',
  'team-quiz': 'Takım Bilgi Yarışı',
  'team-ludo': 'Takım Ludo',
  'word-chain': 'Kelime Zinciri',
}
const matchLabels: Record<string, string> = {
  oda: 'Oda içi oyun',
  'oyuncu-eşleşmesi': 'Oyuncu eşleşmesi',
  'takım-eşleşmesi': 'Takım eşleşmesi',
}
const today = () => new Date().toISOString().slice(0, 10)
const monthAgo = () => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10)
const number = (value: number) => value.toLocaleString('tr-TR')
const duration = (milliseconds: number) => {
  const seconds = Math.floor(milliseconds / 1000)
  return `${Math.floor(seconds / 60)} dk ${seconds % 60} sn`
}

export function AdminGameAnalytics() {
  const [from, setFrom] = useState(monthAgo)
  const [to, setTo] = useState(today)
  const [game, setGame] = useState('')
  const [matchType, setMatchType] = useState('')
  const [playerId, setPlayerId] = useState('')
  const [query, setQuery] = useState({ from: monthAgo(), to: today(), game: '', matchType: '', playerId: '' })
  const [cursor, setCursor] = useState<string | undefined>()
  const [previous, setPrevious] = useState<(string | undefined)[]>([])
  const [data, setData] = useState<GameAnalyticsPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    getGameAnalytics(query.from, query.to, query.game, query.matchType, query.playerId, cursor)
      .then((result) => { if (active) setData(result) })
      .catch((cause: unknown) => {
        if (active) {
          setData(null)
          setError(cause instanceof Error ? cause.message : 'Oyun analizleri alınamadı.')
        }
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [query, cursor, revision])

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setLoading(true)
    setQuery({ from, to, game, matchType, playerId: playerId.trim() })
    setCursor(undefined)
    setPrevious([])
  }
  const maxMatches = Math.max(1, ...(data?.summary.games.map((item) => item.matches) ?? []))

  return <section className="admin-section">
    <h2>Oyun tercihleri ve eşleşme geçmişi</h2>
    <p className="account-empty">Son 90 gün içinde başlatılan oyunlar. Açıkça bitirilen veya oda oyunu değiştirilerek sonlanan maçlarda süre ve sonuç gösterilir; kayıt kapanışı yoksa “sonlandırma kaydı yok” olarak görünür. Oyuncu ve eşleşme bilgileri yalnızca yönetici analizinde gösterilir; mesaj veya oyun hamleleri kaydedilmez.</p>
    <p className="account-empty">Yöneticilerin katıldığı maçlar ve bu maçların oyun analizleri yalnızca asıl yöneticiye gösterilir.</p>
    <form className="friend-add-form" onSubmit={applyFilters}>
      <label>Başlangıç <input type="date" value={from} max={today()} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>Bitiş <input type="date" value={to} max={today()} onChange={(event) => setTo(event.target.value)} /></label>
      <label>Oyun <select value={game} onChange={(event) => setGame(event.target.value)}>
        <option value="">Tüm oyunlar</option>
        {Object.entries(gameLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <label>Eşleşme <select value={matchType} onChange={(event) => setMatchType(event.target.value)}>
        <option value="">Tüm biçimler</option>
        {Object.entries(matchLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <label>Oyuncu hesap ID <input value={playerId} onChange={(event) => setPlayerId(event.target.value)} placeholder="Hesap GUID" /></label>
      <button className="secondary-button" disabled={loading} type="submit">Filtrele</button>
      <button className="secondary-button" disabled={loading} type="button" onClick={() => {
        setError(null); setLoading(true); setRevision((value) => value + 1)
      }}>Yenile</button>
    </form>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {loading ? <p className="account-empty">Oyun analizleri yükleniyor…</p> : data && <>
      <div className="admin-metrics">
        <div className="admin-metric"><span>Başlatılan oyun</span><strong>{number(data.summary.totalMatches)}</strong></div>
        <div className="admin-metric"><span>Farklı oyuncu</span><strong>{number(data.summary.uniquePlayers)}</strong></div>
        {Object.entries(data.summary.matchTypes).map(([type, count]) =>
          <div className="admin-metric" key={type}><span>{matchLabels[type] ?? type}</span><strong>{number(count)}</strong></div>)}
      </div>
      <div className="admin-chart-grid">
        <section className="admin-chart">
          <h3>Oyun tercihleri</h3>
          {data.summary.games.length === 0 ? <p className="account-empty">Seçili dönemde başlatılmış oyun yok.</p> :
            data.summary.games.map((item) => <div className="admin-topic" key={item.game}>
              <div><strong>{gameLabels[item.game] ?? item.game}</strong>
                <span>{number(item.matches)} oyun · {number(item.uniquePlayers)} oyuncu</span></div>
              <div className="admin-topic-track"><span style={{ width: `${item.matches / maxMatches * 100}%` }} /></div>
            </div>)}
        </section>
        <section className="admin-chart">
          <h3>En aktif oyuncular</h3>
          {data.summary.mostActivePlayers.length === 0 ? <p className="account-empty">Oyuncu verisi yok.</p> :
            data.summary.mostActivePlayers.map((player) => <div className="admin-topic" key={player.accountId}>
              <div><strong>{player.displayName}</strong><span>{number(player.matches)} oyun · {player.accountId}</span></div>
            </div>)}
        </section>
      </div>
      <h3>Maçlar</h3>
      {data.matches.length === 0 ? <p className="account-empty">Filtrelere uyan oyun kaydı yok.</p> :
        <div className="admin-table-scroll"><table className="admin-table">
          <thead><tr><th>Başlangıç (UTC)</th><th>Oyun</th><th>Biçim</th><th>Oda</th><th>Oyuncular / takımlar</th><th>Durum / sonuç</th></tr></thead>
          <tbody>{data.matches.map((match) => <tr key={match.id}>
            <td>{new Date(match.startedAt).toISOString().replace('T', ' ').slice(0, 19)}</td>
            <td>{gameLabels[match.game] ?? match.game}</td>
            <td>{matchLabels[match.matchType] ?? match.matchType}</td>
            <td>{match.roomName}<br /><small>{match.isPublic ? 'Public' : 'Özel'} · {match.roomId}</small></td>
            <td>{match.players.map((player) =>
              <div key={player.accountId}>{player.displayName} · {player.team === null ? 'Takım atanmamış' : `Takım ${player.team + 1}`}
                <br /><small>{player.accountId}</small></div>)}</td>
            <td>{match.endReason === 'completed' ? 'Tamamlandı' : match.endReason === 'abandoned' ? 'Erken sonlandı' : 'Sonlandırma kaydı yok'}
              {match.result && <><br /><small>{match.result}</small></>}
              {match.endedAt && <><br /><small>Süre: {duration(match.endedAt - match.startedAt)}</small></>}
              {match.endedAt && <><br /><small>{new Date(match.endedAt).toISOString().replace('T', ' ').slice(0, 19)} UTC</small></>}</td>
          </tr>)}</tbody>
        </table></div>}
      <div className="admin-pagination">
        <button className="secondary-button" disabled={!previous.length} onClick={() => {
          setLoading(true); setCursor(previous[previous.length - 1]); setPrevious(previous.slice(0, -1))
        }}>Önceki</button>
        <button className="secondary-button" disabled={!data.nextCursor} onClick={() => {
          setLoading(true); setPrevious([...previous, cursor]); setCursor(data.nextCursor ?? undefined)
        }}>Sonraki</button>
      </div>
    </>}
  </section>
}
