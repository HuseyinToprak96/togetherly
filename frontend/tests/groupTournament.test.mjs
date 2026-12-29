import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/GroupTournament.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/Avatar'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from './Backgammon'", "from 'data:text/javascript,export function Backgammon(){return null}'")
  .replace("from './MemoryMatch'", "from 'data:text/javascript,export function MemoryMatch(){return null}'")
  .replace("import './GroupTournament.css';", '')
const { GroupTournament } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const gestureCompiled = compiled.replace(`from '${import.meta.resolve('react')}'`,
  "from 'data:text/javascript,export const useRef=(value)=>({current:value})'")
const { GroupTournament: renderTournament } = await import(`data:text/javascript;base64,${Buffer.from(gestureCompiled).toString('base64')}`)
const players = ['Ada', 'Bora', 'Ceren', 'Deniz'].map((displayName, index) => ({ accountId: `${index}`, displayName, avatarId: null }))
const match = (id, first, second, finished = false) => ({ id, first: players[first], second: players[second], wins: [1, 0], winner: finished ? players[first].accountId : null, finished })
const view = { game: 'memory-match', mode: 'league', players, points: { 0: 2, 1: 5 }, forfeited: [], started: true, finished: false, champion: null, nextRoundAt: null, watchingMatch: null, backgammon: null, memoryMatch: null, rounds: [{ number: 1, phase: 'Lig', matches: [match('a', 0, 1), match('b', 2, 3)] }] }
const noop = async () => {}
const props = { game: 'memory-match', mode: 'league', tournament: view, members: [], myAccountId: '0', canManage: true, connected: true, serverOffset: 0, onMode: noop, onJoin: noop, onPrepare: noop, onStart: noop, onWatch: noop, onRoll: noop, onMove: noop, onFlip: noop }

test('participants cannot select another match until their own finishes', () => {
  const html = renderToStaticMarkup(createElement(GroupTournament, props))
  assert.match(html, /kendi maçın bitene kadar/i)
  assert.match(html, /aria-label="Ada - Bora maçını izle"/)
  assert.match(html, /disabled="" aria-pressed="false" aria-label="Ceren - Deniz"/)
  const after = { ...view, rounds: [{ ...view.rounds[0], matches: [match('a', 0, 1, true), match('b', 2, 3)] }] }
  const spectator = renderToStaticMarkup(createElement(GroupTournament, { ...props, tournament: after }))
  assert.match(spectator, /aria-label="Ceren - Deniz maçını izle"/)
  assert.match(spectator, /class="tournament-player is-loser"/)
  assert.ok(spectator.indexOf('Bora</span><strong>5 puan') < spectator.indexOf('Ada</span><strong>2 puan'))
})

test('defeat marks cover losers and both forfeited players without marking byes or active matches', () => {
  const rounds = [{ number: 1, phase: 'Eleme', matches: [
    match('won', 0, 1, true),
    { ...match('forfeit', 2, 3, true), winner: null },
    { ...match('active', 0, 2), winner: null },
    { id: null, first: players[0], second: null, wins: [], winner: '0', finished: true },
  ] }]
  const html = renderToStaticMarkup(createElement(GroupTournament, {
    ...props, tournament: { ...view, mode: 'elimination', rounds, forfeited: ['0', '2', '3'] },
  }))
  assert.equal((html.match(/class="tournament-defeat-mark"/g) ?? []).length, 3)
  assert.equal((html.match(/aria-label="Maçı kaybetti"/g) ?? []).length, 3)
  assert.match(html, /aria-label="Ceren \(kaybetti\) - Deniz \(kaybetti\)"/)
  assert.match(html, /class="tournament-player is-loser"[^]*?Maçı kaybetti[^]*?<strong>Bora<\/strong>/)
  assert.match(html, /class="tournament-player is-loser"[^]*?Maçı kaybetti[^]*?<strong>Ceren<\/strong>/)
  assert.match(html, /class="tournament-player is-loser"[^]*?Maçı kaybetti[^]*?<strong>Deniz<\/strong>/)
})

