import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const reactStub = `data:text/javascript;base64,${Buffer.from(`
  let refs = [], index = 0
  export function reset() { refs = []; index = 0 }
  export function render() { index = 0 }
  export function useRef(initial) { return refs[index++] ??= { current: initial } }
  export function useCallback(callback) { return callback }
  export function useLayoutEffect(callback) { callback() }
  export function useEffect() {}
  export function useState(initial) {
    const state = refs[index++] ??= { current: initial }
    return [state.current, (next) => { state.current = typeof next === 'function' ? next(state.current) : next }]
  }
`).toString('base64')}`
const react = await import(reactStub)
const source = await readFile(new URL('../src/lib/useTyping.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from 'react'", `from '${reactStub}'`)
const { useTypingSender, useTypingState } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
globalThis.window = globalThis
const flush = () => new Promise((resolve) => setImmediate(resolve))

test('typing indicators track each participant and remove only the person who stopped', () => {
  react.reset()
  react.render()
  let state = useTypingState()
  state.update('connection-1', 'Ahmet', true)
  state.update('connection-2', 'Ayşe', true)
  react.render()
  state = useTypingState()
  assert.deepEqual(state.names, ['Ahmet', 'Ayşe'])
  state.update('connection-1', 'Ahmet', false)
  react.render()
  state = useTypingState()
  assert.deepEqual(state.names, ['Ayşe'])
})

test('typing start and stop stay ordered and retain the original conversation', async () => {
  react.reset()
  const events = []
  let finish
  const first = (value) => {
    events.push(['first', value])
    return value ? new Promise((resolve) => { finish = resolve }) : Promise.resolve()
  }
  const second = (value) => { events.push(['second', value]); return Promise.resolve() }
  const errors = []
  react.render()
  let sender = useTypingSender(first, (error) => errors.push(error))
  sender.change(true)
  await flush()
  sender.stop()
  react.render()
  sender = useTypingSender(second, (error) => errors.push(error))
  sender.change(true)
  sender.stop()
  await flush()
  assert.deepEqual(events, [['first', true]])
  finish()
  await flush()
  assert.deepEqual(events, [['first', true], ['first', false], ['second', true], ['second', false]])
  assert.deepEqual(errors, [])
})

test('a failed typing notification is surfaced without blocking the next status', async () => {
  react.reset()
  const events = []
  const errors = []
  react.render()
  const sender = useTypingSender((value) => {
    events.push(value)
    return value ? Promise.reject(new Error('unavailable')) : Promise.resolve()
  }, (error) => errors.push(error.message))
  sender.change(true)
  sender.stop()
  await flush()
  assert.deepEqual(events, [true, false])
  assert.deepEqual(errors, ['unavailable'])
})
