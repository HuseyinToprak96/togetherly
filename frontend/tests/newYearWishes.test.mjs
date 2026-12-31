import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/newYearWishes.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { NEW_YEAR_WISHES, randomNewYearWishIndex } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')

test('New Year popup has fifty unique wishes and randomly changes on every open', async () => {
  assert.equal(NEW_YEAR_WISHES.length, 50)
  assert.equal(new Set(NEW_YEAR_WISHES.map((wish) => wish.text)).size, 50)
  assert.ok(NEW_YEAR_WISHES.every((wish) => wish.icon && wish.text.length > 20))
  assert.equal(randomNewYearWishIndex(null, () => 0.5), 25)
  assert.equal(randomNewYearWishIndex(25, () => 0.5), 26)
  assert.equal(randomNewYearWishIndex(49, () => 0.99), 0)
  assert.ok(lobby.includes('dialog.showModal()'))
  assert.ok(lobby.includes('onClick={showNewYearWish}'))
  assert.ok(lobby.includes('reserveMemberRow'))
  assert.ok(lobby.includes("MIMO'DAN SANA · 2027"))
  assert.ok(lobby.includes('randomNewYearWishIndex(current)'))
  const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  assert.match(css, /\.public-room-hero \.private-room-members-wrap \{ height: 68px; min-height: 68px; \}/)
  assert.match(css, /\.public-rooms-intro \{[^}]*margin: 8px 0 10px;/)
})
