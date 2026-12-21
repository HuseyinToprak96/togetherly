import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/RoomLikeReaction.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
const { RoomLikeButton, RoomLikeEffects } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('like control is a red heart with double-tap instructions and a two-second rising effect', () => {
  const button = renderToStaticMarkup(createElement(RoomLikeButton, {
    targetConnectionId: 'target', likeCount: 2, disabled: false, onLike() {},
  }))
  const effect = renderToStaticMarkup(createElement(RoomLikeEffects, {
    effects: [{ id: 'like-1', targetConnectionId: 'target' }], targetConnectionId: 'target',
  }))
  assert.match(button, /Yeni beğeni göndermek için kalbe iki kez tıkla/)
  assert.match(button, /room-like-button/)
  assert.match(button, /2 beğeni/)
  assert.match(effect, /class="room-like-effect"/)
  assert.match(styles, /animation: room-like-rise 2s ease-out forwards/)
})
