import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { iconsModule } from './helpers/icons.mjs'

const source = await readFile(new URL('../src/components/TabooGame.tsx', import.meta.url), 'utf8')
const cssSource = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const roomSource = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const layoutSource = await readFile(new URL('../src/lib/tabooCircleLayout.ts', import.meta.url), 'utf8')
const layoutCompiled = ts.transpileModule(layoutSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const layoutModule = `data:text/javascript;base64,${Buffer.from(layoutCompiled).toString('base64')}`
const { tabooCircleLayout } = await import(layoutModule)
const avatarStub = 'data:text/javascript,export function Avatar(){return null}'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/Avatar'", `from '${avatarStub}'`)
  .replace("from '../lib/tabooCircleLayout'", `from '${layoutModule}'`)
  .replace("from './Icons'", `from '${iconsModule}'`)
const { TabooGame } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const noop = async () => {}
function render(overrides = {}) {
  return renderToStaticMarkup(createElement(TabooGame, {
    state: null, members: [
      { connectionId: 'me', displayName: 'Ben', mic: false, expiresAt: Date.now() + 120_000 },
      { connectionId: 'other', displayName: 'Diğer', mic: true },
    ],
    selections: [{ connectionId: 'me', displayName: 'Ben', team: 0 }, { connectionId: 'other', displayName: 'Diğer', team: 1 }],
    me: 'me', serverOffset: 0, isOneToOne: false, blocked: false, connected: true, canManage: false,
    onStart: noop, onSelectTeam: noop, onLeaveTaboo: noop, onSelectMember: noop,
    onCorrect: noop, onSkip: noop, onBuzz: noop, onEndTurn: noop, onEndGame: noop, onSetPaused: noop,
    ...overrides,
  }))
}

test('Taboo circle shows only closed microphone icons and remaining voice time', () => {
  const markup = render()
  assert.match(markup, /class="microphone-closed" role="img" aria-label="Mikrofon kapalı"><svg class="app-icon"/)
  assert.doesNotMatch(markup, />🎙️/)
  assert.match(markup, /aria-label="Koltuk süresi (119|120) saniye"/)
})

test('a founder-blocked listener cannot select a team', () => {
  const markup = render({ blocked: true, selections: [], members: [{ connectionId: 'me', displayName: 'Ben', mic: false }] })
  assert.match(markup, /Kurucu izin verene kadar oyuna katılamazsın/)
  assert.match(markup, /<button[^>]*disabled[^>]*>Takım A/)
  assert.match(markup, /<button[^>]*disabled[^>]*>Takım B/)
})

test('centered circle comes before team selection and start controls require balanced players', () => {
  const players = [
    { connectionId: 'me', displayName: 'Ben', team: 0 },
    { connectionId: 'p2', displayName: 'İki', team: 1 },
    { connectionId: 'p3', displayName: 'Üç', team: 0 },
    { connectionId: 'p4', displayName: 'Dört', team: 1 },
  ]
  const ready = render({ selections: players })
  assert.match(ready, /taboo-heading-actions[^]*taboo-circle-scroll[^]*taboo-team-select[^]*Takım A[^]*Takım B/)
  assert.match(ready, /taboo-team-select[^]*<button class="primary-button">Oyunu başlat<\/button>/)
  assert.match(render({ selections: players.slice(0, 3) }), /<button class="primary-button" disabled="">Oyunu başlat<\/button>/)
  assert.match(render({ selections: players, me: 'spectator' }), /<button class="primary-button" disabled="">Oyunu başlat<\/button>/)
  assert.match(render({ selections: players, connected: false }), /<button class="primary-button" disabled="">Oyunu başlat<\/button>/)
})

test('only the current player is highlighted during a turn and its transition', () => {
  const players = [
    { connectionId: 'me', displayName: 'Ben', team: 0 },
    { connectionId: 'other', displayName: 'Diğer', team: 1 },
  ]
  const state = {
    players, scores: [0, 0], currentTeam: 1, currentClueGiver: 'other', currentClueGiverName: 'Diğer',
    turnEndsAt: Date.now() + 60_000, transitionEndsAt: null, pausedAt: null,
    finished: false, waitingForPlayers: false, forbiddenWords: [],
  }
  const active = render({ state })
  assert.match(active, /taboo-card[^]*taboo-circle-scroll/)
  assert.match(active, /class="taboo-circle-player team-b clue-giver"[^>]*>[\s\S]*?Diğer[\s\S]*?aria-label="Sırası gelen oyuncu">Sıra onda/)
  assert.equal((active.match(/clue-giver/g) ?? []).length, 1)

  const transition = render({ state: { ...state, transitionEndsAt: Date.now() + 5_000 } })
  assert.match(transition, /aria-label="Sıradaki oyuncu">Sıradaki/)
  assert.equal((transition.match(/clue-giver/g) ?? []).length, 1)

  const finished = render({ state: { ...state, finished: true, result: 'Oyun bitti' } })
  assert.doesNotMatch(finished, /clue-giver|taboo-turn-label/)
})

test('the narrator can see the card, timer and controls together in the responsive game popup', () => {
  const state = {
    players: [{ connectionId: 'me', displayName: 'Ben', team: 0 }],
    scores: [0, 0], currentTeam: 0, currentClueGiver: 'me', currentClueGiverName: 'Ben',
    word: 'Deniz', forbiddenWords: ['Dalga', 'Mavi', 'Su'], isClueGiver: true, canBuzz: false,
    turnEndsAt: Date.now() + 60_000, transitionEndsAt: null, pausedAt: null,
    finished: false, waitingForPlayers: false, turnNumber: 1,
  }
  const markup = render({ state })
  assert.match(markup, /class="taboo-game-backdrop"[^]*role="dialog" aria-modal="true"[^]*id="taboo-game-title"/)
  assert.match(markup, /ANLATILACAK KELİME[^]*Deniz[^]*YASAKLI KELİMELER[^]*Dalga[^]*Mavi[^]*Su[^]*role="timer"[^]*Doğru bildi[^]*Pas geç[^]*Turu bitir/)
  assert.match(markup, /Kelimeyi takımına anlat; yasaklı kelimeleri kullanma\./)
  assert.match(cssSource, /\.taboo-game-backdrop \{ position: fixed; z-index: 180;/)
  assert.match(cssSource, /@media \(max-width: 600px\) \{\s*\.taboo-game-backdrop[^}]*place-items: center;/)
  assert.match(cssSource, /\.taboo-game \{[^}]*max-height: calc\(100dvh/)
  const opponent = render({ state: { ...state, isClueGiver: false, canBuzz: true } })
  assert.match(opponent, /ANLATILACAK KELİME[^]*Deniz[^]*role="timer"[^]*Yasaklı kelime!/)
  const teammate = render({ state: { ...state, word: null, forbiddenWords: [], isClueGiver: false } })
  assert.doesNotMatch(teammate, /ANLATILACAK KELİME|Dalga|Deniz/)
})

test('Taboo keeps room controls available and centers the player circle after sizing', () => {
  assert.doesNotMatch(roomSource, /const roomGameActive = Boolean\(gamesEnabled && state && \(\s*tabooActive/)
  assert.match(cssSource, /\.app-shell:has\(\.taboo-game-backdrop\) \.room-call-dock \{ z-index: 190; \}/)
  assert.match(source, /scrollContainer\.scrollLeft = Math\.max\(0, \(scrollContainer\.scrollWidth - scrollContainer\.clientWidth\) \/ 2\)/)
  assert.match(source, /window\.addEventListener\('resize', centerCircle\)/)
})

test('hiding the Taboo popup does not close the game and it can be reopened', async () => {
  const reactStub = `data:text/javascript,${encodeURIComponent(`
    export const useState=(...args)=>globalThis.tabooHooks.useState(...args), useEffect=()=>{},
      useLayoutEffect=()=>{}, useRef=(current)=>({current})
  `)}`
  const interactive = compiled.replace(`from '${import.meta.resolve('react')}'`, `from '${reactStub}'`)
  const { TabooGame: InteractiveGame } = await import(`data:text/javascript;base64,${Buffer.from(interactive).toString('base64')}`)
  const slots = []
  let index = 0
  let closeCount = 0
  globalThis.tabooHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
      return [slots[current], (value) => { slots[current] = value }]
    },
  }
  const props = {
    state: null, members: [], selections: [], me: 'me', serverOffset: 0, isOneToOne: false,
    blocked: false, connected: true, canManage: false, onStart: noop, onSelectTeam: noop,
    onLeaveTaboo: noop, onSelectMember: noop, onCorrect: noop, onSkip: noop, onBuzz: noop,
    onEndTurn: noop, onEndGame: noop, onSetPaused: noop, onClose: () => { closeCount++ },
  }
  const renderTree = () => { index = 0; return InteractiveGame(props) }
  let tree = renderTree()
  let stopped = false
  tree.props.children.props.onClick({ stopPropagation: () => { stopped = true } })
  assert.equal(stopped, true)
  tree.props.onClick()
  tree = renderTree()
  assert.equal(tree.props.children, 'Tabu oyununu aç')
  assert.equal(closeCount, 0)
  tree.props.onClick()
  assert.equal(renderTree().props.className, 'taboo-game-backdrop')
  delete globalThis.tabooHooks
})

test('one to twenty players have distinct, evenly spaced positions without overlapping cards', () => {
  for (let count = 1; count <= 20; count++) {
    const { size, positions } = tabooCircleLayout(count)
    assert.equal(positions.length, count)
    const radius = Math.hypot(positions[0].x, positions[0].y)
    for (const [i, position] of positions.entries()) {
      assert.ok(Math.abs(Math.hypot(position.x, position.y) - radius) < 1e-8)
      assert.ok(Math.abs(position.x) + 45 <= size / 2)
      assert.ok(Math.abs(position.y) + 62 <= size / 2)
      for (const other of positions.slice(i + 1)) {
        assert.ok(Math.abs(position.x - other.x) >= 98 || Math.abs(position.y - other.y) >= 132,
          `${count} players: cards ${i} and ${positions.indexOf(other)} overlap`)
      }
    }
  }
})

test('twenty selected players are rendered inside the circle with individual positions', () => {
  const selections = Array.from({ length: 20 }, (_, i) => ({
    connectionId: `p${i}`, displayName: `Oyuncu ${i + 1}`, avatarId: null, team: i % 2,
  }))
  const markup = render({ selections })
  assert.match(markup, /aria-label="20 oyuncu daire şeklinde"/)
  assert.equal((markup.match(/class="taboo-circle-player /g) ?? []).length, 20)
  assert.equal(new Set([...markup.matchAll(/--player-x:([^;]+);--player-y:([^"]+)/g)].map((match) => match[0])).size, 20)
})
