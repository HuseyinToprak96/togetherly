import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement, isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/RoomCardSelection.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
const { RoomCardSelection } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const cards = [
  { day: 'daily', expiresAt: 2000000000000 },
  { day: 'permanent-1', expiresAt: null },
  { day: 'permanent-2', expiresAt: null },
]

function elements(node, type) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, type))
  if (!isValidElement(node)) return []
  return [...(node.type === type ? [node] : []), ...elements(node.props.children, type)]
}

test('card options show available counts and use the selected card', () => {
  const selected = []
  const props = { cards, price: 25, goldBalance: 100, goldEnabled: true, busy: false, onSelect: (day) => selected.push(day), onBack() {} }
  const html = renderToStaticMarkup(createElement(RoomCardSelection, props))
  assert.match(html, /Günlük oda kartı/)
  assert.match(html, /Süresiz oda kartı/)
  assert.match(html, /2 adet/)
  const buttons = elements(RoomCardSelection(props), 'button')
  buttons[0].props.onClick()
  buttons[1].props.onClick()
  buttons[2].props.onClick()
  assert.deepEqual(selected, ['daily', 'permanent-1', undefined])
})

test('only available card types appear and gold requires sufficient balance', () => {
  const props = { cards: cards.slice(1), price: 25, goldBalance: 10, goldEnabled: true, busy: false, onSelect() {}, onBack() {} }
  const html = renderToStaticMarkup(createElement(RoomCardSelection, props))
  assert.doesNotMatch(html, /Günlük oda kartı/)
  assert.match(html, /Altın yetersiz/)
  const buttons = elements(RoomCardSelection(props), 'button')
  assert.equal(buttons[1].props.disabled, true)
  assert.doesNotMatch(renderToStaticMarkup(createElement(RoomCardSelection, { ...props, price: 0 })), /altınla oluştur/)
})

test('cards remain selectable without showing gold when the feature is disabled', () => {
  const selected = []
  const props = { cards, price: 25, goldBalance: 100, goldEnabled: false, busy: false, onSelect: (day) => selected.push(day), onBack() {} }
  const html = renderToStaticMarkup(createElement(RoomCardSelection, props))
  assert.match(html, /Günlük oda kartı/)
  assert.match(html, /Süresiz oda kartı/)
  assert.doesNotMatch(html, /altın/)
  elements(RoomCardSelection(props), 'button')[0].props.onClick()
  assert.deepEqual(selected, ['daily'])
})

test('primary admin can select either card or create a free room without gold', () => {
  const selected = []
  const props = { cards, price: 0, goldBalance: null, goldEnabled: false, freeCreation: true, busy: false, onSelect: (day) => selected.push(day), onBack() {} }
  const html = renderToStaticMarkup(createElement(RoomCardSelection, props))
  assert.match(html, /Kartsız ücretsiz oluştur/)
  assert.doesNotMatch(html, /altın/)
  const buttons = elements(RoomCardSelection(props), 'button')
  buttons[0].props.onClick()
  buttons[1].props.onClick()
  buttons[2].props.onClick()
  assert.deepEqual(selected, ['daily', 'permanent-1', undefined])
})
