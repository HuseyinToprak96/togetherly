import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  completeDailyGame, getDailyGames, startDailyGame,
  type DailyGameEntry, type DailyGamesOverview,
} from '../lib/api'
import { formatDailyGameTime } from '../lib/dailyGameTime'

const gameLabels = {
  zip: { name: 'Zip', icon: '⌁', detail: 'Tek çizgiyle tüm kareleri tamamla.' },
  sudoku: { name: 'Sudoku', icon: '▦', detail: 'Her satır, sütun ve 3×3 kutuda 1–9.' },
} as const

function currentElapsed(game: DailyGameEntry, now: number) {
  return game.elapsedMilliseconds ?? (game.startedAt === null ? 0 : now - game.startedAt)
}

export function DailyGames({ accountId, isMember, onSignIn }: {
  accountId: string | null
  isMember: boolean
  onSignIn: () => void
}) {
  const [overview, setOverview] = useState<DailyGamesOverview | null>(null)
  const [activeGame, setActiveGame] = useState<DailyGameEntry['type'] | null>(null)
  const [zipPath, setZipPath] = useState<number[]>([])
  const [sudokuValues, setSudokuValues] = useState<string[]>([])
  const [sudokuSelection, setSudokuSelection] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const displayedPeriod = useRef<string | null>(null)

  const refresh = useCallback(async () => {
    const result = await getDailyGames()
    setOverview(result)
    setNow(Date.now())
    return result
  }, [])

  useEffect(() => {
    let active = true
    const load = () => getDailyGames().then((result) => {
      if (active) { setOverview(result); setNow(Date.now()); setError(null) }
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Günlük oyunlar yüklenemedi.')
    })
    void load()
    const refreshTimer = window.setInterval(() => void load(), 15_000)
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => { active = false; window.clearInterval(refreshTimer); window.clearInterval(clockTimer) }
  }, [])

  useEffect(() => {
    if (!overview) return
    if (displayedPeriod.current !== null && displayedPeriod.current !== overview.period) {
      setActiveGame(null)
      setZipPath([])
      setSudokuValues([])
    }
    displayedPeriod.current = overview.period
  }, [overview])

  useEffect(() => {
    if (!overview || !activeGame) return
    const game = overview.games.find((entry) => entry.type === activeGame)
    if (!accountId) return
    const key = `togetherly:daily-game:${accountId}:${overview.period}:${activeGame}`
    if (!game?.startedAt || game.elapsedMilliseconds !== null) {
      localStorage.removeItem(key)
      return
    }
    const draft = activeGame === 'zip' ? zipPath : sudokuValues
    localStorage.setItem(key, JSON.stringify(draft))
  }, [accountId, activeGame, overview, sudokuValues, zipPath])

  const selected = overview?.games.find((game) => game.type === activeGame) ?? null
  const start = async (type: DailyGameEntry['type']) => {
    setBusy(true); setError(null)
    try {
      const current = await refresh()
      const game = current.games.find((entry) => entry.type === type)
      if (!game) throw new Error('Günün oyunu bulunamadı.')
      if (game?.startedAt === null) await startDailyGame(type)
      const updated = await refresh()
      const entry = updated.games.find((game) => game.type === type)
      if (!entry) throw new Error('Günün oyunu bulunamadı.')
      const key = accountId ? `togetherly:daily-game:${accountId}:${updated.period}:${type}` : null
      let saved: unknown = null
      const rawDraft = key ? localStorage.getItem(key) : null
      if (rawDraft) {
        try { saved = JSON.parse(rawDraft) as unknown }
        catch { if (key) localStorage.removeItem(key) }
      }
      if (type === 'zip') {
        const validPath = Array.isArray(saved) && saved.every((cell) =>
          Number.isInteger(cell) && cell >= 0 && cell < 25)
        setZipPath(validPath ? saved as number[] : [])
      } else {
        const values = entry.sudokuPuzzle?.split('') ?? []
        if (Array.isArray(saved) && saved.length === 81 && saved.every((value) => typeof value === 'string' && /^[0-9]$/.test(value)))
          for (let index = 0; index < 81; index++)
            if (entry.sudokuPuzzle?.[index] === '0') values[index] = saved[index] as string
        setSudokuValues(values)
      }
      setSudokuSelection(null)
      setActiveGame(type)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Oyun başlatılamadı.') }
    finally { setBusy(false) }
  }

  const finish = async (result: { zipPath?: number[]; sudokuSolution?: string }) => {
    if (!activeGame || !selected) return
    setBusy(true); setError(null)
    try {
      await completeDailyGame(activeGame, result)
      await refresh()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Çözüm doğrulanamadı.') }
    finally { setBusy(false) }
  }

  const countdown = overview ? formatDailyGameTime(overview.resetAt - now) : '--:--:--'

  return <section className="daily-games">
    <header className="daily-games-hero">
      <span className="daily-games-kicker">HER GÜN YENİ BİR YARIŞ ✨</span>
      <h1>Günlük oyunlar</h1>
      <p>Bulmacayı çöz, sürelerde zirveye çık.</p>
      <span className="daily-games-reset">◷ Yenilenmesine {countdown} · Her gün 12.00</span>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!overview ? <p className="account-empty">Günün oyunları yükleniyor…</p> : activeGame && selected ? (
      <DailyGameScreen
        game={selected}
        now={now}
        busy={busy}
        zipPath={zipPath}
        setZipPath={setZipPath}
        sudokuValues={sudokuValues}
        setSudokuValues={setSudokuValues}
        sudokuSelection={sudokuSelection}
        setSudokuSelection={setSudokuSelection}
        onBack={() => { setActiveGame(null); setError(null); void refresh().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : 'Sıralama alınamadı.')) }}
        onStart={() => void start(activeGame)}
        onFinish={finish}
        isMember={isMember}
        onSignIn={onSignIn}
      />
    ) : <>
      <div className="daily-games-section-heading">
        <div><h2>Bugünün oyunları</h2><p>Aynı günlük bulmaca, herkes için tek deneme</p></div>
        <span>{overview.period}</span>
      </div>
      <div className="daily-game-cards">
        {overview.games.map((game) => {
          const label = gameLabels[game.type]
          return <button type="button" className="daily-game-card" key={game.type} onClick={() => void start(game.type)} disabled={busy}>
            <span className={`daily-game-icon ${game.type}`} aria-hidden="true">{label.icon}</span>
            <span className="daily-game-card-copy"><strong>{label.name}</strong>
              <small>{game.elapsedMilliseconds !== null
                ? `Tamamlandı · ${formatDailyGameTime(game.elapsedMilliseconds)}`
                : game.startedAt !== null ? 'Devam et · süren işliyor' : label.detail}</small>
            </span>
            <span className="daily-game-card-arrow" aria-hidden="true">›</span>
          </button>
        })}
      </div>
      <div className="daily-game-prize">
        <span aria-hidden="true">🎟️</span>
        <div><strong>Her oyunun birincisine oda kartı</strong>
          <p>Eşit en iyi sürede bitirenler kartı paylaşır. Günlük kartın varsa ödüller kalıcı; iki oyunda da birinciysen günlük kartın yoksa 1 günlük + 1 kalıcı kart kazanırsın.</p></div>
      </div>
      <div className="daily-games-leaderboards">
        {overview.games.map((game) => <Leaderboard key={game.type} game={game}
          unlocked={isMember && game.elapsedMilliseconds !== null} />)}
      </div>
      {!isMember && <p className="daily-games-signin">Sıralamaya girmek ve ödül kazanmak için üye hesabıyla oyna.
        <button type="button" className="link-button" onClick={onSignIn}>Giriş / Üye ol</button>
      </p>}
    </>}
  </section>
}

