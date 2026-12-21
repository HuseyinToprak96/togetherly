import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/roomLists.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { oneToOneRoomsForAccount } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('one-to-one rooms include owned and other visible rooms without duplicates', () => {
  const ownedRooms = [{ id: 'owned' }]
  const visibleRooms = [{ id: 'owned' }, { id: 'visible' }]

  assert.deepEqual(oneToOneRoomsForAccount(visibleRooms, ownedRooms), [{ id: 'owned' }, { id: 'visible' }])
})
