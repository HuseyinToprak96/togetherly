import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/roomChatUnread.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { roomChatUnreadReducer } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('counts new messages until the room chat is read, including beyond the displayed history', () => {
  const incoming = { type: 'message', message: { connectionId: 'other' }, ownConnectionId: 'me', visible: false }
  let count = 0
  for (let i = 0; i < 250; i++) count = roomChatUnreadReducer(count, incoming)
  assert.equal(count, 250)
  assert.equal(roomChatUnreadReducer(count, { ...incoming, visible: true }), 250)
  assert.equal(roomChatUnreadReducer(count, { ...incoming, message: { connectionId: 'me' } }), 250)
  assert.equal(roomChatUnreadReducer(count, { ...incoming, message: { connectionId: 'other', system: true } }), 250)
  count = roomChatUnreadReducer(count, { type: 'read' })
  assert.equal(count, 0)
  assert.equal(roomChatUnreadReducer(count, incoming), 1)
})