function Leaderboard({ game, unlocked }: { game: DailyGameEntry; unlocked: boolean }) {
  const label = gameLabels[game.type]
  return <section className="daily-game-leaderboard" aria-label={`${label.name} sıralaması`}>
    <h3>🏆 {label.name} sıralaması</h3>
    {!unlocked ? <p className="account-empty">Sıralama kendi bulmacanı tamamlayınca açılır.</p> :
      game.leaders.length === 0 ? <p className="account-empty">Henüz tamamlayan yok.</p> : game.leaders.map((leader, index) =>
      <div className="daily-game-leader-row" key={`${leader.displayName}-${index}`}>
        <span><b>{leader.rank}</b>{leader.displayName}</span><time>{formatDailyGameTime(leader.elapsedMilliseconds)}</time>
      </div>)}
  </section>
}

function DailyGameScreen({
  game, now, busy, zipPath, setZipPath, sudokuValues, setSudokuValues,
  sudokuSelection, setSudokuSelection, onBack, onStart, onFinish, isMember, onSignIn,
}: {
  game: DailyGameEntry
  now: number
  busy: boolean
  zipPath: number[]
  setZipPath: (path: number[] | ((current: number[]) => number[])) => void
  sudokuValues: string[]
  setSudokuValues: (values: string[] | ((current: string[]) => string[])) => void
  sudokuSelection: number | null
  setSudokuSelection: (cell: number | null) => void
  onBack: () => void
  onStart: () => void
  onFinish: (result: { zipPath?: number[]; sudokuSolution?: string }) => Promise<void>
  isMember: boolean
  onSignIn: () => void
}) {
  const label = gameLabels[game.type]
  const started = game.startedAt !== null
  const completed = game.elapsedMilliseconds !== null
  const elapsed = currentElapsed(game, now)
  const clues = useMemo(() => new Map((game.zipCheckpoints ?? []).flatMap((value, cell) =>
    value > 0 ? [[cell, value] as const] : [])), [game.zipCheckpoints])

  const selectZipCell = (cell: number) => {
    if (busy || completed || !started) return
    setZipPath((current) => {
      if (current.length === 0) return clues.get(cell) === 1 ? [cell] : current
      if (current.at(-1) === cell) return current.slice(0, -1)
      if (current.includes(cell)) return current.slice(0, current.indexOf(cell) + 1)
      const previous = current[current.length - 1]
      if (Math.abs(Math.floor(previous / 5) - Math.floor(cell / 5)) +
          Math.abs(previous % 5 - cell % 5) !== 1) return current
      return [...current, cell]
    })
  }

  const chooseNumber = (digit: string) => {
    if (sudokuSelection === null || game.sudokuPuzzle?.[sudokuSelection] !== '0' || completed || busy) return
    setSudokuValues((current) => current.map((value, index) => index === sudokuSelection ? digit : value))
  }

  return <div className="daily-game-screen">
    <button className="daily-game-back" type="button" onClick={onBack}>‹ Oyunlara dön</button>
    <header className="daily-game-screen-heading">
      <div><span className="daily-games-kicker">BUGÜNÜN BULMACASI</span><h2>{label.name}</h2>
        <p>{game.type === 'zip' ? 'Sayıları sırayla birleştir; her kareden bir kez geç.' : label.detail}</p></div>
      {started && <time className="daily-game-timer">{formatDailyGameTime(elapsed)}</time>}
    </header>
    {!started ? <div className="daily-game-start-card">
      <p>Bu günlük bulmacada tek denemen var. Süre, başlattığın anda başlar.</p>
      {isMember
        ? <button type="button" className="primary-button" disabled={busy} onClick={onStart}>{busy ? 'Başlatılıyor…' : 'Oyuna başla'}</button>
        : <button type="button" className="primary-button" onClick={onSignIn}>Üye girişi yap</button>}
    </div> : <>
      {!completed && !isMember && <p className="form-error" role="alert">Bu deneme üye hesabına bağlı değil; üye hesabıyla giriş yap.</p>}
      {game.type === 'zip' ? (
        <div className="daily-zip-board" role="grid" aria-label="Zip bulmacası">
          {(game.zipCheckpoints ?? []).map((clue, cell) => {
            const position = zipPath.indexOf(cell)
            return <button type="button" role="gridcell" key={cell}
              aria-label={clue ? `${clue} numaralı kare${position >= 0 ? ', seçildi' : ''}` : `Kare ${cell + 1}${position >= 0 ? ', seçildi' : ''}`}
              className={`daily-zip-cell${position >= 0 ? ' selected' : ''}`}
              disabled={completed || busy || !isMember}
              onClick={() => selectZipCell(cell)}>
              {clue > 0 ? <span className="daily-zip-clue">{clue}</span> : position >= 0 ? <span className="daily-zip-step">{position + 1}</span> : null}
            </button>
          })}
        </div>
      ) : <SudokuBoard
        puzzle={game.sudokuPuzzle ?? ''}
        values={sudokuValues}
        selection={sudokuSelection}
        onSelect={setSudokuSelection}
        onNumber={chooseNumber}
        disabled={completed || busy || !isMember}
      />}
      {game.type === 'sudoku' && !completed && <div className="daily-sudoku-keypad" aria-label="Rakam seç">
        {Array.from({ length: 9 }, (_, index) => String(index + 1)).map((digit) =>
          <button type="button" key={digit} disabled={busy || !isMember} onClick={() => chooseNumber(digit)}>{digit}</button>)}
        <button type="button" className="daily-sudoku-erase" aria-label="Seçili kareyi sil"
          disabled={busy || !isMember || sudokuSelection === null}
          onClick={() => setSudokuValues((current) => current.map((value, index) => index === sudokuSelection ? '0' : value))}>⌫</button>
      </div>}
      {completed ? <div className="daily-game-result" role="status">
        <strong>Bulmaca tamamlandı · {formatDailyGameTime(game.elapsedMilliseconds!)}</strong>
        <span>{game.rank === 1 ? 'Günün en iyi süresi! Kart ödülün 12.00’de dağıtılacak.' : `Günlük sıralamadaki yerin: ${game.rank ?? '—'}`}</span>
      </div> : <>
        <div className="daily-game-progress">
          {game.type === 'zip'
            ? <span>İlerleme <strong>{zipPath.length} / 25 kare</strong></span>
            : <span>Dolu kare <strong>{sudokuValues.filter((value) => value !== '0').length} / 81</strong></span>}
          {game.type === 'zip' && <button type="button" disabled={busy || zipPath.length === 0}
            onClick={() => setZipPath((current) => current.slice(0, -1))}>↶ Geri al</button>}
        </div>
        <button type="button" className="primary-button daily-game-submit" disabled={busy || !isMember ||
          (game.type === 'zip' ? zipPath.length !== 25 : sudokuValues.some((value) => value === '0'))}
          onClick={() => void onFinish(game.type === 'zip'
            ? { zipPath }
            : { sudokuSolution: sudokuValues.join('') })}>
          {busy ? 'Kontrol ediliyor…' : 'Bulmacayı tamamla'}
        </button>
        <p className="daily-game-note">Günde bir deneme · Süren sunucuda kaydediliyor</p>
      </>}
    </>}
    <Leaderboard game={game} unlocked={isMember && completed} />
  </div>
}

