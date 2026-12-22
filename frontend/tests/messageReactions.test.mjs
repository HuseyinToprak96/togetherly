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
  const onReact = (emoji) => selected.push(emoji)
  const picker = exports.MessageReactionPicker({ open: true, onReact })
  const counts = exports.MessageReactionCounts({ reactions: { one: '♥️', two: '♥️', three: '😄' }, onReact })
  assert.deepEqual(picker.props.children.map((button) => button.props.children), ['♥️', '😄', '😮', '🥲', '😡'])
  const active = counts.props.children.filter(Boolean)
  assert.equal(active.length, 2)
  assert.equal(active[0].props['aria-label'], 'Sevgi, 2 tepki')
  assert.equal(active[0].props.children[1].props.children, 2)
  assert.equal(active[1].props['aria-label'], 'Gülümseme, 1 tepki')
  assert.equal(active[1].props.children[1], false)
  picker.props.children[2].props.onClick()
  active[0].props.onClick()
  assert.deepEqual(selected, ['😮', '♥️'])
})

test('closed picker with no reactions does not display reaction controls', () => {
  assert.equal(exports.MessageReactionPicker({ open: false, onReact: () => {} }), false)
  assert.equal(exports.MessageReactionCounts({ reactions: null, onReact: () => {} }), false)
})
