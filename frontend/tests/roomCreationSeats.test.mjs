import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/SeatCountSelect.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} }).outputText.replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
const { SeatCountSelect } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('seat selector offers one through twenty and returns the selected number', () => {
  let selected
  const control = SeatCountSelect({ value: 4, onChange: (value) => { selected = value } })
  const markup = renderToStaticMarkup(createElement(SeatCountSelect, { value: 4, onChange() {} }))
  assert.deepEqual([...markup.matchAll(/<option value="(\d+)"/g)].map((match) => Number(match[1])),
    Array.from({ length: 20 }, (_, index) => index + 1))
  assert.match(markup, /<option value="4" selected="">4<\/option>/)
  control.props.onChange({ target: { value: '1' } })
  assert.equal(selected, 1)
  control.props.onChange({ target: { value: '20' } })
  assert.equal(selected, 20)
})

test('Taboo selector disables fewer than four seats', () => {
  const markup = renderToStaticMarkup(createElement(SeatCountSelect, { value: 4, minimum: 4, onChange() {} }))
  assert.equal((markup.match(/disabled=""/g) ?? []).length, 3)
})

test('member and administrator creation use the selector with a four-seat default', async () => {
  const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const admin = await readFile(new URL('../src/components/AdminPublicRooms.tsx', import.meta.url), 'utf8')
  assert.match(lobby, /\[publicSeatCount, setPublicSeatCount\] = useState\(4\)/)
  assert.match(lobby, /<SeatCountSelect value=\{publicSeatCount\} onChange=\{setPublicSeatCount\}/)
  assert.match(admin, /\[seatCount, setSeatCount\] = useState\(4\)/)
  assert.match(admin, /<SeatCountSelect value=\{seatCount\} onChange=\{setSeatCount\}/)
  assert.match(admin, /setSeatCount\(4\)/)
})
