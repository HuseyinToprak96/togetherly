import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/minimizedRoomPosition.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { clampMinimizedRoomTop } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('keeps the movable room bar within the viewport, including after resizing', () => {
  assert.equal(clampMinimizedRoomTop(200, 800, 100), 200)
  assert.equal(clampMinimizedRoomTop(-50, 800, 100), 8)
  assert.equal(clampMinimizedRoomTop(750, 800, 100), 692)
  assert.equal(clampMinimizedRoomTop(600, 400, 100), 292)
  assert.equal(clampMinimizedRoomTop(10, 80, 100), 8)
})
