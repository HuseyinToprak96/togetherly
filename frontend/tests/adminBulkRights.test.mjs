import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.bulkHooks.useState(...args)
  export const useRef = (...args) => globalThis.bulkHooks.useRef(...args)
  export const useEffect = () => {}
`)
const api = moduleUrl(`
  export const createBulkRights = (...args) => globalThis.bulkApi.create(...args)
  export const advanceBulkRights = (...args) => globalThis.bulkApi.advance(...args)
`)
const source = await readFile(new URL('../src/components/AdminBulkRights.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/api'", `from '${api}'`)
const { AdminBulkRights } = await import(moduleUrl(compiled))

function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean)
  if (!node || typeof node !== 'object') return undefined
  if (predicate(node)) return node
  return find(node.props?.children, predicate)
}

test('failed bulk requests retain the same operation for safe continuation', async () => {
  const values = []
  let index = 0
  const storage = new Map()
  globalThis.bulkHooks = {
    useState(initial) {
      const current = index++
      if (!(current in values)) values[current] = typeof initial === 'function' ? initial() : initial
      return [values[current], (next) => { values[current] = typeof next === 'function' ? next(values[current]) : next }]
    },
    useRef(initial) { const current = index++; return values[current] ??= { current: initial } },
  }
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }
  globalThis.window = { confirm: () => true }
  let first = true
  const calls = []
  let requestedAmounts
  globalThis.bulkApi = {
    async create(id, amounts) {
      calls.push(id)
      requestedAmounts = amounts
      if (first) { first = false; throw new Error('bağlantı kesildi') }
      return { operationId: id, amounts, total: 1, completed: 0, dailyRightsExpired: false }
    },
    async advance(id) { return { operationId: id, total: 1, completed: 1, dailyRightsExpired: false } },
  }
  const render = () => { index = 0; return AdminBulkRights({ accountId: 'admin', canGrantGold: false }) }
  let tree = render()
  find(tree, (node) => node.type === 'button').props.onClick()
  tree = render()
  assert.equal(find(tree, (node) => node.type === 'label' && node.props.children[0] === 'Altın'), undefined)
  find(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} })
  await new Promise(setImmediate)
  assert.equal(storage.size, 1)
  assert.equal(requestedAmounts.dailyCards, 20)
  assert.equal(requestedAmounts.unlimitedCards, 20)
  tree = render()
  assert.ok(find(tree, (node) => node.props?.role === 'alert'))
  find(tree, (node) => node.type === 'button' && node.props.children === 'Kalan işleme devam et').props.onClick()
  await new Promise(setImmediate)
  assert.equal(calls.length, 2)
  assert.equal(calls[0], calls[1])
  assert.equal(storage.size, 0)
  delete globalThis.bulkHooks
  delete globalThis.bulkApi
  delete globalThis.localStorage
  delete globalThis.window
})
