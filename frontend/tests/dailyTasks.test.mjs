import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('admin daily tasks are shown in their own section, not in social settings', async () => {
  const panel = await readFile(new URL('../src/components/AdminPanel.tsx', import.meta.url), 'utf8')
  const social = await readFile(new URL('../src/components/AdminSocialFeatures.tsx', import.meta.url), 'utf8')
  assert.match(panel, /section === 'daily-tasks' && <AdminDailyTasks \/>/)
  assert.doesNotMatch(social, /<AdminDailyTasks/)
})

test('daily task loading is one-shot and failures stay inside the task panel', async () => {
  const source = await readFile(new URL('../src/components/DailyTasks.tsx', import.meta.url), 'utf8')
  assert.match(source, /Günlük görevler geçici olarak yüklenemedi/)
  assert.doesNotMatch(source, /setInterval/)
  assert.match(source, /setOverview\(result\)[\s\S]*markDailyTasksSeen/)
})

test('daily tasks support parallel completion and ordered held rewards', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { DailyTaskList } = await server.ssrLoadModule('/src/components/DailyTasks.tsx')
    const definitions = [
      { type: 'public-room', target: 3600, reward: 'gold', rewardAmount: 1 },
      { type: 'music-room', target: 900, reward: 'gold', rewardAmount: 2 },
      { type: 'friend-call', target: 3, reward: 'gold', rewardAmount: 3, callMinutes: 5 },
      { type: 'pair-okey101', target: 1, reward: 'gold', rewardAmount: 4 },
    ]
    const html = renderToStaticMarkup(React.createElement(DailyTaskList, {
      overview: {
        definitions,
        progress: {
          completed: 1, current: 450, pairMatchRights: 2, gold: 1,
          taskCurrents: [3600, 450, 0, 1],
          taskCompleted: [true, false, false, true],
          taskRewardClaimed: [true, false, false, false],
        },
      },
    }))
    assert.match(html, /is-complete[\s\S]*?✅[\s\S]*?aria-valuenow="100"/)
    assert.match(html, /is-active[\s\S]*?aria-valuenow="50"/)
    assert.match(html, /is-locked[\s\S]*?🔒[\s\S]*?Önceki görev tamamlanınca açılır/)
    assert.match(html, /is-held/)
    assert.match(html, /Görev tamamlandı · ödül sırası bekleniyor/)
    assert.match(html, /Her biriyle en az 5 dakika görüş/)
    assert.match(html, /Ücretsiz eşleştirme hakkın: 2/)
    assert.match(html, /\+1 altın/)
    assert.match(html, /\+2 altın/)
    assert.match(html, /daily-task-reward"><span aria-hidden="true">🪙<\/span> \+1 altın/)
  } finally {
    await server.close()
  }
})

test('gold history is available from the profile ellipsis menu', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  assert.match(source, /<ActionMenu label="Profil işlemleri">[\s\S]*?<ActionIcon name="gold" \/><span>Altın geçmişi<\/span>/)
  assert.doesNotMatch(source, /id="account-gold-history-tab"[\s\S]*?<b>Altın geçmişi<\/b>/)
})

test('task tab is labeled, toggles closed and displays a new badge only for unseen tasks', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /lobby-page-title/)
  assert.match(source, /aria-label="Odalar"/)
  const tab = source.match(/id="tasks-tab"[\s\S]*?<\/button>/)?.[0]
  assert.ok(tab)
  assert.match(tab, /<ActionIcon name="tasks" \/>/)
  assert.match(tab, /visibleTaskStatus\?\.isNew && <span className="lobby-task-new"[^>]*>Yeni<\/span>/)
  assert.match(tab, /opening \? 'tasks' : 'rooms'/)
  assert.match(tab, /className="lobby-tab-label">Görevler</)
})

test('daily games have a dedicated tab, server-backed scoring and admin reset controls', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const tab = source.match(/id="games-tab"[\s\S]*?<\/button>/)?.[0]
  assert.ok(tab)
  assert.match(tab, /aria-label={`Günlük oyunlar\$\{visibleGameStatus\?\.isNew \? ', yeni oyunlar' : ''\}`}/)
  assert.match(tab, /<ActionIcon name="games" \/>/)
  assert.match(tab, /visibleGameStatus\?\.isNew && <span className="lobby-task-new"[^>]*>Yeni<\/span>/)
  assert.match(source, /<DailyGames accountId=/)
  assert.match(source, /isMember={Boolean\(account && !account\.isGuest\)}/)
  const games = await readFile(new URL('../src/components/DailyGames.tsx', import.meta.url), 'utf8')
  const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
  assert.match(games, /startDailyGame\(type\)/)
  assert.match(games, /completeDailyGame\(activeGame, result\)/)
  assert.match(games, /await markDailyGamesSeen\(result\.period, result\.resetRevision\)/)
  assert.match(games, /overview\?\.canReplay && <>[\s\S]*Yönetici ayarları/)
  assert.match(games, /resetDailyGameResults\(\)/)
  assert.match(api, /\/api\/daily-games\/reset/)
  assert.match(source, /togetherly:daily-games-reset/)
  assert.match(games, /Her gün 12\.00/)
  assert.match(games, /togetherly:daily-game:/)
  assert.match(games, /togetherly:daily-games-seen/)
  assert.match(games, /unlocked={isMember && game\.elapsedMilliseconds !== null}/)
  assert.match(games, /difficultyLabels\[game\.difficulty\]/)
  assert.match(games, /Sıralama kendi bulmacanı tamamlayınca açılır/)
})

