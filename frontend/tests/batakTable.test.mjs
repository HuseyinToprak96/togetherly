import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/BatakTable.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from '../lib/avatars'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from './GameInfo'", "from 'data:text/javascript,export function GameInfo(){return null}'")
  .replace("import './BatakTable.css';", '')
const { BatakTable } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const game = {
  round: 1, phase: 'playing', players: ['me', 'a', 'partner', 'b'].map((accountId) => ({ accountId, cardCount: 2, tricks: 0 })),
  turn: 'me', teamScores: [0, 0], teamTricks: [0, 0], highestBid: 8, bidder: 'me', trump: 'hearts',
  trick: [], hand: [{ id: 'one', suit: 'spades', rank: 14 }, { id: 'two', suit: 'hearts', rank: 3 }], legalCardIds: ['one'],
}
const props = {
  game, members: [], myAccountId: 'me', connected: true,
  onBid() {}, onChooseTrump() {}, onPlayCard() {}, onAdvance() {},
}

test('only legal cards can be played by the active player', () => {
  const markup = renderToStaticMarkup(createElement(BatakTable, props))
  assert.match(markup, /aria-label="Maça As"(?![^>]*disabled)/)
  assert.match(markup, /aria-label="Kupa 3" disabled=""/)
  assert.equal((markup.match(/class="batak-player /g) ?? []).length, 4)
})

test('spectators do not receive a hand or game action controls', () => {
  const markup = renderToStaticMarkup(createElement(BatakTable, { ...props, myAccountId: 'spectator' }))
  assert.doesNotMatch(markup, /aria-label="Kartların"|aria-label="İhale"|aria-label="Koz seçimi"/)
})

test('bidding offers only values higher than the current bid', () => {
  const markup = renderToStaticMarkup(createElement(BatakTable, {
    ...props, game: { ...game, phase: 'auction', highestBid: 10 },
  }))
  assert.match(markup, /disabled="">10<\/button>/)
  assert.match(markup, /class="secondary-button">11<\/button>/)
})
