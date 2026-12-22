import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/MessageReactions.tsx', import.meta.url), 'utf8')
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
const exports = {}
new Function('require', 'exports', code)(createRequire(import.meta.url), exports)

test('reaction picker offers five choices and existing counts remain actionable', () => {
  const selected = []
  const view = exports.MessageReactions({
    open: true, reactions: { one: '♥️', two: '♥️', three: '😄' }, onReact: (emoji) => selected.push(emoji),
  })
  const [picker, counts] = view.props.children
  assert.deepEqual(picker.props.children.map((button) => button.props.children), ['♥️', '😄', '😮', '🥲', '😡'])
  const active = counts.props.children.filter(Boolean)
  assert.equal(active.length, 2)
  assert.equal(active[0].props['aria-label'], 'Sevgi, 2 tepki')
  picker.props.children[2].props.onClick()
  active[0].props.onClick()
  assert.deepEqual(selected, ['😮', '♥️'])
})

test('closed picker with no reactions does not display reaction controls', () => {
  const view = exports.MessageReactions({ open: false, reactions: null, onReact: () => {} })
  assert.ok(view.props.children.every((child) => !child))
})
