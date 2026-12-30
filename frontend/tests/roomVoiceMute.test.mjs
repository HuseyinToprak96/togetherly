import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/roomVoiceMute.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { mutedVoiceConnections } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('reports and local mutes silence only their matching accounts', () => {
  const peers = [
    { connectionId: 'reported', accountId: '12345678-1234-1234-1234-123456789abc' },
    { connectionId: 'reported-again', accountId: '12345678123412341234123456789ABC' },
    { connectionId: 'locally-muted', accountId: 'local' },
    { connectionId: 'other', accountId: 'other' },
    { connectionId: 'guest' },
  ]
  const reports = new Set(['12345678123412341234123456789abc'])
  const local = new Set(['local'])
  assert.deepEqual(mutedVoiceConnections(peers, reports, local, true),
    ['reported', 'reported-again', 'locally-muted'])
  assert.deepEqual(mutedVoiceConnections(peers, reports, local, false), ['reported', 'reported-again'])
  assert.deepEqual(mutedVoiceConnections(peers, new Set(), local, true), ['locally-muted'])
  assert.deepEqual(mutedVoiceConnections(peers, new Set(), new Set(), true), [])
})
