import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.transientHooks.useState(...args)
  export const useRef = (...args) => globalThis.transientHooks.useRef(...args)
  export const useEffect = (...args) => globalThis.transientHooks.useEffect(...args)
`)
const source = await readFile(new URL('../src/components/TransientError.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
const { TransientError } = await import(moduleUrl(compiled))

test('error disappears after three seconds and dismisses its owner state', () => {
  let visible = true
  let callback
  let delay
  let dismissed = 0
  globalThis.window = {
    dispatchEvent() {},
    setTimeout(fn, ms) { callback = fn; delay = ms; return 42 },
    clearTimeout(id) { assert.equal(id, 42) },
  }
  const cleanups = []
  globalThis.transientHooks = {
    useState() { return [visible, (value) => { visible = value }] },
    useRef(value) { return { current: value } },
    useEffect(effect) { const cleanup = effect(); if (cleanup) cleanups.push(cleanup) },
  }
  const element = TransientError({ message: 'Oda bulunamadı', children: 'Hata', onDismiss: () => dismissed++ })
  const rendered = element.type(element.props)
  assert.equal(rendered.type, 'div')
  assert.equal(rendered.props.className, 'transient-error')
  assert.equal(rendered.props.children[0], 'Hata')
  const dismissButton = rendered.props.children[1]
  assert.equal(dismissButton.props['aria-label'], 'Bildirimi kapat')
  assert.equal(delay, 3000)
  callback()
  assert.equal(visible, false)
  assert.equal(dismissed, 1)
  cleanups.forEach((cleanup) => cleanup())
  assert.equal(TransientError({ message: null, children: 'Hata' }), null)
  assert.notEqual(TransientError({ message: 'Bir hata', children: '' }).key,
    TransientError({ message: 'Başka bir hata', children: '' }).key)
  delete globalThis.window
  delete globalThis.transientHooks
})

test('dismiss button closes the error and cancels its timeout', () => {
  let visible = true
  let cleared = false
  let dismissed = 0
  globalThis.window = {
    dispatchEvent() {},
    setTimeout() { return 42 },
    clearTimeout(id) { assert.equal(id, 42); cleared = true },
  }
  globalThis.transientHooks = {
    useState() { return [visible, (value) => { visible = value }] },
    useRef(value) { return { current: value } },
    useEffect(effect) { effect() },
  }
  const element = TransientError({ message: 'İşlem başarısız', children: 'Hata', onDismiss: () => dismissed++ })
  const rendered = element.type(element.props)
  const dismissButton = rendered.props.children[1]
  dismissButton.props.onClick({ stopPropagation() {} })
  assert.equal(visible, false)
  assert.equal(cleared, true)
  assert.equal(dismissed, 1)
  delete globalThis.window
  delete globalThis.transientHooks
})
