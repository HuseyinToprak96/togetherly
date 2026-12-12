import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/TabooGame.tsx', import.meta.url), 'utf8')
const avatarStub = 'data:text/javascript,export function Avatar(){return null}'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/avatars'", `from '${avatarStub}'`)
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

test('Taboo circle shows each player’s microphone state and remaining voice time', () => {
  const markup = render()
  assert.match(markup, /aria-label="Mikrofon açık"/)
  assert.match(markup, /aria-label="Mikrofon kapalı"/)
  assert.match(markup, /aria-label="Koltuk süresi (119|120) saniye"/)
})

test('a founder-blocked listener cannot select a team', () => {
  const markup = render({ blocked: true, selections: [], members: [{ connectionId: 'me', displayName: 'Ben', mic: false }] })
  assert.match(markup, /Kurucu izin verene kadar oyuna katılamazsın/)
  assert.match(markup, /<button[^>]*disabled[^>]*>Takım A/)
  assert.match(markup, /<button[^>]*disabled[^>]*>Takım B/)
})
