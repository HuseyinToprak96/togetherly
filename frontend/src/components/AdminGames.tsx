import { TransientError } from './TransientError'
import { useEffect, useState } from 'react'
import { getGameVisibility, getMemoryMatchSettings, getOkey101Settings, getPrivateTeamGameTariffs, setGameVisibility, setMemoryMatchSettings, setOkey101Settings, setPrivateTeamGameTariffs, type MemoryMatchSettings, type Okey101Ruleset } from '../lib/api'
import { GAMES, PRIVATE_TEAM_GAME_IDS, type GameId, type GameVisibility, type PrivateTeamGameId, type PrivateTeamGameTariffs } from '../lib/games'
import { AdminTabooCards } from './AdminTabooCards'
import { GameIcon } from './GameIcon'

export function AdminGames() {
  const [visibility, setVisibility] = useState<GameVisibility | null>(null)
  const [tariffs, setTariffs] = useState<PrivateTeamGameTariffs | null>(null)
  const [priceDrafts, setPriceDrafts] = useState<Partial<Record<PrivateTeamGameId, string>>>({})
  const [busy, setBusy] = useState<GameId | 'tariffs' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const load = async () => {
    setError(null)
    try {
      const [nextVisibility, nextTariffs] = await Promise.all([getGameVisibility(), getPrivateTeamGameTariffs()])
      setVisibility(nextVisibility)
      setTariffs(nextTariffs)
      setPriceDrafts(Object.fromEntries(PRIVATE_TEAM_GAME_IDS.map((id) => [id, String(nextTariffs[id])])))
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Oyun ayarları alınamadı.') }
  }

  useEffect(() => {
    let active = true
    Promise.all([getGameVisibility(), getPrivateTeamGameTariffs()]).then(([nextVisibility, nextTariffs]) => {
      if (!active) return
      setVisibility(nextVisibility)
      setTariffs(nextTariffs)
      setPriceDrafts(Object.fromEntries(PRIVATE_TEAM_GAME_IDS.map((id) => [id, String(nextTariffs[id])])))
    })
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

  const saveTariffs = async () => {
    if (!tariffs || busy) return
    const invalid = PRIVATE_TEAM_GAME_IDS.some((id) => {
      const value = priceDrafts[id]
      const price = Number(value)
      return value === undefined || value.trim() === '' || !Number.isInteger(price) || price < 0 || price > 1000000
    })
    if (invalid) {
      setError('Her oyun ücreti 0 ile 1000000 arasında bir tam sayı olmalı.')
      return
    }
    const next: PrivateTeamGameTariffs = {
      batak: Number(priceDrafts.batak),
      pisti: Number(priceDrafts.pisti),
      'draw-guess': Number(priceDrafts['draw-guess']),
      'team-quiz': Number(priceDrafts['team-quiz']),
      'team-ludo': Number(priceDrafts['team-ludo']),
      'word-chain': Number(priceDrafts['word-chain']),
    }
    setBusy('tariffs')
    setError(null)
    setSaved(false)
    try {
      const updated = await setPrivateTeamGameTariffs(next)
      setTariffs(updated)
      setPriceDrafts(Object.fromEntries(PRIVATE_TEAM_GAME_IDS.map((id) => [id, String(updated[id])])))
      setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Oyun ücretleri kaydedilemedi.') }
    finally { setBusy(null) }
  }

  return (
    <section className="admin-section">
      <h2>Oyunlar</h2>
      <p className="account-empty">Gizlenen oyunlar odalarda yeni oyun olarak seçilemez; devam eden oyunlar kapanmaz. İkili ve grup odalarındaki takım oyunlarının ücreti oda başına bir kez alınır; 0 ücretsizdir.</p>
      {error && <TransientError message={error}><p className="form-error">{error}</p></TransientError>}
      {!visibility || !tariffs ? (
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
          {PRIVATE_TEAM_GAME_IDS.includes(game.id as PrivateTeamGameId) && (
            <label className="admin-social-tariff">
              <span>Ücret (altın)</span>
              <input
                type="number"
                min="0"
                max="1000000"
                step="1"
                aria-label={`${game.name} ücreti (altın)`}
                value={priceDrafts[game.id as PrivateTeamGameId] ?? ''}
                disabled={busy !== null}
                onChange={(event) => {
                  setSaved(false)
                  setPriceDrafts((current) => ({ ...current, [game.id as PrivateTeamGameId]: event.target.value }))
                }}
              />
            </label>
          )}
        </article>
      ))}
      {visibility && tariffs && <>
        <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => void saveTariffs()}>
          {busy === 'tariffs' ? 'Kaydediliyor…' : 'Takım oyunu ücretlerini kaydet'}
        </button>
        {saved && <p role="status">Takım oyunu ücretleri kaydedildi.</p>}
      </>}
      <Okey101SettingsEditor />
      <MemoryMatchSettingsEditor />
      <AdminTabooCards />
    </section>
  )
}

function MemoryMatchSettingsEditor() {
  const [settings, setSettings] = useState<MemoryMatchSettings | null>(null)
  const [duration, setDuration] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    getMemoryMatchSettings().then((result) => {
      if (!active) return
      setSettings(result)
      setDuration(String(result.roundDurationSeconds))
    }).catch((e: unknown) => {
      if (active) setError(e instanceof Error ? e.message : 'Eşini Bul ayarları alınamadı.')
    })
    return () => { active = false }
  }, [])

  const save = async () => {
    const seconds = Number(duration)
    if (!settings || busy) return
    if (!Number.isInteger(seconds) || seconds < 30 || seconds > 600) {
      setError('Tur süresi 30 ile 600 saniye arasında olmalı.')
      return
    }
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const updated = await setMemoryMatchSettings({ ...settings, roundDurationSeconds: seconds })
      setSettings(updated)
      setDuration(String(updated.roundDurationSeconds))
      setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Eşini Bul ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }

  return <article className="admin-item admin-101-settings">
    <div className="owned-room-info"><strong>Eşini Bul tur süresi</strong><small>Yeni turlara uygulanır. Süre dolunca tur puanı yüksek oyuncu kazanır.</small></div>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {!settings ? <p className="account-empty">Ayar yükleniyor…</p> : (
      <div className="admin-101-grid">
        <label>Tur süresi (saniye)<input type="number" min={30} max={600} step={1} value={duration} disabled={busy}
          onChange={(event) => { setDuration(event.target.value); setSaved(false) }} /></label>
        <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Kaydediliyor…' : 'Süreyi kaydet'}
        </button>
        {saved && <span role="status">Tur süresi kaydedildi.</span>}
      </div>
    )}
  </article>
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
