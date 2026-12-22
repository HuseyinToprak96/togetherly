import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.appearanceHooks.useState(...args)
  export const useEffect = (...args) => globalThis.appearanceHooks.useEffect(...args)
  export const useLayoutEffect = useEffect
`)
const source = await readFile(new URL('../src/lib/useAppearance.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from 'react'", `from '${react}'`)
const { useAppearance } = await import(moduleUrl(compiled))

function harness(initial = null) {
  let stored = initial
  let failRead = false
  let failWrite = false
  globalThis.localStorage = {
    getItem() { if (failRead) throw new Error('denied'); return stored },
    setItem(_key, value) { if (failWrite) throw new Error('denied'); stored = value },
  }
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.window = new EventTarget()
  const slots = []
  let index = 0
  let pending = []
  globalThis.appearanceHooks = {
    useState(initialValue) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initialValue === 'function' ? initialValue() : initialValue
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || dependencies.some((value, i) => value !== previous.dependencies[i])) {
        pending.push(() => {
          previous?.cleanup?.()
          slots[current] = { dependencies, cleanup: effect() }
        })
      }
    },
  }
  return {
    render(enabled) {
      index = 0
      pending = []
      const result = useAppearance(enabled)
      pending.forEach((effect) => effect())
      return result
    },
    get stored() { return stored },
    failRead() { failRead = true },
    failWrite() { failWrite = true },
  }
}

test('preference is opt-in, persists, and follows administrator availability without being erased', () => {
  const app = harness()
  assert.equal(app.render(false).available, false)
  let view = app.render(true)
  assert.equal(view.modern, false)
  view.choose(true)
  view = app.render(true)
  assert.equal(app.stored, 'modern')
  assert.equal(document.documentElement.dataset.appearance, 'modern')
  assert.equal(app.render(false).available, false)
  assert.equal(document.documentElement.dataset.appearance, undefined)
  assert.equal(app.stored, 'modern')
  assert.equal(app.render(true).modern, true)
  assert.equal(document.documentElement.dataset.appearance, 'modern')
  app.render(true).choose(false)
  app.render(true)
  assert.equal(document.documentElement.dataset.appearance, undefined)
  assert.equal(app.stored, 'classic')
})

test('storage failures are reported without applying an unsaved preference', () => {
  const app = harness()
  app.failRead()
  assert.match(app.render(true).error, /okunamadı/)
  app.failWrite()
  app.render(true).choose(true)
  const view = app.render(true)
  assert.equal(view.modern, false)
  assert.match(view.error, /kaydedilemedi/)
  assert.equal(document.documentElement.dataset.appearance, undefined)
})

test('other tabs can change or clear the preference', () => {
  const app = harness('modern')
  app.render(true)
  const change = new Event('storage')
  Object.assign(change, { key: 'togetherly:appearance', newValue: 'classic' })
  window.dispatchEvent(change)
  assert.equal(app.render(true).modern, false)
  const clear = new Event('storage')
  Object.assign(clear, { key: null, newValue: null })
  window.dispatchEvent(clear)
  assert.equal(app.render(true).modern, false)
})

test('feature refresh failures retain the last confirmed appearance availability', async () => {
  const providerReact = moduleUrl(`
    export const createContext = (value) => ({ Provider: 'provider', value })
    export const useContext = (context) => context.value
    export const useCallback = (callback) => callback
    export const useState = (...args) => globalThis.providerHooks.useState(...args)
    export const useRef = (...args) => globalThis.providerHooks.useRef(...args)
    export const useEffect = (...args) => globalThis.providerHooks.useEffect(...args)
  `)
  const jsx = moduleUrl('export const jsx = (type, props) => ({type, props})')
  const api = moduleUrl('export const getSocialFeatures = () => globalThis.getFeatures()')
  const context = moduleUrl(`export const SocialFeaturesContext = { Provider: 'provider' }`)
  const providerSource = await readFile(new URL('../src/components/SocialFeaturesProvider.tsx', import.meta.url), 'utf8')
  const providerCompiled = ts.transpileModule(providerSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replaceAll('"react/jsx-runtime"', JSON.stringify(jsx))
    .replace("from 'react'", `from '${providerReact}'`)
    .replace("from '../lib/api'", `from '${api}'`)
    .replace("from '../lib/socialFeatures'", `from '${context}'`)
  const { SocialFeaturesProvider } = await import(moduleUrl(providerCompiled))
  const slots = []
  let index = 0
  let effect
  globalThis.providerHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = initial
      return [slots[current], (value) => { slots[current] = value }]
    },
    useRef(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = { current: initial }
      return slots[current]
    },
    useEffect(callback) {
      const current = index++
      if (!(current in slots)) { slots[current] = true; effect = callback }
    },
  }
  globalThis.window = Object.assign(new EventTarget(), { setInterval: () => 1, clearInterval: () => {} })
  let result = Promise.resolve({ 'modern-appearance': true })
  globalThis.getFeatures = () => result
  const render = () => { index = 0; return SocialFeaturesProvider({ children: null }).props.value }
  assert.equal(render().appearanceEnabled, false)
  const cleanup = effect()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(render().appearanceEnabled, true)
  result = Promise.reject(new Error('offline'))
  window.dispatchEvent(new Event('focus'))
  await new Promise((resolve) => setImmediate(resolve))
  const offline = render()
  assert.equal(offline.features, null)
  assert.equal(offline.appearanceEnabled, true)
  assert.equal(offline.error, 'offline')
  result = Promise.resolve({ 'modern-appearance': false })
  window.dispatchEvent(new Event('focus'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(render().appearanceEnabled, false)
  cleanup()
})
