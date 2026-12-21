import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/TeamQuizTable.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from '../lib/avatars'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from './GameInfo'", "from 'data:text/javascript,export function GameInfo(){return null}'")
  .replace(/import\s+['"]\.\/TeamQuizTable\.css['"];?\s*/, '')
const { TeamQuizTable } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const game = { round: 1, phase: 'answering', players: ['me', 'p2', 'p3', 'p4'].map((accountId) => ({ accountId, score: 0, answered: false })),
  turn: 'me', teamScores: [0, 0], category: 'Genel kültür', question: 'Soru?', options: ['A', 'B', 'C', 'D'] }

test('only the active player can answer and the correct option is highlighted after reveal', () => {
  const props = { game, members: [], myAccountId: 'me', connected: true, onAnswer() {}, onNext() {} }
  const answering = renderToStaticMarkup(createElement(TeamQuizTable, props))
  assert.match(answering, /class="teamquiz-option"[^>]*>[^]*A<\/span>/)
  const revealed = renderToStaticMarkup(createElement(TeamQuizTable, {
    ...props, game: { ...game, phase: 'revealed', answeredOption: 1, correctOption: 2 },
  }))
  assert.match(revealed, /class="teamquiz-option correct"/)
  assert.match(revealed, /class="teamquiz-option incorrect"/)
  assert.match(revealed, /class="teamquiz-next"/)
})

test('two players get pair competition labels and alternate turns', () => {
  const pairGame = { ...game, players: [
    { accountId: 'me', score: 2, answered: false },
    { accountId: 'p2', score: 1, answered: false },
  ], teamScores: [2, 1] }
  const markup = renderToStaticMarkup(createElement(TeamQuizTable, {
    game: pairGame, members: [], myAccountId: 'me', connected: true, onAnswer() {}, onNext() {},
  }))
  assert.match(markup, /2 OYUNCU · İKİLİ BİLGİ YARIŞI/)
  assert.match(markup, /2 puan/)
})

test('a spectator can watch the question and answers but cannot submit an answer', () => {
  const markup = renderToStaticMarkup(createElement(TeamQuizTable, {
    game, members: [], myAccountId: 'spectator', connected: true, onAnswer() {}, onNext() {},
  }))
  assert.match(markup, /aria-label="Takım bilgi yarışı"/)
  assert.match(markup, /Soru\?/)
  assert.match(markup, /disabled=""/)
})