test('daily game review renders editable boards, difficulty choices and approval state', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { DraftEditor } = await server.ssrLoadModule('/src/components/AdminDailyGames.tsx')
    const draft = { puzzle: { type: 'sudoku', zipCheckpoints: null, sudokuPuzzle: '023056450120204501061034340610602305', sudokuSolution: null },
      difficulty: 'custom', approved: true, frozen: false, revision: 3 }
    const html = renderToStaticMarkup(React.createElement(DraftEditor, { game: 'sudoku', draft, period: '20410320', onUpdated: () => {} }))
    assert.equal((html.match(/type="number"/g) ?? []).length, 36)
    assert.match(html, /Onaylandı/)
    assert.match(html, /Elle düzenlendi/)
    assert.match(html, /Kolay/)
    assert.match(html, /Orta/)
    assert.match(html, /Zor/)
    assert.match(html, /disabled="">Onayla/)
  } finally { await server.close() }
})

test('Zip draws a path by dragging and submits when the final clue completes all cells', async () => {
  const games = await readFile(new URL('../src/components/DailyGames.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  assert.match(games, /onPointerDown={beginZipDrawing}/)
  assert.match(games, /onPointerMove={continueZipDrawing}/)
  assert.match(games, /setPointerCapture\(event\.pointerId\)/)
  assert.match(games, /next\.length === zipCellCount && clues\.get\(next\.at\(-1\)!\) === finalClue/)
  assert.match(games, /<polyline points=/)
  assert.doesNotMatch(games, /daily-zip-step/)
  assert.match(games, /Yardım seçili boş kareyi, seçim yoksa ilk boş kareyi doldurur/)
  assert.match(games, /15 saniyede bir kullanılabilir/)
  assert.match(games, /gridTemplateRows: `repeat\(\$\{zipSize\}, minmax\(0, 1fr\)\)`/)
  assert.match(styles, /\.daily-zip-board \{[^}]*aspect-ratio:\s*1/)
})

test('Mini Sudoku uses 2-by-3 boxes and admin practice does not replace the official result', async () => {
  const games = await readFile(new URL('../src/components/DailyGames.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  assert.match(games, /name: 'Sayı Örgüsü'/)
  assert.match(games, /Array\.from\(\{ length: 36 \}/)
  assert.match(games, /column % 3 === 2 && column !== 5/)
  assert.match(games, /row % 2 === 1 && row !== 5/)
  assert.match(games, /overview\.canReplay && selected\.elapsedMilliseconds !== null/)
  assert.match(games, /await completeDailyGame\(activeGame, result\)/)
  assert.match(games, /Admin pratik denemeleri resmi sıralamayı ve ödülü değiştirmez/)
  assert.match(games, /isCompleteMiniSudoku\(game\.sudokuPuzzle \?\? '', next\)/)
  assert.match(styles, /\.daily-sudoku-board \{[^}]*grid-template-rows:\s*repeat\(6,\s*minmax\(0,1fr\)\)/)
  assert.match(games, /className="daily-sudoku-legend" aria-label="Renk açıklaması"/)
  assert.match(games, /conflicts\.has\(cell\)/)
  assert.match(styles, /\.daily-sudoku-cell\.conflict \{[^}]*#d62839/)
})

test('Mini Sudoku completes only a full valid 2-by-3 solution', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { findMiniSudokuConflicts, findMiniSudokuSolution, getMiniSudokuHint, isCompleteMiniSudoku } =
      await server.ssrLoadModule('/src/lib/dailySudoku.ts')
    const puzzle = '023056450120204501061034340610602305'
    const solution = '123456456123234561561234345612612345'.split('')
    assert.deepEqual(findMiniSudokuSolution(puzzle), solution)
    assert.equal(findMiniSudokuSolution(`11${puzzle.slice(2)}`), null)
    const conflictingValues = solution.slice()
    conflictingValues[0] = '2'
    assert.deepEqual([...findMiniSudokuConflicts(conflictingValues)], [0, 1, 12])
    assert.deepEqual(getMiniSudokuHint(puzzle, Array(36).fill('0'), 3), { cell: 3, digit: '4' })
    const filledValues = Array(36).fill('0')
    filledValues[3] = '2'
    assert.deepEqual(getMiniSudokuHint(puzzle, filledValues, 3), { cell: 0, digit: '1' })
    assert.equal(getMiniSudokuHint(puzzle, solution, 0), null)
    assert.equal(isCompleteMiniSudoku(puzzle, solution), true)
    assert.equal(isCompleteMiniSudoku(puzzle, solution.map((value, index) => index === 0 ? '2' : value)), false)
    assert.equal(isCompleteMiniSudoku(puzzle, solution.map((value, index) => index === 1 ? '1' : value)), false)
    assert.equal(isCompleteMiniSudoku(puzzle, solution.map((value, index) => index === 2 ? '0' : value)), false)
  } finally {
    await server.close()
  }
})

test('daily game timer format is padded and supports hour-long attempts', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { formatDailyGameTime } = await server.ssrLoadModule('/src/lib/dailyGameTime.ts')
    assert.equal(formatDailyGameTime(0), '00:00:00')
    assert.equal(formatDailyGameTime(65_000), '00:01:05')
    assert.equal(formatDailyGameTime(3_661_000), '01:01:01')
  } finally {
    await server.close()
  }
})
