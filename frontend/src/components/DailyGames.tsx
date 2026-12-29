import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  AUTH_TOKEN_KEY, completeDailyGame, getDailyGames, getWallet, markDailyGamesSeen,
  requestDailyGameHint, resetDailyGameResults, startDailyGame,
  type DailyGameEntry, type DailyGameHintTiming, type DailyGamesOverview,
} from '../lib/api'
import {
  findMiniSudokuConflicts, findMiniSudokuHintCell, isCompleteMiniSudoku,
} from '../lib/dailySudoku'
import { formatDailyGameTime } from '../lib/dailyGameTime'

const gameLabels = {
  zip: { name: 'İz Rotası', icon: '⌁', detail: 'Tek çizgiyle tüm kareleri tamamla.' },
  sudoku: { name: 'Sayı Örgüsü', icon: '▦', detail: 'Her satır, sütun ve 2×3 kutuda 1–6.' },
} as const
const difficultyLabels = { easy: 'Kolay', medium: 'Orta', hard: 'Zor', custom: 'Özel' } as const

type PracticeSession = DailyGameHintTiming & {
  type: DailyGameEntry['type']
  startedAt: number
  elapsedMilliseconds: number | null
}

type ZipHint = { prefix: number[]; cells: number[] }
const initialHintTiming = { hintPenaltyMilliseconds: 0, hintAvailableAt: 0 }

function currentElapsed(startedAt: number, now: number, hintPenaltyMilliseconds: number) {
  return Math.max(0, now - startedAt) + hintPenaltyMilliseconds
}

