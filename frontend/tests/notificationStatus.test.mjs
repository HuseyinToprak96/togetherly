import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/notificationStatus.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { unreadNotificationIds } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('counts only notifications not recorded as seen, including new instances from the same sender', () => {
  const items = [
    { id: 'friend:alice:old' },
    { id: 'friend:alice:new' },
    { id: 'arrival:1' },
  ]
  const seen = new Set(['friend:alice:old'])
  assert.deepEqual(unreadNotificationIds(items, seen), ['friend:alice:new', 'arrival:1'])
  for (const id of unreadNotificationIds(items, seen)) seen.add(id)
  assert.deepEqual(unreadNotificationIds(items, seen), [])
  assert.deepEqual(unreadNotificationIds([...items, { id: 'poke:new' }], seen), ['poke:new'])
})
