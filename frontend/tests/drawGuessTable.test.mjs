import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/DrawGuessTable.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/components/DrawGuessTable.css', import.meta.url), 'utf8')
const appStyles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const rootStyles = await readFile(new URL('../src/index.css', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace('from "react"', `from "${import.meta.resolve('react')}"`)
  .replace("from '../lib/avatars'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from './GameInfo'", "from 'data:text/javascript,export function GameInfo(){return null}'")
  .replace(/import\s+['"]\.\/DrawGuessTable\.css['"];?\s*/, '')
const { DrawGuessTable } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const players = ['artist', 'opponent', 'teammate', 'opponent-2'].map((accountId) => ({ accountId, score: 0 }))
const game = { round: 1, phase: 'drawing', players, currentArtist: 'artist', currentTeam: 0, teamScores: [0, 0],
  prompt: 'Deniz feneri', strokes: [], guessedBy: [] }

test('drawing player sees their secret prompt and drawing controls', () => {
  const markup = renderToStaticMarkup(createElement(DrawGuessTable, {
    game, members: [], myAccountId: 'artist', connected: true, onStroke() {}, onClear() {}, onGuess() {},
  }))
  assert.match(markup, /ÇİZMEN GEREKEN/)
  assert.match(markup, /Deniz feneri/)
  assert.match(markup, /aria-label="Çizim araçları"/)
  assert.doesNotMatch(markup, /Tahminin/)
})

test('teammate sees the shared canvas and guessing input but never the secret prompt', () => {
  const markup = renderToStaticMarkup(createElement(DrawGuessTable, {
    game, members: [], myAccountId: 'teammate', connected: true, onStroke() {}, onClear() {}, onGuess() {},
  }))
  assert.match(markup, /aria-label="Tahminin"/)
  assert.match(markup, /Takım arkadaşının çizimini izle/)
  assert.doesNotMatch(markup, /Deniz feneri/)
})

test('two players can compete directly and see the pair mode label', () => {
  const pairGame = { ...game, players: [{ accountId: 'artist', score: 0 }, { accountId: 'opponent', score: 0 }], remainingSeconds: 42 }
  const markup = renderToStaticMarkup(createElement(DrawGuessTable, {
    game: pairGame, members: [], myAccountId: 'opponent', connected: true, onStroke() {}, onClear() {}, onGuess() {},
  }))
  assert.match(markup, /2 OYUNCU · İKİLİ ÇİZİM/)
  assert.match(markup, /aria-label="Tahminin"/)
  assert.match(markup, /42 saniye kaldı/)
})

test('opponents can watch without a guessing input or access to the secret', () => {
  const markup = renderToStaticMarkup(createElement(DrawGuessTable, {
    game, members: [], myAccountId: 'opponent', connected: true, onStroke() {}, onClear() {}, onGuess() {},
  }))
  assert.doesNotMatch(markup, /aria-label="Tahminin"|ÇİZMEN GEREKEN|Deniz feneri/)
})

test('active drawing game prevents page scrolling and keeps the canvas touch-action-free for drawing', async () => {
  assert.match(styles, /\.drawguess-canvas svg\s*\{[^}]*touch-action:\s*none/)
  assert.match(styles, /\.drawguess-canvas svg\s*\{[^}]*width: min\(100cqw, calc\(100cqh \* 16 \/ 9\)\)[^}]*aspect-ratio: 16 \/ 9/)
  assert.match(styles, /\.room-drawguess-active \.drawguess-workspace\s*\{[^}]*flex:\s*1; min-height:\s*0/)
  assert.match(styles, /\.room-drawguess-active \.drawguess-canvas\s*\{[^}]*min-height:\s*0/)
  assert.match(styles, /\.drawguess-workspace\s*\{ grid-template-columns: minmax\(0,1fr\); grid-template-rows: auto minmax\(0,1fr\)/)
  assert.match(appStyles, /\.room-game-active \.private-team-game-room > \.drawguess-game\s*\{[^}]*overflow:\s*hidden/)
  assert.match(rootStyles, /:root\[data-drawguess-active\]\s+#root\s*\{\s*overflow:\s*hidden;\s*touch-action:\s*none;/)
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  assert.match(room, /document\.documentElement\.dataset\.drawguessActive = 'true'/)
  assert.match(room, /drawGuessActive \? ' room-drawguess-active' : ''/)
})