export function DailyGames({ accountId, isMember, onSignIn }: {
  accountId: string | null
  isMember: boolean
  onSignIn: () => void
}) {
  const [overview, setOverview] = useState<DailyGamesOverview | null>(null)
  const [activeGame, setActiveGame] = useState<DailyGameEntry['type'] | null>(null)
  const [zipPath, setZipPath] = useState<number[]>([])
  const [zipHint, setZipHint] = useState<ZipHint | null>(null)
  const [sudokuValues, setSudokuValues] = useState<string[]>([])
  const [sudokuSelection, setSudokuSelection] = useState<number | null>(null)
  const [sudokuHistory, setSudokuHistory] = useState<string[][]>([])
  const [practice, setPractice] = useState<PracticeSession | null>(null)
  const [now, setNow] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState<DailyGameEntry['type'] | null>(null)
  const [adminSettingsOpen, setAdminSettingsOpen] = useState(false)
  const [resettingResults, setResettingResults] = useState(false)
  const [resetMessage, setResetMessage] = useState<string | null>(null)
  const displayedPeriod = useRef<string | null>(null)
  const leaderLimits = useRef({ zip: 5, sudoku: 5 })
  const requestSequence = useRef(0)
  const mounted = useRef(true)
  const seenPeriod = useRef<{ accountId: string; period: string; resetRevision: number } | null>(null)

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current
    const limits = { ...leaderLimits.current }
    const result = await getDailyGames(limits)
    if (mounted.current && sequence === requestSequence.current &&
        limits.zip === leaderLimits.current.zip && limits.sudoku === leaderLimits.current.sudoku) {
      if (displayedPeriod.current !== null && displayedPeriod.current !== result.period) {
        leaderLimits.current = { zip: 5, sudoku: 5 }
        result.games = result.games.map((game) => ({
          ...game,
          hasMoreLeaders: game.hasMoreLeaders || game.leaders.length > 5,
          leaders: game.leaders.slice(0, 5),
        }))
      }
      setOverview(result)
      setNow(Date.now())
    }
    return result
  }, [])

  useEffect(() => {
    let active = true
    mounted.current = true
    const load = () => refresh().then(async (result) => {
      if (active && isMember && accountId &&
          (seenPeriod.current?.accountId !== accountId || seenPeriod.current.period !== result.period ||
            seenPeriod.current.resetRevision !== result.resetRevision)) {
        await markDailyGamesSeen(result.period, result.resetRevision)
        if (!active) return
        seenPeriod.current = { accountId, period: result.period, resetRevision: result.resetRevision }
        window.dispatchEvent(new Event('togetherly:daily-games-seen'))
      }
      if (active) setError(null)
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Günlük oyunlar yüklenemedi.')
    })
    void load()
    const refreshTimer = window.setInterval(() => void load(), 15_000)
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => { active = false; mounted.current = false; window.clearInterval(refreshTimer); window.clearInterval(clockTimer) }
  }, [refresh, accountId, isMember])

  useEffect(() => {
    if (!overview) return
    if (displayedPeriod.current !== null && displayedPeriod.current !== overview.period) {
      setActiveGame(null)
      setZipPath([])
      setZipHint(null)
      setSudokuValues([])
      setSudokuHistory([])
      setPractice(null)
    }
    displayedPeriod.current = overview.period
  }, [overview])

  useEffect(() => {
    if (!overview || !activeGame) return
    const game = overview.games.find((entry) => entry.type === activeGame)
    if (!accountId) return
    const key = `togetherly:daily-game:${accountId}:${overview.period}:${activeGame}:${overview.resetRevision}`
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
      if (game?.startedAt === null) {
        await startDailyGame(type)
        const token = localStorage.getItem(AUTH_TOKEN_KEY)
        void getWallet().then(({ balance }) => {
          if (localStorage.getItem(AUTH_TOKEN_KEY) === token)
            window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance }))
        }).catch((failure: unknown) => console.error('Altın bakiyesi yenilenemedi.', failure))
      }
      const updated = await refresh()
      const entry = updated.games.find((game) => game.type === type)
      if (!entry) throw new Error('Günün oyunu bulunamadı.')
      const key = accountId
        ? `togetherly:daily-game:${accountId}:${updated.period}:${type}:${updated.resetRevision}`
        : null
      let saved: unknown = null
      const rawDraft = key ? localStorage.getItem(key) : null
      if (rawDraft) {
        try { saved = JSON.parse(rawDraft) as unknown }
        catch { if (key) localStorage.removeItem(key) }
      }
      if (type === 'zip') {
        const cellCount = entry.zipCheckpoints?.length ?? 0
        const validPath = Array.isArray(saved) && saved.every((cell) =>
          Number.isInteger(cell) && cell >= 0 && cell < cellCount)
        setZipPath(validPath ? saved as number[] : [])
      } else {
        const values = entry.sudokuPuzzle?.split('') ?? []
        if (Array.isArray(saved) && saved.length === 36 && saved.every((value) => typeof value === 'string' && /^[0-6]$/.test(value)))
          for (let index = 0; index < 36; index++)
            if (entry.sudokuPuzzle?.[index] === '0') values[index] = saved[index] as string
        setSudokuValues(values)
      }
      setSudokuHistory([])
      setSudokuSelection(null)
      setZipHint(null)
      setPractice(null)
      setActiveGame(type)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Oyun başlatılamadı.') }
    finally { setBusy(false) }
  }

  const finish = async (result: { zipPath?: number[]; sudokuSolution?: string }) => {
    if (!activeGame || !selected) return
    if (practice?.type === activeGame) {
      setBusy(true); setError(null)
      try {
        await completeDailyGame(activeGame, result)
        const endedAt = Date.now()
        setPractice((current) => current?.type === activeGame
          ? { ...current, elapsedMilliseconds: Math.max(1,
            currentElapsed(current.startedAt, endedAt, current.hintPenaltyMilliseconds)) }
          : current)
        setNow(endedAt)
      } catch (failure) { setError(failure instanceof Error ? failure.message : 'Çözüm doğrulanamadı.') }
      finally { setBusy(false) }
      return
    }
    setBusy(true); setError(null)
    try {
      await completeDailyGame(activeGame, result)
      await refresh()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Çözüm doğrulanamadı.') }
    finally { setBusy(false) }
  }

  const startPractice = () => {
    if (!overview?.canReplay || !selected || selected.elapsedMilliseconds === null) return
    const startedAt = Date.now()
    setPractice({ type: selected.type, startedAt, elapsedMilliseconds: null, ...initialHintTiming })
    setZipPath([])
    setZipHint(null)
    setSudokuValues(selected.type === 'sudoku' ? selected.sudokuPuzzle?.split('') ?? [] : [])
    setSudokuHistory([])
    setSudokuSelection(null)
    setNow(startedAt)
  }

  const takeHint = async () => {
    if (!overview || !selected || selected.startedAt === null || !isMember || busy) return
    const attempt = practice ?? selected
    if (attempt.elapsedMilliseconds !== null || Date.now() < attempt.hintAvailableAt) return
    const game = selected.type
    const puzzle = selected.sudokuPuzzle ?? ''
    const cell = game === 'sudoku' ? findMiniSudokuHintCell(puzzle, sudokuValues, sudokuSelection) : -1
    if (game === 'sudoku' && cell < 0) return

    setBusy(true)
    setError(null)
    try {
      const { sudokuDigit, zipCells, hintRules, ...timing } = await requestDailyGameHint(game, {
        startedAt: selected.startedAt, practice: practice !== null,
        ...(game === 'zip' ? { zipPath } : { sudokuCell: cell }),
      })
      ++requestSequence.current
      setOverview((current) => current && current.period === overview.period && current.resetRevision === overview.resetRevision
        ? {
          ...current,
          games: current.games.map((entry) => entry.type === game && entry.startedAt === selected.startedAt
            ? { ...entry, hintRules, ...(!practice ? timing : {}) } : entry),
        }
        : current)
      if (practice) {
        setPractice({
          ...practice,
          hintPenaltyMilliseconds: practice.hintPenaltyMilliseconds + timing.hintPenaltyMilliseconds,
          hintAvailableAt: timing.hintAvailableAt,
        })
      }
      setNow(Date.now())
      if (game === 'zip' && zipCells) {
        setZipHint({ prefix: zipPath, cells: zipCells })
      } else if (game === 'sudoku' && sudokuDigit) {
        const next = sudokuValues.map((value, index) => index === cell ? sudokuDigit : value)
        setSudokuSelection(cell)
        setSudokuHistory((current) => [...current, sudokuValues])
        setSudokuValues(next)
        if (isCompleteMiniSudoku(puzzle, next)) await finish({ sudokuSolution: next.join('') })
      } else {
        throw new Error('Yardım yanıtı doğrulanamadı.')
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Yardım alınamadı.')
    } finally {
      setBusy(false)
    }
  }

  const countdown = overview ? formatDailyGameTime(overview.resetAt - now) : '--:--:--'

  const loadMore = async (type: DailyGameEntry['type']) => {
    if (loadingMore) return
    setLoadingMore(type)
    setError(null)
    const previousLimit = leaderLimits.current[type]
    leaderLimits.current[type] = previousLimit + 5
    try { await refresh() }
    catch (failure) {
      if (leaderLimits.current[type] === previousLimit + 5)
        leaderLimits.current[type] = previousLimit
      setError(failure instanceof Error ? failure.message : 'Sıralama yüklenemedi.')
    } finally { setLoadingMore(null) }
  }

  const resetResults = async () => {
    if (!overview?.canReplay || resettingResults ||
        !window.confirm('Bugünün İz Rotası ve Sayı Örgüsü sonuçları ile devam eden denemeler silinecek. Bulmacalar korunacak. Devam edilsin mi?')) return
    setResettingResults(true)
    setError(null)
    setResetMessage(null)
    try {
      const result = await resetDailyGameResults()
      if (result.period === overview.period) {
        setOverview((current) => current && current.period === result.period ? {
          ...current,
          resetRevision: result.resetRevision,
          games: current.games.map((game) => ({
            ...game, startedAt: null, elapsedMilliseconds: null, rank: null,
            leaders: [], hasMoreLeaders: false, ...initialHintTiming,
          })),
        } : current)
      }
      setActiveGame(null)
      setZipPath([])
      setZipHint(null)
      setSudokuValues([])
      setSudokuHistory([])
      setSudokuSelection(null)
      setPractice(null)
      setResetMessage('Bugünün oyun sonuçları sıfırlandı. Oyuncular günlük oyunları yeniden oynayabilir.')
      window.dispatchEvent(new Event('togetherly:daily-games-reset'))
      void refresh().catch((failure: unknown) =>
        setError(failure instanceof Error
          ? `Sonuçlar sıfırlandı, ancak liste yenilenemedi: ${failure.message}`
          : 'Sonuçlar sıfırlandı, ancak liste yenilenemedi.'))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Günlük oyun sonuçları sıfırlanamadı.')
    } finally {
      setResettingResults(false)
    }
  }

  return <section className={`daily-games${activeGame ? ' playing' : ''}`}>
    <header className="daily-games-hero">
      <span className="daily-games-kicker">HER GÜN YENİ BİR YARIŞ ✨</span>
      <h1>Günlük oyunlar</h1>
      <p>Bulmacayı çöz, sürelerde zirveye çık.</p>
      <span className="daily-games-reset">◷ Yenilenmesine {countdown} · Her gün 12.00</span>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {overview?.canReplay && <>
      <div className="daily-games-admin-settings">
        <button type="button" aria-expanded={adminSettingsOpen}
          onClick={() => setAdminSettingsOpen((open) => !open)}>
          ⚙ Yönetici ayarları
        </button>
        {adminSettingsOpen && <div>
          <p>Bugünün oyun sonuçlarını ve devam eden denemeleri sıfırla. Bulmacalar değişmez.</p>
          <button type="button" className="daily-game-admin-reset" disabled={resettingResults}
            onClick={() => void resetResults()}>
            {resettingResults ? 'Sıfırlanıyor…' : 'Bugünün sonuçlarını sıfırla'}
          </button>
        </div>}
      </div>
      {resetMessage && <p className="daily-game-reset-message" role="status">{resetMessage}</p>}
    </>}
    {!overview ? <p className="account-empty">Günün oyunları yükleniyor…</p> : activeGame && selected ? (
      <DailyGameScreen
        game={selected}
        now={now}
        busy={busy}
        zipPath={zipPath}
        zipHint={zipHint}
        setZipPath={setZipPath}
        sudokuValues={sudokuValues}
        setSudokuValues={setSudokuValues}
        sudokuHistory={sudokuHistory}
        setSudokuHistory={setSudokuHistory}
        onHint={takeHint}
        sudokuSelection={sudokuSelection}
        setSudokuSelection={setSudokuSelection}
        practice={practice?.type === activeGame ? practice : null}
        canReplay={overview.canReplay && selected.elapsedMilliseconds !== null}
        onPractice={startPractice}
        onBack={() => { setActiveGame(null); setPractice(null); setError(null); void refresh().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : 'Sıralama alınamadı.')) }}
        onStart={() => void start(activeGame)}
        onFinish={finish}
        isMember={isMember}
        onSignIn={onSignIn}
        loadingMore={loadingMore !== null}
        onLoadMore={() => void loadMore(selected.type)}
      />
    ) : <>
      <div className="daily-games-section-heading">
        <div><h2>Bugünün oyunları</h2><p>Aynı günlük bulmaca, herkes için tek deneme</p></div>
        <span>{overview.period}</span>
      </div>
      <div className="daily-game-cards">
        {overview.games.map((game) => {
          const label = gameLabels[game.type]
          return <section className="daily-game-summary" key={game.type}>
            <button type="button" className={`daily-game-card daily-game-card-${game.type}`}
              data-audit-action={`daily-game-${game.type}`} onClick={() => void start(game.type)} disabled={busy}>
              <span className={`daily-game-icon ${game.type}`} aria-hidden="true">{label.icon}</span>
              <span className="daily-game-card-copy"><strong>{label.name}</strong>
                <small>{game.difficulty ? `${difficultyLabels[game.difficulty]} · ` : ''}{game.elapsedMilliseconds !== null
                  ? `Tamamlandı · ${formatDailyGameTime(game.elapsedMilliseconds)}`
                  : game.startedAt !== null ? 'Devam et · süren işliyor' : label.detail}</small>
                {isMember && game.streakDays > 0 && <span className="daily-game-streak">🔥 {game.streakDays} günlük seri</span>}
                {isMember && game.streakDays > 0 && game.elapsedMilliseconds === null &&
                  <small>Serini korumak için bugünün oyununu çöz.</small>}
              </span>
              <span className={game.elapsedMilliseconds !== null ? 'daily-game-card-result' : 'daily-game-card-arrow'}
                aria-hidden="true">{game.elapsedMilliseconds !== null ? 'Sonuçlar' : '›'}</span>
            </button>
            <Leaderboard game={game} unlocked={isMember && game.elapsedMilliseconds !== null} loading={loadingMore !== null}
              onLoadMore={() => void loadMore(game.type)} />
          </section>
        })}
      </div>
      <div className="daily-game-prize">
        <span aria-hidden="true">🏆</span>
        <div><strong>Oyuna katılana 1, birinciye ekstra 50 altın</strong>
          <p>Her iki günlük oyunda da ödül ayrı verilir. Eşit en iyi sürede tamamlayanların her biri katılım altınıyla toplam 51 altın alır; oda kartı ödülleri de devam eder.</p></div>
      </div>
      {!isMember && <p className="daily-games-signin">Sıralamaya girmek ve ödül kazanmak için üye hesabıyla oyna.
        <button type="button" className="link-button" onClick={onSignIn}>Giriş / Üye ol</button>
      </p>}
    </>}
  </section>
}