test('selected match is identified and visual effects support reduced motion', async () => {
  const html = renderToStaticMarkup(createElement(GroupTournament, {
    ...props, myAccountId: null, tournament: { ...view, watchingMatch: 'b' },
  }))
  assert.match(html, /class="tournament-match is-selected" aria-pressed="true" aria-label="Ceren - Deniz maçını izle"/)
  assert.match(html, /← Sola\/sağa kaydır · maçı seçerek izle →/)
  assert.match(html, /aria-label="1\. Tur maçları, sola ve sağa kaydırılabilir"/)
  assert.match(html, /class="tournament-round-matches"[^]*?class="tournament-match"/)
  const css = await readFile(new URL('../src/components/GroupTournament.css', import.meta.url), 'utf8')
  assert.match(css, /\.tournament-defeat-mark::before[^]*?rotate\(45deg\)/)
  assert.match(css, /\.tournament-defeat-mark::after[^]*?rotate\(-45deg\)/)
  assert.match(css, /\.tournament-match\.is-selected[^}]*transform:\s*scale\(1\.06\)/)
  assert.match(css, /\.tournament-round-matches\s*\{[^}]*overflow-x:\s*auto/)
  assert.match(css, /\.tournament-round-matches\s*>\s*\.tournament-match\s*\{[^}]*scroll-snap-align:\s*start/)
  assert.match(css, /\.tournament-round\s*\{[^}]*animation:\s*tournament-round-enter\s+1\.4s/)
  assert.match(css, /prefers-reduced-motion:\s*reduce[^]*?\.tournament-round\s*\{\s*animation:\s*none/)
})

