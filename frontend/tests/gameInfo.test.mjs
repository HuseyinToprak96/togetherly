import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/GameInfo.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace(/import\s+['"]\.\/GameInfo\.css['"];?\s*/, '')
const { GameInfo } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('every team game exposes readable rules in an accessible info panel', () => {
  for (const game of ['batak', 'pisti', 'drawguess', 'quiz', 'ludo', 'wordchain']) {
    const markup = renderToStaticMarkup(createElement(GameInfo, { game }))
    assert.match(markup, /<details class="game-info">/)
    assert.match(markup, /Nasıl oynanır\?/)
    assert.match(markup, /role="region"/)
    assert.match(markup, /<ol>/)
  }
})