function SudokuBoard({
  puzzle, values, selection, onSelect, onNumber, disabled,
}: {
  puzzle: string
  values: string[]
  selection: number | null
  onSelect: (cell: number | null) => void
  onNumber: (digit: string) => void
  disabled: boolean
}) {
  return <div className="daily-sudoku-board" role="grid" aria-label="Sudoku bulmacası" onKeyDown={(event) => {
    if (/^[1-9]$/.test(event.key)) { event.preventDefault(); onNumber(event.key) }
    else if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); onNumber('0') }
  }}>
    {Array.from({ length: 81 }, (_, cell) => {
      const value = values[cell] ?? puzzle[cell] ?? '0'
      const given = puzzle[cell] !== '0'
      const row = Math.floor(cell / 9)
      const column = cell % 9
      return <button type="button" role="gridcell" key={cell}
        aria-label={`Satır ${row + 1}, sütun ${column + 1}${value !== '0' ? `, ${value}` : ', boş'}${given ? ', başlangıç rakamı' : ''}`}
        aria-selected={selection === cell}
        className={`daily-sudoku-cell${given ? ' given' : ''}${selection === cell ? ' selected' : ''}${column % 3 === 2 && column !== 8 ? ' box-right' : ''}${row % 3 === 2 && row !== 8 ? ' box-bottom' : ''}`}
        disabled={disabled || given}
        onClick={() => onSelect(cell)}>
        {value === '0' ? '' : value}
      </button>
    })}
  </div>
}
