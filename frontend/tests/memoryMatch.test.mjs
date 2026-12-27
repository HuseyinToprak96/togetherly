import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/MemoryMatch.tsx', import.meta.url), 'utf8')
const publicParticipationModule = `data:text/javascript,${encodeURIComponent(
  `import { createElement } from "${import.meta.resolve('react')}"; export function PublicGameParticipation() { return createElement("button", null, "Oyuna katıl") }`,
)}`
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from './PublicGameParticipation'", `from '${publicParticipationModule}'`)
  .replace("from './PairGameLobby'", "from 'data:text/javascript,export function PairGameRoomRosters(){return null}'")
  .replace("from '../lib/Avatar'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from '../lib/appIdentity'", "from 'data:text/javascript,export function useAppName(){return %22MIMO%22}'")
const { MemoryMatch } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('public private-room memory game starts with two participants without matchmaking', () => {
  const members = [
    { accountId: 'one', displayName: 'Bir', seatIndex: 0 },
    { accountId: 'two', displayName: 'İki', seatIndex: 1 },
    { accountId: 'watcher', displayName: 'İzleyici', seatIndex: 2 },
  ]
  const props = {
    game: null, members, myAccountId: 'one', isPublic: true, requireParticipationToStart: true,
    publicGameParticipantAccountIds: ['one'], connected: true, onStart() {}, onFlip() {},
    onSetPublicGameParticipation() {},
  }
  const waiting = renderToStaticMarkup(createElement(MemoryMatch, props))
  assert.match(waiting, /İki oyuncu katıldığında oyun otomatik başlar/)
  assert.doesNotMatch(waiting, /Rakip ara|Başlatmayı tekrar dene/)
  const ready = renderToStaticMarkup(createElement(MemoryMatch, {
    ...props, publicGameParticipantAccountIds: ['one', 'two'],
  }))
  assert.match(ready, /<button class="primary-button">Başlatmayı tekrar dene<\/button>/)
  const spectator = renderToStaticMarkup(createElement(MemoryMatch, {
    ...props, myAccountId: 'watcher', publicGameParticipantAccountIds: ['one', 'two'],
  }))
  assert.doesNotMatch(spectator, /Başlatmayı tekrar dene|Rakip ara/)
})

test('a 16-card game renders all cards and the correct pair count', () => {
  const game = {
    players: ['one', 'two'], cards: Array.from({ length: 16 }, () => ({ value: null, matched: false })),
    scores: [0, 0], turn: 0, waiting: false, finished: false, winner: null,
  }
  const markup = renderToStaticMarkup(createElement(MemoryMatch, {
    game, members: [{ accountId: 'one', displayName: 'Bir' }, { accountId: 'two', displayName: 'İki' }],
    myAccountId: 'one', connected: true, onStart() {}, onFlip() {},
  }))
  assert.equal((markup.match(/class="memory-card/g) ?? []).length, 16)
  assert.match(markup, /16\. kart, kapalı/)
  assert.match(markup, /Eşini Bul/)
  assert.match(markup, /Eşleşen Kart/)
})

test('a restored 20-card game renders all cards and ten pairs', () => {
  const game = {
    players: ['one', 'two'], cards: Array.from({ length: 20 }, () => ({ value: null, matched: false })),
    scores: [0, 0], turn: 0, waiting: false, finished: false, winner: null,
  }
  const markup = renderToStaticMarkup(createElement(MemoryMatch, {
    game, members: [{ accountId: 'one', displayName: 'Bir' }, { accountId: 'two', displayName: 'İki' }],
    myAccountId: 'one', connected: true, onStart() {}, onFlip() {},
  }))
  assert.equal((markup.match(/class="memory-card/g) ?? []).length, 20)
  assert.match(markup, /memory-board-legacy/)
  assert.match(markup, /Eşleşen Kart: 0 \/ 10/)
})

test('active turn deadline is displayed separately from the round timer', () => {
  const game = {
    players: ['one', 'two'], cards: Array.from({ length: 16 }, () => ({ value: null, matched: false })),
    scores: [0, 0], turn: 0, waiting: false, finished: false, winner: null,
    roundEndsAt: Date.now() + 90_000, turnEndsAt: Date.now() + 20_000,
  }
  const markup = renderToStaticMarkup(createElement(MemoryMatch, {
    game, members: [{ accountId: 'one', displayName: 'Bir' }, { accountId: 'two', displayName: 'İki' }],
    myAccountId: 'one', connected: true, onStart() {}, onFlip() {},
  }))
  assert.match(markup, /Hamle:.*20.*sn/)
  assert.match(markup, /Kalan süre 90 saniye/)
})

test('a finished public game shows participation and replay actions in a dialog', () => {
  const game = {
    players: ['one', 'two'], cards: Array.from({ length: 16 }, () => ({ value: 0, matched: true })),
    scores: [8, 0], turn: 0, waiting: false, finished: true, winner: 0,
  }
  const markup = renderToStaticMarkup(createElement(MemoryMatch, {
    game, members: [
      { accountId: 'one', displayName: 'Bir', seatIndex: 0 },
      { accountId: 'two', displayName: 'İki', seatIndex: 1 },
    ],
    myAccountId: 'one', isPublic: true, connected: true, onStart() {}, onFlip() {},
    onSetPublicGameParticipation() {},
  }))
  assert.match(markup, /role="dialog" aria-modal="true"/)
  assert.match(markup, /Oyuna katıl/)
  assert.match(markup, /Yeniden oyna/)
  assert.match(markup, /Sonucu gör/)
})