test('both games hide mode controls during a pair game and show active tournament games in the popup', async () => {
  for (const game of ['backgammon', 'memory-match']) {
    const pairGame = renderToStaticMarkup(createElement(GroupTournament, {
      ...props, game, mode: 'pair', pairInProgress: true,
    }))
    assert.match(pairGame, /class="group-tournament is-game-popup is-pair-playing"/)
    const tournamentGame = {
      ...view, game, backgammon: game === 'backgammon' ? { winner: null } : null,
      memoryMatch: game === 'memory-match' ? { finished: false } : null, watchingMatch: 'a',
    }
    const activeMatch = renderToStaticMarkup(createElement(GroupTournament, {
      ...props, game, tournament: tournamentGame, onDismiss: () => {},
    }))
    assert.match(activeMatch, /class="group-tournament is-game-popup is-tournament-playing"/)
    assert.match(activeMatch, /class="tournament-watch"/)
    const spectator = renderToStaticMarkup(createElement(GroupTournament, {
      ...props, game, tournament: tournamentGame, myAccountId: null,
    }))
    assert.doesNotMatch(spectator, /is-tournament-playing/)
    assert.match(spectator, /Maçı izliyorsun/)
  }
  const css = await readFile(new URL('../src/components/GroupTournament.css', import.meta.url), 'utf8')
  assert.match(css, /\.group-tournament\.is-pair-playing\s*\{\s*display:\s*none;/)
  assert.match(css, /\.group-tournament\.is-tournament-playing\s*>\s*:not\(\.tournament-watch\)\s*\{\s*display:\s*none;/)
})

test('spectators can swipe or use arrows between matches; active players cannot', async () => {
  const calls = []
  const watched = { ...view, watchingMatch: 'a', memoryMatch: {} }
  const collect = (root) => {
    const nodes = []
    const visit = (node) => {
      if (Array.isArray(node)) return node.forEach(visit)
      if (!node || typeof node !== 'object') return
      nodes.push(node)
      visit(node.props?.children)
    }
    visit(root)
    return nodes
  }
  const nodes = collect(renderTournament({ ...props, myAccountId: null, tournament: watched,
    onWatch: async (id) => { calls.push(id) } }))
  const section = nodes.find((node) => node.props?.className === 'tournament-watch is-swipeable')
  assert.ok(section)
  const previous = nodes.find((node) => node.props?.['aria-label'] === 'Önceki maçı izle')
  const next = nodes.find((node) => node.props?.['aria-label'] === 'Sonraki maçı izle')
  assert.equal(previous.props.disabled, true)
  assert.equal(next.props.disabled, false)
  const touch = (x, y) => ({ clientX: x, clientY: y })
  const stopPropagation = () => {}
  section.props.onTouchStart({ touches: [touch(200, 30)], stopPropagation })
  section.props.onTouchEnd({ touches: [], changedTouches: [touch(100, 35)], stopPropagation })
  await Promise.resolve()
  assert.deepEqual(calls, ['b'])
  section.props.onTouchStart({ touches: [touch(100, 30)], stopPropagation })
  section.props.onTouchEnd({ touches: [], changedTouches: [touch(80, 130)], stopPropagation })
  assert.deepEqual(calls, ['b'])
  next.props.onClick()
  await Promise.resolve()
  assert.deepEqual(calls, ['b', 'b'])
  const playerNodes = collect(renderTournament({ ...props, tournament: watched }))
  assert.equal(playerNodes.some((node) => node.props?.className === 'tournament-watch is-swipeable'), false)
  assert.equal(playerNodes.some((node) => node.props?.['aria-label'] === 'Sonraki maçı izle'), false)
})

test('registration enforces capacity and minimum players for start', () => {
  const waiting = { ...view, started: false, rounds: [], players: players.slice(0, 2) }
  const html = renderToStaticMarkup(createElement(GroupTournament, { ...props, tournament: waiting, myAccountId: '2' }))
  assert.match(html, /Turnuvaya katıl/)
  assert.match(html, /disabled="">Turnuvayı başlat/)
  const full = { ...waiting, players: Array.from({ length: 16 }, (_, i) => ({ accountId: `p${i}`, displayName: `P${i}`, avatarId: null })) }
  assert.match(renderToStaticMarkup(createElement(GroupTournament, { ...props, tournament: full })), /disabled="">Turnuvaya katıl/)
})

test('backgammon preparation displays fixed pairings before enabling start', () => {
  const waiting = { ...view, game: 'backgammon', started: false, rounds: [], players }
  const initial = renderToStaticMarkup(createElement(GroupTournament, { ...props, game: 'backgammon', tournament: waiting }))
  assert.match(initial, />Eşleşmeleri hazırla<\/button>/)
  assert.doesNotMatch(initial, />Turnuvayı başlat<\/button>/)
  const prepared = renderToStaticMarkup(createElement(GroupTournament, {
    ...props, game: 'backgammon',
    tournament: { ...waiting, preparedMatches: [match(null, 0, 1), match(null, 2, 3)] },
  }))
  assert.match(prepared, /Hazırlanan eşleşmeler/)
  assert.match(prepared, /<p>Ada – Bora<\/p>/)
  assert.match(prepared, />Turnuvayı başlat<\/button>/)
})

test('integration scopes modes to group rooms and uses tournament hub contract', async () => {
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  const hook = await readFile(new URL('../src/lib/useRoom.ts', import.meta.url), 'utf8')
  assert.match(room, /groupTwoPlayerGameActive && isGroupTwoPlayerRoom && \(state.activeGame/)
  assert.match(room, /!isGroupTwoPlayerRoom \|\| state.groupTwoPlayerMode === 'pair'/)
  for (const name of ['groupTwoPlayerModeChanged', 'tournamentChanged', 'SetGroupTwoPlayerMode', 'JoinTournament', 'StartTournament', 'WatchTournamentMatch', 'TournamentRoll', 'TournamentMove', 'TournamentFlip']) assert.ok(hook.includes(`'${name}'`), name)
})
