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

test('New Year popup has twenty unique wishes and randomly changes on every open', () => {
  assert.equal(NEW_YEAR_WISHES.length, 20)
  assert.equal(new Set(NEW_YEAR_WISHES.map((wish) => wish.text)).size, 20)
  assert.ok(NEW_YEAR_WISHES.every((wish) => wish.icon && wish.text.length > 20))
  assert.equal(randomNewYearWishIndex(null, () => 0.5), 10)
  assert.equal(randomNewYearWishIndex(10, () => 0.5), 11)
  assert.equal(randomNewYearWishIndex(19, () => 0.99), 0)
  assert.ok(lobby.includes('dialog.showModal()'))
  assert.ok(lobby.includes('onClick={showNewYearWish}'))
  assert.ok(lobby.includes('randomNewYearWishIndex(current)'))
})
