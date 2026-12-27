import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.displayHooks.useState(...args)
  export const useRef = (...args) => globalThis.displayHooks.useRef(...args)
  export const useEffect = (...args) => globalThis.displayHooks.useEffect(...args)
`)
const jsx = moduleUrl('export const Fragment = "fragment"; export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx')
const portal = moduleUrl('export const createPortal = (children) => children')
const capacitor = moduleUrl('export const Capacitor = { isNativePlatform: () => globalThis.nativeApp }')
const source = await readFile(new URL('../src/components/AppDisplayControls.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replaceAll('"react/jsx-runtime"', JSON.stringify(jsx))
  .replace("from 'react'", `from '${react}'`)
  .replace("from 'react-dom'", `from '${portal}'`)
  .replace("from './TransientError'", "from 'data:text/javascript,export function TransientError(props){return props.children}'")
  .replace("from '../lib/appIdentity'", "from 'data:text/javascript,export function useAppName(){return %22MIMO%22}'")
  .replace("from '@capacitor/core'", `from '${capacitor}'`)
const { AppDisplayControls } = await import(moduleUrl(compiled))

test('the display-control portal host is available only on the lobby rooms tab', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('Lobby.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const find = (node) => {
    if (ts.isBinaryExpression(node) && ts.isJsxSelfClosingElement(node.right) &&
      node.right.attributes.properties.some((attribute) => ts.isJsxAttribute(attribute) &&
        attribute.name.text === 'ref' && attribute.initializer?.getText(tree) === '{displayHostRef}')) return node
    return ts.forEachChild(node, find)
  }
  const expression = find(tree)
  assert.ok(expression)
  const render = new Function('React', 'visibleTab', 'displayHostRef', ts.transpileModule(`return (${expression.getText(tree)});`, {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  }).outputText)
  const react = { createElement: (type, props) => ({ type, props }) }
  const ref = () => {}
  assert.equal(render(react, 'rooms', ref).props.ref, ref)
  assert.equal(render(react, 'messages', ref), false)
  assert.equal(render(react, 'profile', ref), false)
})

function harness({ native = false, fullscreenFails = false } = {}) {
  globalThis.nativeApp = native
  const registrations = []
  const displayMode = Object.assign(new EventTarget(), { matches: false })
  globalThis.window = Object.assign(new EventTarget(), {
    isSecureContext: true,
    matchMedia: () => displayMode,
  })
  let requests = 0
  let exits = 0
  globalThis.document = Object.assign(new EventTarget(), {
    fullscreenEnabled: true,
    fullscreenElement: null,
    documentElement: {
      async requestFullscreen() {
        requests++
        if (fullscreenFails) throw new Error('denied')
        document.fullscreenElement = this
        document.dispatchEvent(new Event('fullscreenchange'))
      },
    },
    async exitFullscreen() {
      exits++
      document.fullscreenElement = null
      document.dispatchEvent(new Event('fullscreenchange'))
    },
  })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    serviceWorker: { register: async (url) => { registrations.push(url) } },
  } })
  let open = false
  const dialog = { showModal() { open = true }, close() { open = false } }
  const slots = []
  let index = 0
  let effects = []
  const hooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = initial
      return [slots[current], (value) => { slots[current] = value }]
    },
    useRef(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = { current: current === 0 ? dialog : initial }
      return slots[current]
    },
    useEffect(effect) {
      const current = index++
      if (!(current in slots)) {
        slots[current] = {}
        effects.push(() => { slots[current].cleanup = effect() })
      }
    },
  }
  const render = () => {
    globalThis.displayHooks = hooks
    index = 0
    effects = []
    const tree = AppDisplayControls({ host: {} })
    for (const effect of effects) effect()
    return tree
  }
  const nodes = (tree) => !tree || typeof tree !== 'object' ? []
    : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)]
  const button = (label) => {
    const found = nodes(render()).find((node) => node.type === 'button' && node.props.children === label)
    assert.ok(found, `Missing button: ${label}`)
    return found.props.onClick
  }
  const text = () => JSON.stringify(render())
  render()
  return {
    render, button, text, registrations,
    hasButton(label) { return nodes(render()).some((node) => node.type === 'button' && node.props.children === label) },
    get open() { return open },
    get requests() { return requests },
    get exits() { return exits },
    cleanup() { for (const slot of slots) slot?.cleanup?.() },
  }
}

test('fullscreen follows browser state, exits and reports rejected requests', async () => {
  let app = harness()
  await app.button('Tam ekranı aç')()
  assert.equal(app.requests, 1)
  await app.button('Tam ekrandan çık')()
  assert.equal(app.exits, 1)
  app.cleanup()

  app = harness({ fullscreenFails: true })
  const originalError = console.error
  const errors = []
  console.error = (...args) => errors.push(args)
  try {
    await app.button('Tam ekranı aç')()
    assert.equal(app.open, true)
    assert.match(app.text(), /Tarayıcı tam ekran değişikliğine izin vermedi/)
    assert.equal(errors.length, 1)
  } finally {
    console.error = originalError
    app.cleanup()
  }
})

test('install prompt is user-triggered, consumed once and removed on cleanup', async () => {
  const app = harness()
  assert.deepEqual(app.registrations, ['/message-notifications-sw.js'])
  let prompted = 0
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: async () => { prompted++ },
    userChoice: Promise.resolve({ outcome: 'dismissed' }),
  })
  window.dispatchEvent(event)
  assert.equal(event.defaultPrevented, true)
  assert.equal(prompted, 0)
  const install = app.button('Uygulamayı yükle')
  await install()
  await install()
  assert.equal(prompted, 1)
  assert.equal(app.hasButton('Uygulamayı yükle'), false)
  app.cleanup()
  const later = new Event('beforeinstallprompt', { cancelable: true })
  window.dispatchEvent(later)
  assert.equal(later.defaultPrevented, false)
})

test('standalone mode hides install instructions; native apps do not register a web worker', () => {
  const app = harness()
  window.matchMedia().matches = true
  window.matchMedia().dispatchEvent(new Event('change'))
  assert.match(app.text(), /MIMO uygulama görünümünde açık/)
  assert.doesNotMatch(app.text(), /iPhone/)
  app.cleanup()
  const native = harness({ native: true })
  assert.equal(native.render(), null)
  assert.deepEqual(native.registrations, [])
  native.cleanup()
})
