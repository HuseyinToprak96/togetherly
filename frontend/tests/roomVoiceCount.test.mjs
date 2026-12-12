import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/RoomVoiceCount.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
const { RoomVoiceCount, RoomCardCounts } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('voice count shows occupied and total seats, including empty rooms', () => {
  for (const [count, expected] of [[0, '0/4'], [2, '2/4']]) {
    const markup = renderToStaticMarkup(createElement(RoomVoiceCount, { count, capacity: 4 }))
    assert.match(markup, new RegExp(`aria-label="${expected} seste"`))
    assert.match(markup, new RegExp(`>${expected}</span>`))
  }
})

test('rooms without seats show only the voice count', () => {
  const markup = renderToStaticMarkup(createElement(RoomVoiceCount, { count: 2, capacity: null }))
  assert.match(markup, /aria-label="2 seste"/)
  assert.doesNotMatch(markup, /2\/\d/)
})

test('room cards show voice and listener counts with icons, without visible labels', () => {
  const markup = renderToStaticMarkup(createElement(RoomCardCounts, { voiceCount: 0, voiceCapacity: 4, listenerCount: 5 }))
  assert.match(markup, /aria-label="0\/4 seste"/)
  assert.match(markup, /aria-label="5 dinleyici"/)
  assert.equal((markup.match(/<svg /g) ?? []).length, 2)
  assert.match(markup, />0\/4<\/span>/)
  assert.match(markup, />5<\/span>/)
  assert.doesNotMatch(markup, />[^<]*(?:seste|dinleyici|kişi içeride)/)
})
