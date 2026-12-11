import { useEffect, useState } from 'react'
import { getGameVisibility, setGameVisibility } from '../lib/api'
import { GAMES, type GameId, type GameVisibility } from '../lib/games'
import { AdminTabooCards } from './AdminTabooCards'

export function AdminGames() {
  const [visibility, setVisibility] = useState<GameVisibility | null>(null)
  const [busy, setBusy] = useState<GameId | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    setError(null)
    try { setVisibility(await getGameVisibility()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Oyun ayarları alınamadı.') }
  }

  useEffect(() => {
    let active = true
    getGameVisibility().then((result) => { if (active) setVisibility(result) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Oyun ayarları alınamadı.') })
    return () => { active = false }
  }, [])

  const toggle = async (id: GameId, visible: boolean) => {
    setBusy(id)
    setError(null)
    try { setVisibility(await setGameVisibility(id, visible)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Oyun ayarı değiştirilemedi.') }
    finally { setBusy(null) }
  }

  return (
    <section className="admin-section">
      <h2>Oyunlar</h2>
      <p className="account-empty">Gizlenen oyunlar odalarda yeni oyun olarak seçilemez; devam eden oyunlar kapanmaz.</p>
      {error && <p className="form-error">{error}</p>}
      {!visibility ? (
        error ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <p className="account-empty">Oyunlar yükleniyor…</p>
      ) : GAMES.map((game) => (
        <article className="admin-item" key={game.id}>
          <div className="owned-room-info"><strong><span aria-hidden="true">{game.icon}</span> {game.name}</strong><small>{visibility[game.id] ? 'Odada görünür' : 'Odada gizli'}</small></div>
          <button
            type="button"
            className="secondary-button"
            aria-label={`${game.name} ${visibility[game.id] ? 'gizle' : 'göster'}`}
            disabled={busy !== null}
            onClick={() => void toggle(game.id, !visibility[game.id])}
          >{busy === game.id ? 'Kaydediliyor…' : visibility[game.id] ? 'Gizle' : 'Göster'}</button>
        </article>
      ))}
      <AdminTabooCards />
    </section>
  )
}
