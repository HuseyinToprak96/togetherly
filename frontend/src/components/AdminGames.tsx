import { TransientError } from './TransientError'
import { useEffect, useState } from 'react'
import { getGameVisibility, getOkey101Settings, setGameVisibility, setOkey101Settings, type Okey101Ruleset } from '../lib/api'
import { GAMES, type GameId, type GameVisibility } from '../lib/games'
import { AdminTabooCards } from './AdminTabooCards'
import { GameIcon } from './GameIcon'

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
      {error && <TransientError message={error}><p className="form-error">{error}</p></TransientError>}
      {!visibility ? (
        error ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <p className="account-empty">Oyunlar yükleniyor…</p>
      ) : GAMES.map((game) => (
        <article className="admin-item" key={game.id}>
          <div className="owned-room-info"><strong><span aria-hidden="true"><GameIcon id={game.id} /></span> {game.name}</strong><small>{visibility[game.id] ? 'Odada görünür' : 'Odada gizli'}</small></div>
          <button
            type="button"
            className="secondary-button"
            aria-label={`${game.name} ${visibility[game.id] ? 'gizle' : 'göster'}`}
            disabled={busy !== null}
            onClick={() => void toggle(game.id, !visibility[game.id])}
          >{busy === game.id ? 'Kaydediliyor…' : visibility[game.id] ? 'Gizle' : 'Göster'}</button>
        </article>
      ))}
      <Okey101SettingsEditor />
      <AdminTabooCards />
    </section>
  )
}

function Okey101SettingsEditor() {
  const [settings, setSettings] = useState<Okey101Ruleset | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    getOkey101Settings().then((result) => { if (active) setSettings(result) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : '101 Okey ayarları alınamadı.') })
    return () => { active = false }
  }, [])

  const updateNumber = (field: 'openingPoints' | 'openingPairs' | 'unopenedPenalty' | 'winnerBonus' | 'rounds', value: string) => {
    setSettings((current) => current ? { ...current, [field]: Number(value) } : current)
    setSaved(false)
  }
  const save = async () => {
    if (!settings || busy) return
    setBusy(true)
    setError(null)
    setSaved(false)
    try { setSettings(await setOkey101Settings(settings)); setSaved(true) }
    catch (e) { setError(e instanceof Error ? e.message : '101 Okey ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }

  return (
    <article className="admin-item admin-101-settings">
      <div className="owned-room-info"><strong>Eşli 101 Okey kuralları</strong><small>Yeni karşılaşmalara uygulanır.</small></div>
      {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
      {!settings ? <p className="account-empty">Kurallar yükleniyor…</p> : (
        <div className="admin-101-grid">
          <label>Açılış puanı<input type="number" min={1} max={500} value={settings.openingPoints} disabled={busy}
            onChange={(event) => updateNumber('openingPoints', event.target.value)} /></label>
          <label>Çift açılışı için çift sayısı<input type="number" min={3} max={10} value={settings.openingPairs} disabled={busy}
            onChange={(event) => updateNumber('openingPairs', event.target.value)} /></label>
          <label>Açmamış oyuncu cezası<input type="number" min={0} max={10000} value={settings.unopenedPenalty} disabled={busy}
            onChange={(event) => updateNumber('unopenedPenalty', event.target.value)} /></label>
          <label>Kazanan bonusu<input type="number" min={0} max={10000} value={settings.winnerBonus} disabled={busy}
            onChange={(event) => updateNumber('winnerBonus', event.target.value)} /></label>
          <label>Karşılaşma el sayısı<input type="number" min={1} max={11} value={settings.rounds} disabled={busy}
            onChange={(event) => updateNumber('rounds', event.target.value)} /></label>
          <label className="room-toggle"><input type="checkbox" checked={settings.allowPairOpening} disabled={busy}
            onChange={(event) => { setSettings((current) => current ? { ...current, allowPairOpening: event.target.checked } : current); setSaved(false) }} />
            Çift açılışına izin ver</label>
          <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Kuralları kaydet'}</button>
          {saved && <span role="status">Ayarlar kaydedildi.</span>}
        </div>
      )}
    </article>
  )
}
