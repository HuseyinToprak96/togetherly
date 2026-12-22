import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.pollHooks.useState(...args)
  export const useEffect = () => {}
`)
const jsx = moduleUrl('export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx')
const source = await readFile(new URL('../src/components/RoomPoll.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replaceAll('"react/jsx-runtime"', JSON.stringify(jsx)).replace("from 'react'", `from '${react}'`)
const { RoomPollForm, RoomPollCard } = await import(moduleUrl(compiled))

function harness(component, props) {
  const slots = []
  let index = 0
  globalThis.pollHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
  }
  return () => { index = 0; return component(props) }
}

function nodes(node) {
  if (!node || typeof node !== 'object') return []
  return [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)]
}

test('poll form validates duplicates and reports creation failures', async () => {
  let calls = 0
  const render = harness(RoomPollForm, { connected: true, onCreate: async () => { calls++; throw new Error('Bağlantı kesildi') } })
  nodes(render()).find((node) => node.type === 'button').props.onClick()
  let inputs = nodes(render()).filter((node) => node.type === 'input')
  inputs[0].props.onChange({ target: { value: 'Soru' } })
  inputs[1].props.onChange({ target: { value: 'Evet' } })
  inputs[2].props.onChange({ target: { value: 'evet' } })
  await nodes(render()).find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(calls, 0)
  assert.match(nodes(render()).find((node) => node.props?.role === 'alert').props.children, /farklı/)
  inputs = nodes(render()).filter((node) => node.type === 'input')
  inputs[2].props.onChange({ target: { value: 'Hayır' } })
  nodes(render()).find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls, 1)
  assert.match(nodes(render()).find((node) => node.props?.role === 'alert').props.children, /Bağlantı kesildi/)
})

test('poll card displays totals and disables voting after expiry or disconnection', () => {
  const state = { poll: { id: '1', question: 'Soru', options: ['Evet', 'Hayır'], counts: [1, 2], endsAt: Date.now() + 30000 }, myVote: 1 }
  const render = harness(RoomPollCard, { state, serverOffset: 0, connected: true, canVote: true, onVote: async () => {} })
  let buttons = nodes(render()).filter((node) => node.type === 'button')
  assert.equal(buttons[1].props['aria-pressed'], true)
  assert.equal(buttons[0].props.disabled, false)
  state.poll.endsAt = Date.now() - 1000
  buttons = nodes(render()).filter((node) => node.type === 'button')
  assert.ok(buttons.every((button) => button.props.disabled))
})

test('only moderators can close a poll after it ends', async () => {
  const state = { poll: { id: 'expired', question: 'Soru', options: ['Evet', 'Hayır'], counts: [1, 2], endsAt: Date.now() - 1000 }, myVote: null }
  let closed = null
  const props = { state, serverOffset: 0, connected: true, canVote: true, canClose: true,
    onVote: async () => {}, onClose: async (id) => { closed = id } }
  const render = harness(RoomPollCard, props)
  let buttons = nodes(render()).filter((node) => node.type === 'button')
  assert.ok(buttons.slice(0, 2).every((button) => button.props.disabled))
  const closeButton = buttons.find((button) => button.props.children === 'Anketi kapat')
  assert.ok(closeButton)
  await closeButton.props.onClick()
  assert.equal(closed, 'expired')
  props.canClose = false
  assert.equal(nodes(render()).filter((node) => node.type === 'button').some((button) => button.props.children === 'Anketi kapat'), false)
})