function Leaderboard({ game, unlocked, loading, onLoadMore }: {
  game: DailyGameEntry; unlocked: boolean; loading: boolean; onLoadMore: () => void
}) {
  const label = gameLabels[game.type]
  return <section className="daily-game-leaderboard" aria-label={`${label.name} sıralaması`}>
    <h3>🏆 {label.name} sıralaması</h3>
    {!unlocked ? <p className="account-empty">Sıralama kendi bulmacanı tamamlayınca açılır.</p> :
      game.leaders.length === 0 ? <p className="account-empty">Henüz tamamlayan yok.</p> : <>
        <div className="daily-game-leader-list" role="region" aria-label={`${label.name} sıralama listesi`} tabIndex={0}>
          {game.leaders.map((leader, index) => <div className="daily-game-leader-row" key={`${leader.displayName}-${index}`}>
            <span><b>{leader.rank <= 3 ? ['🥇', '🥈', '🥉'][leader.rank - 1] : leader.rank}</b>
              <span className="daily-game-leader-initial" aria-hidden="true">{leader.displayName.trim().charAt(0).toLocaleUpperCase('tr')}</span>
              <span>{leader.displayName}</span></span><time>{formatDailyGameTime(leader.elapsedMilliseconds)}</time>
          </div>)}
        </div>
        {game.hasMoreLeaders && <button type="button" className="daily-game-leader-more" disabled={loading}
          onClick={onLoadMore}>Daha fazla göster</button>}
      </>}
  </section>
}

