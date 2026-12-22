import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.gameFullscreenHooks.useState(...args)
  export const useEffect = (...args) => globalThis.gameFullscreenHooks.useEffect(...args)
`)
const jsx = moduleUrl('export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx')
const source = await readFile(new URL('../src/components/GameFullscreenButton.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replaceAll('"react/jsx-runtime"', JSON.stringify(jsx)).replace("from 'react'", `from '${react}'`)
const { GameFullscreenButton } = await import(moduleUrl(compiled))

function harness({ supported = true, fails = false } = {}) {
  const errors = []
  let active = true
  globalThis.document = Object.assign(new EventTarget(), {
    fullscreenEnabled: supported,
    fullscreenElement: null,
    documentElement: {
      async requestFullscreen() {
        if (fails) throw new Error('denied')
        document.fullscreenElement = this
        document.dispatchEvent(new Event('fullscreenchange'))
      },
    },
    async exitFullscreen() {
      document.fullscreenElement = null
      document.dispatchEvent(new Event('fullscreenchange'))
    },
  })
  const slots = []
  let index = 0
  let effects = []
  globalThis.gameFullscreenHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
      return [slots[current], (value) => { slots[current] = value }]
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
    index = 0
    effects = []
    const tree = GameFullscreenButton({ active, onError: (message) => errors.push(message) })
    for (const effect of effects) effect()
    return tree
  }
  render()
  return { render, errors, setActive: (value) => { active = value }, cleanup: () => slots.forEach((slot) => slot?.cleanup?.()) }
}

test('game fullscreen follows browser entry, exit and escape', async () => {
  const app = harness()
  assert.equal(app.render().props.disabled, false)
  app.render().props.onClick()
  await Promise.resolve()
  assert.equal(app.render().props['aria-label'], 'Tam ekrandan çık')
  app.setActive(false)
  assert.equal(app.render().props['aria-label'], 'Tam ekrandan çık')
  await document.exitFullscreen()
  assert.equal(app.render(), null)
  app.setActive(true)
  assert.equal(app.render().props['aria-label'], 'Oyunu tam ekran yap')
  app.render().props.onClick()
  await Promise.resolve()
  app.render().props.onClick()
  await Promise.resolve()
  assert.equal(document.fullscreenElement, null)
  app.cleanup()
})

test('unsupported and rejected fullscreen requests are surfaced', async () => {
  const unsupported = harness({ supported: false })
  assert.equal(unsupported.render().props.disabled, true)
  assert.match(unsupported.render().props.title, /desteklemiyor/)
  unsupported.cleanup()

  const rejected = harness({ fails: true })
  const originalError = console.error
  console.error = () => {}
  try {
    rejected.render().props.onClick()
    await Promise.resolve()
    assert.match(rejected.errors[0], /Tam ekran değiştirilemedi/)
  } finally {
    console.error = originalError
    rejected.cleanup()
  }
})
