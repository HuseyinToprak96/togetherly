import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/publicRoomThemes.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { publicRoomTheme } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('listening room has headphones without changing other music rooms or category selection', () => {
  const listeningRoom = 'c0000000-0000-0000-0000-000000000003'
  assert.equal(publicRoomTheme('Müzik', listeningRoom).icon, '🎧')
  assert.equal(publicRoomTheme('Müzik', 'c0000000-0000-0000-0000-000000000004').icon, '♫')
  assert.equal(publicRoomTheme('Dinleme', 'another-room').icon, '🎧')
  assert.equal(publicRoomTheme('İlişkiler', listeningRoom).icon, '♡')
})
