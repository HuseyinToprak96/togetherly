import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.profileLikeHooks.useState(...args)
  export const useEffect = (...args) => globalThis.profileLikeHooks.useEffect(...args)
`)
const jsx = moduleUrl('export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx')
const api = moduleUrl('export const getMyLikeCount = (...args) => globalThis.profileLikeRequest(...args)')
const source = await readFile(new URL('../src/components/ProfileLikeCount.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replaceAll('"react/jsx-runtime"', JSON.stringify(jsx))
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/api'", `from '${api}'`)
const { ProfileLikeCount } = await import(moduleUrl(compiled))

function harness() {
  const slots = []
  const requests = []
  const timers = new Map()
  let timerId = 0
  let index = 0
  let effects = []
  let accountId = 'first'
  globalThis.window = Object.assign(new EventTarget(), {
    setInterval(callback) { timers.set(++timerId, callback); return timerId },
    clearInterval(id) { timers.delete(id) },
  })
  globalThis.profileLikeRequest = (signal) => new Promise((resolve, reject) => {
    requests.push({ signal, resolve, reject })
  })
  globalThis.profileLikeHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = initial
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
    useEffect(effect, dependencies) {
      const current = index++
      if (!slots[current] || dependencies.some((value, i) => value !== slots[current].dependencies[i])) {
        effects.push(() => {
          slots[current]?.cleanup()
          slots[current] = { dependencies, cleanup: effect() }
        })
      }
    },
  }
  const render = () => {
    index = 0
    effects = []
    const tree = ProfileLikeCount({ accountId })
    effects.forEach((effect) => effect())
    return tree
  }
  render()
  return {
    requests, timers, render,
    setAccount(value) { accountId = value },
    cleanup() { slots.forEach((slot) => slot?.cleanup?.()); delete globalThis.window },
  }
}

test('profile shows count, refreshes on focus and ignores outdated responses', async () => {
  const app = harness()
  try {
    assert.match(app.render().props.children, /yükleniyor/)
    app.requests[0].resolve({ count: 2 })
    await Promise.resolve()
    assert.equal(app.render().props['aria-label'], '2 beğeni')
    window.dispatchEvent(new Event('focus'))
    app.timers.values().next().value()
    app.requests[2].resolve({ count: 3 })
    await Promise.resolve()
    app.requests[1].resolve({ count: 99 })
    await Promise.resolve()
    assert.equal(app.render().props['aria-label'], '3 beğeni')
    app.setAccount('second')
    assert.match(app.render().props.children, /yükleniyor/)
    assert.equal(app.requests[0].signal.aborted, true)
    app.requests[3].resolve({ count: 0 })
    await Promise.resolve()
    assert.equal(app.render().props['aria-label'], '0 beğeni')
  } finally { app.cleanup() }
})

test('profile displays an error and retry loads the count', async () => {
  const app = harness()
  try {
    app.requests[0].reject(new Error('unavailable'))
    await Promise.resolve()
    const error = app.render()
    assert.match(error.props.children[0], /alınamadı/)
    error.props.children[1].props.onClick()
    app.render()
    app.requests[1].resolve({ count: 1 })
    await Promise.resolve()
    assert.equal(app.render().props['aria-label'], '1 beğeni')
  } finally { app.cleanup() }
})