function DailyGameScreen({
  game, now, busy, zipPath, zipHint, setZipPath, sudokuValues, setSudokuValues,
  sudokuHistory, setSudokuHistory, onHint,
  sudokuSelection, setSudokuSelection, practice,
  canReplay, onPractice, onBack, onStart, onFinish, isMember, onSignIn, loadingMore, onLoadMore,
}: {
  game: DailyGameEntry
  now: number
  busy: boolean
  zipPath: number[]
  zipHint: ZipHint | null
  setZipPath: (path: number[] | ((current: number[]) => number[])) => void
  sudokuValues: string[]
  setSudokuValues: (values: string[] | ((current: string[]) => string[])) => void
  sudokuHistory: string[][]
  setSudokuHistory: (history: string[][] | ((current: string[][]) => string[][])) => void
  onHint: () => Promise<void>
  sudokuSelection: number | null
  setSudokuSelection: (cell: number | null) => void
  practice: PracticeSession | null
  canReplay: boolean
  onPractice: () => void
  onBack: () => void
  onStart: () => void
  onFinish: (result: { zipPath?: number[]; sudokuSolution?: string }) => Promise<void>
  isMember: boolean
  onSignIn: () => void
  loadingMore: boolean
  onLoadMore: () => void
}) {
  const label = gameLabels[game.type]
  const attempt = practice ?? game
  const startedAt = attempt.startedAt
  const started = startedAt !== null
  const completed = attempt.elapsedMilliseconds !== null
  const penalty = attempt.hintPenaltyMilliseconds ?? 0
  const elapsed = attempt.elapsedMilliseconds ?? (started ? currentElapsed(startedAt, now, penalty) : 0)
  const hintSecondsRemaining = Math.max(0, Math.ceil(((attempt.hintAvailableAt ?? 0) - now) / 1000))
  const hintRules = game.hintRules
  const zipPathRef = useRef(zipPath)
  const zipPointerId = useRef<number | null>(null)
  useEffect(() => { zipPathRef.current = zipPath }, [zipPath])
  const clues = useMemo(() => new Map((game.zipCheckpoints ?? []).flatMap((value, cell) =>
    value > 0 ? [[cell, value] as const] : [])), [game.zipCheckpoints])
  const finalClue = Math.max(0, ...clues.values())
  const zipCellCount = game.zipCheckpoints?.length ?? 0
  const zipSize = Math.sqrt(zipCellCount)
  const zipHintCells = zipHint && zipPath.length >= zipHint.prefix.length &&
    zipPath.every((cell, index) => cell === (index < zipHint.prefix.length
      ? zipHint.prefix[index] : zipHint.cells[index - zipHint.prefix.length]))
    ? zipHint.cells : []
  const zipPoint = (cell: number) => [(cell % zipSize + 0.5) * 100, (Math.floor(cell / zipSize) + 0.5) * 100]

  const selectZipCell = (cell: number) => {
    if (busy || completed || !started) return
    const current = zipPathRef.current
    let next = current
    if (current.length === 0) {
      if (clues.get(cell) !== 1) return
      next = [cell]
    } else if (current.at(-1) === cell) {
      return
    } else if (current.includes(cell)) {
      next = current.slice(0, current.indexOf(cell) + 1)
    } else {
      const previous = current[current.length - 1]
      if (Math.abs(Math.floor(previous / zipSize) - Math.floor(cell / zipSize)) +
          Math.abs(previous % zipSize - cell % zipSize) !== 1) return
      const lastClue = Math.max(0, ...current.map((visitedCell) => clues.get(visitedCell) ?? 0))
      const clue = clues.get(cell)
      if (clue !== undefined && clue !== lastClue + 1) return
      next = [...current, cell]
    }

    zipPathRef.current = next
    setZipPath(next)
    if (next.length === zipCellCount && clues.get(next.at(-1)!) === finalClue)
      void onFinish({ zipPath: next })
  }

  const beginZipDrawing = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (busy || completed || !started || !isMember ||
        (event.pointerType === 'mouse' && event.button !== 0)) return
    const target = event.target
    if (!(target instanceof Element)) return
    const cell = target.closest<HTMLElement>('[data-zip-cell]')
    if (!cell) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    zipPointerId.current = event.pointerId
    selectZipCell(Number(cell.dataset.zipCell))
  }

  const continueZipDrawing = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (zipPointerId.current !== event.pointerId) return
    const target = document.elementFromPoint(event.clientX, event.clientY)
    const cell = target?.closest<HTMLElement>('[data-zip-cell]')
    if (!cell || !event.currentTarget.contains(cell)) return
    selectZipCell(Number(cell.dataset.zipCell))
  }

  const endZipDrawing = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (zipPointerId.current === event.pointerId) zipPointerId.current = null
  }

  const undoZipStep = () => {
    const next = zipPathRef.current.slice(0, -1)
    zipPathRef.current = next
    setZipPath(next)
  }

  const chooseNumber = (digit: string) => {
    if (sudokuSelection === null || game.sudokuPuzzle?.[sudokuSelection] !== '0' || completed || busy ||
        sudokuValues[sudokuSelection] === digit) return
    const next = sudokuValues.map((value, index) => index === sudokuSelection ? digit : value)
    setSudokuHistory((current) => [...current, sudokuValues])
    setSudokuValues(next)
    if (digit !== '0' && isCompleteMiniSudoku(game.sudokuPuzzle ?? '', next))
      void onFinish({ sudokuSolution: next.join('') })
  }

  const undoSudoku = () => {
    const previous = sudokuHistory.at(-1)
    if (!previous || completed || busy) return
    setSudokuValues(previous)
    setSudokuHistory((current) => current.slice(0, -1))
  }

  return <div className="daily-game-screen">
    <button className="daily-game-back" type="button" data-audit-action="daily-game-back" disabled={busy} onClick={onBack}>‹ Oyunlara dön</button>
    <header className="daily-game-screen-heading">
      <div><span className="daily-games-kicker">BUGÜNÜN BULMACASI</span><h2>{label.name}</h2>
        <p>{game.difficulty ? `${difficultyLabels[game.difficulty]} seviye · ` : ''}
          {game.type === 'zip' ? '1’den başlayarak sürükle; tüm karelerden geçip son sayıda bitir.' : label.detail}</p></div>
      {started && <div className="daily-game-timer">
        <span>{completed ? 'Bitirme süresi' : 'Toplam süre'}</span>
        <time>{formatDailyGameTime(elapsed)}</time>
        <strong role="status">
          {penalty > 0 ? `+${penalty / 1000} sn yardım dahil` : ''}
        </strong>
      </div>}
    </header>
    {!started ? <div className="daily-game-start-card">
      <p>Bu günlük bulmacada tek denemen var. Süre, başlattığın anda başlar.</p>
      {isMember
        ? <button type="button" className="primary-button" disabled={busy} onClick={onStart}>{busy ? 'Başlatılıyor…' : 'Oyuna başla'}</button>
        : <button type="button" className="primary-button" onClick={onSignIn}>Üye girişi yap</button>}
    </div> : <>
      {!completed && !isMember && <p className="form-error" role="alert">Bu deneme üye hesabına bağlı değil; üye hesabıyla giriş yap.</p>}
      {game.type === 'zip' ? (
        <div className="daily-zip-board" role="grid" aria-label="İz Rotası bulmacası"
          style={{ gridTemplateColumns: `repeat(${zipSize}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${zipSize}, minmax(0, 1fr))` }}
          onPointerDown={beginZipDrawing} onPointerMove={continueZipDrawing}
          onPointerUp={endZipDrawing} onPointerCancel={endZipDrawing}>
          <svg className="daily-zip-path" viewBox={`0 0 ${zipSize * 100} ${zipSize * 100}`} aria-hidden="true" focusable="false">
            <defs><linearGradient id="daily-zip-gradient" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#9850cc" /><stop offset="100%" stopColor="#ed607a" />
            </linearGradient></defs>
            {zipPath.length === 1 && <circle cx={zipPoint(zipPath[0])[0]} cy={zipPoint(zipPath[0])[1]}
              r="42" fill="url(#daily-zip-gradient)" />}
            {zipPath.length > 1 && <polyline points={zipPath.map((cell) => zipPoint(cell).join(',')).join(' ')} />}
          </svg>
          {(game.zipCheckpoints ?? []).map((clue, cell) => {
            const position = zipPath.indexOf(cell)
            const hintStep = position < 0 ? zipHintCells.indexOf(cell) + 1 : 0
            const cellLabel = clue ? `${clue} numaralı kare` : `Kare ${cell + 1}`
            return <button type="button" role="gridcell" key={cell}
              data-zip-cell={cell}
              aria-label={`${cellLabel}${position >= 0 ? ', seçildi' : ''}${hintStep ? `, yardım adımı ${hintStep}` : ''}`}
              className={`daily-zip-cell${position >= 0 ? ' selected' : ''}`}
              disabled={completed || busy || !isMember}
              onClick={() => selectZipCell(cell)}>
              {clue > 0 ? <span className="daily-zip-clue">{clue}</span> : null}
              {hintStep > 0 && <span className="daily-zip-hint-step" aria-hidden="true">{hintStep}</span>}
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
        {['1', '2', '3'].map((digit) =>
          <button type="button" key={digit} disabled={busy || !isMember} onClick={() => chooseNumber(digit)}>{digit}</button>)}
        <button type="button" className="daily-sudoku-erase" aria-label="Seçili kareyi sil"
          disabled={busy || !isMember || sudokuSelection === null}
          onClick={() => chooseNumber('0')}>×<small>Sil</small></button>
        {['4', '5', '6'].map((digit) =>
          <button type="button" key={digit} disabled={busy || !isMember} onClick={() => chooseNumber(digit)}>{digit}</button>)}
        <button type="button" className="daily-sudoku-undo" aria-label="Son hamleyi geri al"
          disabled={busy || !isMember || sudokuHistory.length === 0} onClick={undoSudoku}>↶<small>Geri al</small></button>
      </div>}
      {completed ? <div className="daily-game-result" role="status">
        <strong>{practice ? 'Pratik tamamlandı' : 'Bulmaca tamamlandı'} · {formatDailyGameTime(elapsed)}</strong>
        {!practice && isMember && game.streakDays > 0 && <strong className="daily-game-streak">🔥 {game.streakDays} günlük seri</strong>}
        <span>{practice
          ? 'Admin pratik denemeleri resmi sıralamayı ve ödülü değiştirmez.'
          : game.rank === 1 ? 'Günün en iyi süresi! Kart ödülün 12.00’de dağıtılacak.' : `Günlük sıralamadaki yerin: ${game.rank ?? '—'}`}</span>
        {canReplay && <button type="button" className="daily-game-replay" data-audit-action="daily-game-replay" onClick={onPractice}>↻ Tekrar oyna</button>}
      </div> : <>
        <div className="daily-game-progress">
          {game.type === 'zip'
            ? <span>İlerleme <strong>{zipPath.length} / {zipCellCount} kare</strong></span>
            : <span>Dolu kare <strong>{sudokuValues.filter((value) => value !== '0').length} / 36</strong></span>}
          {game.type === 'zip' && <button type="button" data-audit-action="daily-game-undo" disabled={busy || zipPath.length === 0}
            onClick={undoZipStep}>↶ Geri al</button>}
          {hintRules && <div className="daily-game-help">
            <button type="button" data-audit-action="daily-game-hint" aria-describedby="daily-game-hint-rule"
              disabled={busy || !isMember || hintSecondsRemaining > 0 ||
                (game.type === 'zip' ? zipPath.length >= zipCellCount :
                  findMiniSudokuHintCell(game.sudokuPuzzle ?? '', sudokuValues, sudokuSelection) < 0)}
              onClick={() => void onHint()}>
              {hintSecondsRemaining > 0 ? `Yardım al (${hintSecondsRemaining} sn)` : '💡 Yardım al'}
            </button>
            <strong id="daily-game-hint-rule">
              {hintRules.penaltySeconds > 0 ? `Bitirme süresine +${hintRules.penaltySeconds} sn` : 'Süre cezası yok'}
              {' · '}{hintRules.cooldownSeconds > 0 ? `${hintRules.cooldownSeconds} sn bekleme` : 'Bekleme yok'}
            </strong>
          </div>}
        </div>
        {game.type === 'zip' && hintRules && <p className="daily-game-note">Yardım, rotadaki sonraki üç kareyi sırasıyla gösterir.</p>}
        {game.type === 'sudoku' && <>
          <p className="daily-game-note">Yardım seçili boş kareyi, seçim yoksa ilk boş kareyi doldurur.</p>
          <p className="daily-game-note">Doğru çözüm tamamlanınca otomatik gönderilir · Günde bir deneme</p>
        </>}
      </>}
    </>}
    {(practice ? practice.elapsedMilliseconds !== null : game.elapsedMilliseconds !== null) &&
      <Leaderboard game={game} unlocked={isMember && game.elapsedMilliseconds !== null}
        loading={loadingMore} onLoadMore={onLoadMore} />}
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
  const board = Array.from({ length: 36 }, (_, cell) => values[cell] ?? puzzle[cell] ?? '0')
  const conflicts = findMiniSudokuConflicts(board)

  return <>
    <div className="daily-sudoku-board" role="grid" aria-label="Sayı Örgüsü bulmacası" onKeyDown={(event) => {
      if (/^[1-6]$/.test(event.key)) { event.preventDefault(); onNumber(event.key) }
      else if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); onNumber('0') }
    }}>
      {Array.from({ length: 36 }, (_, cell) => {
        const value = board[cell]
        const given = puzzle[cell] !== '0'
        const row = Math.floor(cell / 6)
        const column = cell % 6
        const selectedRow = selection === null ? -1 : Math.floor(selection / 6)
        const selectedColumn = selection === null ? -1 : selection % 6
        const related = selection !== null && cell !== selection &&
          (row === selectedRow || column === selectedColumn ||
            (Math.floor(row / 2) === Math.floor(selectedRow / 2) &&
              Math.floor(column / 3) === Math.floor(selectedColumn / 3)))
        const sameNumber = selection !== null && cell !== selection &&
          value !== '0' && value === board[selection]
        const conflict = conflicts.has(cell)
        return <button type="button" role="gridcell" key={cell}
          aria-label={`Satır ${row + 1}, sütun ${column + 1}${value !== '0' ? `, ${value}` : ', boş'}${given ? ', başlangıç rakamı' : ''}${conflict ? ', çakışma var' : ''}`}
          aria-selected={selection === cell}
          className={`daily-sudoku-cell${given ? ' given' : ''}${selection === cell ? ' selected' : ''}${related ? ' related' : ''}${sameNumber ? ' same-number' : ''}${conflict ? ' conflict' : ''}${column % 3 === 2 && column !== 5 ? ' box-right' : ''}${row % 2 === 1 && row !== 5 ? ' box-bottom' : ''}`}
          disabled={disabled || given}
          onClick={() => onSelect(cell)}>
          {value === '0' ? '' : value}
        </button>
      })}
    </div>
    <div className="daily-sudoku-legend" aria-label="Renk açıklaması">
      <span><i className="given" aria-hidden="true">1</i> Başlangıç</span>
      <span><i className="selected" aria-hidden="true">1</i> Seçili</span>
      <span><i className="same-number" aria-hidden="true">1</i> Aynı rakam</span>
      <span><i className="related" aria-hidden="true"></i> Aynı alan</span>
      <span><i className="conflict" aria-hidden="true">!</i> Çakışma</span>
    </div>
  </>
}
