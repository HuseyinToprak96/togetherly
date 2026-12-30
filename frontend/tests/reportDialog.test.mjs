import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { iconsModule } from './helpers/icons.mjs'

const source = await readFile(new URL('../src/components/ReportDialog.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from './Icons'", `from '${iconsModule}'`)
const { ReportDialog } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('report dialog offers predefined reasons and requires a selection', () => {
  const markup = renderToStaticMarkup(createElement(ReportDialog, {
    name: 'Deniz', busy: false, error: null, onSubmit: () => {}, onCancel: () => {},
  }))
  for (const reason of ['Uygunsuz davranış', 'Uygunsuz kullanıcı adı', '18 yaşından küçük', 'Spam veya reklam', 'Diğer'])
    assert.ok(markup.includes(reason))
  assert.doesNotMatch(markup, /<textarea/)
  assert.match(markup, /disabled="">Rapor gönder/)
})
