import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/minimizedRoomPosition.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { clampMinimizedRoomTop } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('keeps the movable room bar within the viewport, including after resizing', () => {
  assert.equal(clampMinimizedRoomTop(200, 800, 100), 200)
  assert.equal(clampMinimizedRoomTop(-50, 800, 100), 8)
  assert.equal(clampMinimizedRoomTop(750, 800, 100), 692)
  assert.equal(clampMinimizedRoomTop(600, 400, 100), 292)
  assert.equal(clampMinimizedRoomTop(10, 80, 100), 8)
})

const moduleUrl = (value) => `data:text/javascript;base64,${Buffer.from(value).toString('base64')}`
const react = moduleUrl(`
  export const useRef=(...a)=>globalThis.hooks.useRef(...a),useState=(...a)=>globalThis.hooks.useState(...a),
    useEffect=(...a)=>globalThis.hooks.useEffect(...a),useCallback=(...a)=>globalThis.hooks.useCallback(...a)
`)
const hookSource = await readFile(new URL('../src/lib/useMinimizedBarPosition.ts', import.meta.url), 'utf8')
const hookCompiled = ts.transpileModule(hookSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from 'react'", `from '${react}'`)
  .replace("from './minimizedRoomPosition'", `from '${moduleUrl(compiled)}'`)
const { useMinimizedBarPosition } = await import(moduleUrl(hookCompiled))

test('the shared room/call drag behavior supports touch, keyboard, cancellation and re-clamping after restore', () => {
  const slots = []
  let index = 0
  let effects = []
  globalThis.window = Object.assign(new EventTarget(), { innerHeight: 800 })
  globalThis.hooks = {
    useRef(value) {
      const current = index++
      if (!(current in slots)) slots[current] = { current: value }
      return slots[current]
    },
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = initial
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
    useCallback(fn) { return fn },
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || previous.enabled !== dependencies[0]) {
        effects.push(() => {
          previous?.cleanup?.()
          slots[current] = { enabled: dependencies[0], cleanup: effect() }
        })
      }
    },
  }
  let position
  const render = (enabled = true) => {
    index = 0
    effects = []
    position = useMinimizedBarPosition(enabled)
    effects.forEach((effect) => effect())
    return position
  }
  render().barRef.current = { offsetHeight: 80, getBoundingClientRect: () => ({ top: position.style?.top ?? 600 }) }
  const captures = []
  const pointer = { pointerId: 1, isPrimary: true, button: 0, clientY: 620,
    currentTarget: { setPointerCapture: (id) => captures.push(id) } }
  position.dragHandlers.onPointerDown(pointer)
  position.dragHandlers.onPointerMove({ ...pointer, clientY: 100 })
  assert.equal(render().style.top, 80)
  assert.deepEqual(captures, [1])
  position.dragHandlers.onPointerCancel(pointer)
  position.dragHandlers.onPointerMove({ ...pointer, clientY: 750 })
  assert.equal(render().style.top, 80)
  position.dragHandlers.onKeyDown({ key: 'ArrowDown', preventDefault() {} })
  assert.equal(render().style.top, 100)
  position.dragHandlers.onPointerDown(pointer)
  position.dragHandlers.onPointerMove({ ...pointer, clientY: 2000 })
  assert.equal(render().style.top, 712)
  render(false)
  assert.equal(position.style, undefined)
  window.innerHeight = 400
  render(true)
  assert.equal(render().style.top, 312)
  delete globalThis.window
})
