import { useEffect, useState } from 'react'
import { getAdminDailyGames, updateAdminDailyGame, type AdminDailyGameDraft, type AdminDailyGameReview } from '../lib/api'

type Game = 'zip' | 'sudoku'
type Difficulty = 'easy' | 'medium' | 'hard'

export function DraftEditor({ game, draft, period, onUpdated }: {
  game: Game; draft: AdminDailyGameDraft; period: string; onUpdated: (game: Game, draft: AdminDailyGameDraft) => void
}) {
  const [cells, setCells] = useState(() => game === 'zip'
    ? (draft.puzzle.zipCheckpoints ?? []).map((value) => value ? String(value) : '')
    : [...(draft.puzzle.sudokuPuzzle ?? '')].map((value) => value === '0' ? '' : value))
  const [difficulty, setDifficulty] = useState<Difficulty>(draft.difficulty === 'custom' ? 'medium' : draft.difficulty)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const width = game === 'zip' ? Math.sqrt(cells.length) : 6
  const perform = async (action: 'save' | 'generate' | 'approve') => {
    setBusy(true); setError(null)
    try {
      const puzzle = game === 'zip'
        ? { type: game, zipCheckpoints: cells.map((value) => value === '' ? 0 : Number(value)), sudokuPuzzle: null, sudokuSolution: null }
        : { type: game, zipCheckpoints: null, sudokuPuzzle: cells.map((value) => value || '0').join(''), sudokuSolution: null }
      const result = await updateAdminDailyGame(game, {
        period, revision: draft.revision,
        ...(action === 'save' ? { puzzle } : action === 'generate' ? { difficulty } : { approve: true }),
      })
      onUpdated(game, result)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Bulmaca kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <fieldset className="admin-daily-task">
    <legend>{game === 'zip' ? 'İz Rotası' : 'Sayı Örgüsü'}</legend>
    <p>{draft.approved ? 'Onaylandı' : 'Onay bekliyor'} · 12.00'de {draft.approved ? 'yayınlanacak' : 'onaylanmasa da yayınlanacak'}</p>
    <p className="account-empty">Mevcut zorluk: {{ easy: 'Kolay', medium: 'Orta', hard: 'Zor', custom: 'Elle düzenlendi' }[draft.difficulty]}</p>
    <p className="account-empty">{game === 'zip'
      ? 'İpuçlarını 1’den başlayarak sırayla gir; boş kareleri boş bırak.'
      : 'Başlangıç sayılarını 1–6 arasında gir; boş kareleri boş bırak.'}</p>
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))`, gap: 4, maxWidth: 360 }}>
      {cells.map((cell, index) => <input key={index} aria-label={`${Math.floor(index / width) + 1}. satır ${index % width + 1}. sütun`}
        type="number" min="1" max={game === 'zip' ? cells.length : 6} step="1" value={cell} disabled={busy}
        style={{ width: '100%', minWidth: 0 }}
        onChange={(event) => {
          setCells((previous) => previous.map((value, position) => position === index ? event.target.value : value))
          setDirty(true)
        }} />)}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="admin-daily-task-order">
      <button type="button" className="secondary-button" disabled={busy || !dirty} onClick={() => void perform('save')}>Düzenlemeyi kaydet</button>
      <button type="button" className="secondary-button" disabled={busy || dirty || draft.approved} onClick={() => void perform('approve')}>Onayla</button>
    </div>
    {dirty && <p className="account-empty">Onaylamak için önce değişiklikleri kaydet.</p>}
    <label>Zorluk
      <select value={difficulty} disabled={busy} onChange={(event) => setDifficulty(event.target.value as Difficulty)}>
        <option value="easy">Kolay</option><option value="medium">Orta</option><option value="hard">Zor</option>
      </select>
    </label>
    <button type="button" className="secondary-button" disabled={busy || dirty} onClick={() => void perform('generate')}>Yeniden üret</button>
  </fieldset>
}

export function AdminDailyGames() {
  const [review, setReview] = useState<AdminDailyGameReview | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = async () => {
    try {
      const result = await getAdminDailyGames()
      setReview(result.review); setLoaded(true); setError(null)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Günlük oyunlar alınamadı.') }
  }
  useEffect(() => {
    let active = true
    const refresh = () => {
      void getAdminDailyGames().then((result) => {
        if (!active) return
        setReview((current) => current && current.period === result.review?.period ? current : result.review)
        setLoaded(true); setError(null)
      }).catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : 'Günlük oyunlar alınamadı.')
      })
    }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])
  return <section className="admin-section admin-daily-tasks">
    <h2>Günlük oyun onayı</h2>
    <p className="account-empty">Bulmacalar Türkiye saatiyle 10.00–12.00 arasında düzenlenebilir. Onaylanmasa da 12.00'de yayınlanır. Düzenleme onayı kaldırır.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!review && <p className="account-empty">{loaded ? 'Şu anda incelenecek bulmaca yok.' : 'Bulmacalar yükleniyor…'}</p>}
    {review && <>
      <p>Yayın dönemi: {review.period}</p>
      {(['zip', 'sudoku'] as const).map((game) => <DraftEditor key={`${review.period}-${game}-${review.games[game].revision}`}
        game={game} draft={review.games[game]} period={review.period}
        onUpdated={(key, draft) => setReview((current) => current && ({ ...current, games: { ...current.games, [key]: draft } }))} />)}
    </>}
    <button type="button" className="secondary-button" onClick={() => void load()}>Listeyi yenile</button>
  </section>
}
