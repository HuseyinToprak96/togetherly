import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/avatars.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace('from \'react\'', `from '${import.meta.resolve('react')}'`)
const { AVATAR_OPTIONS, Avatar, AvatarSettingsContext, DEFAULT_AVATAR_ID, avatarIdForDisplay } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('new avatar can be selected without changing existing fallback avatars', () => {
  assert.ok(AVATAR_OPTIONS.some((option) => option.id === 'pink-cat'))
  assert.equal(avatarIdForDisplay('pink-cat', 'Ali'), 'pink-cat')
  assert.equal(avatarIdForDisplay(null, 'Ali'), 'owl')
  assert.equal(avatarIdForDisplay(null, 'Zeynep'), 'alien')
  assert.equal(avatarIdForDisplay('unknown', 'Ahmet'), 'whale')
})

test('new avatar renders independently when shown more than once', () => {
  const markup = renderToStaticMarkup(createElement(Fragment, null,
    createElement(Avatar, { avatarId: 'pink-cat', name: 'A' }),
    createElement(Avatar, { avatarId: 'pink-cat', name: 'B' }),
  ))
  assert.equal((markup.match(/viewBox="0 0 100 100"/g) ?? []).length, 2)
  const gradientIds = [...markup.matchAll(/<linearGradient id="([^"]+)"/g)].map((match) => match[1])
  assert.equal(new Set(gradientIds).size, 2)
  for (const id of gradientIds) assert.ok(markup.includes(`url(#${id})`))
})

test('superhero avatars are selectable and each has a distinct rendering', () => {
  const ids = ['hero-star', 'hero-lightning', 'hero-moon', 'hero-nature']
  const renderings = ids.map((id) => {
    assert.ok(AVATAR_OPTIONS.some((option) => option.id === id))
    assert.equal(avatarIdForDisplay(id, 'Ali'), id)
    const markup = renderToStaticMarkup(createElement(Avatar, { avatarId: id, name: 'Ali' }))
    assert.match(markup, /viewBox="0 0 100 100"/)
    return markup
  })
  assert.equal(new Set(renderings).size, ids.length)
})

test('additional characters can be selected and render their own artwork', () => {
  const ids = ['astronaut', 'wizard', 'pirate', 'ghost', 'bee', 'mushroom', 'octopus']
  const renderings = ids.map((id) => {
    assert.ok(AVATAR_OPTIONS.some((option) => option.id === id))
    assert.equal(avatarIdForDisplay(id, 'Ali'), id)
    return renderToStaticMarkup(createElement(Avatar, { avatarId: id, name: 'Ali' }))
  })
  assert.equal(new Set(renderings).size, ids.length)
})

test('removed avatars display the system default except in admin previews', () => {
  const render = (id, showRemoved = false) => renderToStaticMarkup(createElement(
    AvatarSettingsContext.Provider,
    { value: { removed: { bee: true }, error: null } },
    createElement(Avatar, { avatarId: id, name: 'Ali', showRemoved }),
  ))
  assert.equal(render('bee'), render(DEFAULT_AVATAR_ID))
  assert.notEqual(render('bee', true), render(DEFAULT_AVATAR_ID))
  assert.notEqual(render('cat'), render(DEFAULT_AVATAR_ID))
})
