import { useEffect, useState, type FormEvent } from 'react'
import {
  getAdminDailyGameHintRules, getAdminDailyGames, updateAdminDailyGame, updateAdminDailyGameHintRules,
  type AdminDailyGameDraft, type AdminDailyGameReview, type DailyGameHintRules,
} from '../lib/api'

type Game = 'zip' | 'sudoku'
type Difficulty = 'easy' | 'medium' | 'hard'

export function DraftEditor({ game, draft, period, onUpdated, onDirtyChange, onBusyChange }: {
  game: Game; draft: AdminDailyGameDraft; period: string; onUpdated: (game: Game, draft: AdminDailyGameDraft) => void
  onDirtyChange?: (game: Game, dirty: boolean) => void
  onBusyChange?: (game: Game, busy: boolean) => void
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
    setBusy(true); onBusyChange?.(game, true); setError(null)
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
    finally { setBusy(false); onBusyChange?.(game, false) }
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
          onDirtyChange?.(game, true)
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
    <button type="button" className="secondary-button" disabled={busy || dirty} onClick={() => void perform('generate')}>Üret ve kaydet</button>
  </fieldset>
}

function HintRulesEditor({ game, rules }: { game: Game; rules: DailyGameHintRules }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    setBusy(true); setError(null); setSaved(false)
    try {
      await updateAdminDailyGameHintRules(game, {
        cooldownSeconds: Number(values.get('cooldownSeconds')),
        penaltySeconds: Number(values.get('penaltySeconds')),
      })
      setSaved(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Yardım ayarları kaydedilemedi.')
    } finally { setBusy(false) }
  }
  return <form onSubmit={(event) => void save(event)} onChange={() => setSaved(false)}>
    <fieldset className="admin-daily-task" disabled={busy}>
      <legend>{game === 'zip' ? 'İz Rotası' : 'Sayı Örgüsü'} yardım ayarları</legend>
      <label>Bekleme süresi (sn)
        <input name="cooldownSeconds" type="number" min="0" max="3600" step="1" required defaultValue={rules.cooldownSeconds} />
      </label>
      <label>Bitirme süresi cezası (sn)
        <input name="penaltySeconds" type="number" min="0" max="3600" step="1" required defaultValue={rules.penaltySeconds} />
      </label>
      <button type="submit" className="secondary-button">{busy ? 'Kaydediliyor…' : 'Yardım ayarlarını kaydet'}</button>
      {saved && <p className="account-empty" role="status">Yardım ayarları kaydedildi.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </fieldset>
  </form>
}

function HintRulesSettings() {
  const [rules, setRules] = useState<Record<Game, DailyGameHintRules> | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void getAdminDailyGameHintRules().then((result) => {
      if (active) setRules(result)
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Yardım ayarları alınamadı.')
    })
    return () => { active = false }
  }, [])
  return <>
    <h3>Yardım ayarları</h3>
    <p className="account-empty">Değişiklikler sonraki yardımdan itibaren uygulanır. 0, bekleme veya ceza olmadığı anlamına gelir.</p>
    {error ? <p className="form-error" role="alert">{error}</p> : rules
      ? (['zip', 'sudoku'] as const).map((game) => <HintRulesEditor key={game} game={game} rules={rules[game]} />)
      : <p className="account-empty">Yardım ayarları yükleniyor…</p>}
  </>
}

export function AdminDailyGames() {
  const [review, setReview] = useState<AdminDailyGameReview | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [period, setPeriod] = useState('')
  const [nextPeriod, setNextPeriod] = useState('')
  const [reload, setReload] = useState(0)
  const [dirtyGames, setDirtyGames] = useState<Record<Game, boolean>>({ zip: false, sudoku: false })
  const [busyGames, setBusyGames] = useState<Record<Game, boolean>>({ zip: false, sudoku: false })
  const busy = Object.values(busyGames).some(Boolean)
  const mayDiscard = () => !Object.values(dirtyGames).some(Boolean) ||
    window.confirm('Kaydedilmemiş değişiklikler kaybolacak. Devam edilsin mi?')
  useEffect(() => {
    let active = true
    void getAdminDailyGames(period || undefined).then((result) => {
      if (!active) return
      setReview(result.review); setNextPeriod(result.nextPeriod)
      setLoaded(true); setError(null)
    }).catch((failure: unknown) => {
      if (active) { setLoaded(true); setError(failure instanceof Error ? failure.message : 'Günlük oyunlar alınamadı.') }
    })
    return () => { active = false }
  }, [period, reload])
  const dateValue = (value: string) => value ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : ''
  return <section className="admin-section admin-daily-tasks">
    <h2>Günlük oyun planlama</h2>
    <p className="account-empty">Bir yayın tarihi seçip oyunları önceden üret ve kaydet. Kaydedilen oyunlar o gün Türkiye saatiyle 12.00'de, onaylanmasa da yayınlanır.</p>
    <p className="account-empty">Sayı Örgüsü zorluğu her gün rastgele belirlenir; seçtiğin tarih için buradan farklı bir zorluk ayarlayabilirsin.</p>
    <label>Yayın tarihi
      <input type="date" value={dateValue(period || review?.period || '')} min={dateValue(nextPeriod)} disabled={busy}
        onChange={(event) => {
          if (!event.target.value) return
          if (event.target.value.replaceAll('-', '') === (period || review?.period) || !mayDiscard()) return
          setDirtyGames({ zip: false, sudoku: false })
          setReview(null); setLoaded(false); setError(null)
          setPeriod(event.target.value.replaceAll('-', ''))
        }} />
    </label>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!review && <p className="account-empty">{loaded ? 'Şu anda incelenecek bulmaca yok.' : 'Bulmacalar yükleniyor…'}</p>}
    {review && <>
      <p>Yayın tarihi: {dateValue(review.period)}</p>
      {(['zip', 'sudoku'] as const).map((game) => <DraftEditor key={`${review.period}-${game}-${review.games[game].revision}-${reload}`}
        game={game} draft={review.games[game]} period={review.period}
        onDirtyChange={(key, dirty) => setDirtyGames((current) => ({ ...current, [key]: dirty }))}
        onBusyChange={(key, value) => setBusyGames((current) => ({ ...current, [key]: value }))}
        onUpdated={(key, draft) => {
          setDirtyGames((current) => ({ ...current, [key]: false }))
          setReview((current) => current?.period === review.period ? ({ ...current, games: { ...current.games, [key]: draft } }) : current)
        }} />)}
    </>}
    <button type="button" className="secondary-button" disabled={busy} onClick={() => {
      if (!mayDiscard()) return
      setDirtyGames({ zip: false, sudoku: false })
      setReview(null); setLoaded(false); setError(null)
      setReload((value) => value + 1)
    }}>Listeyi yenile</button>
    <HintRulesSettings />
  </section>
}
