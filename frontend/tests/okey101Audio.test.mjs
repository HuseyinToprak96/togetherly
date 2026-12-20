import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/okey101Audio.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { mergeTablePeers, mutedTableConnections } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('muting follows all of an opponent’s connections, including reconnects, without muting room peers', () => {
  const initial = [
    { accountId: 'opponent', connectionId: 'old' },
    { accountId: 'opponent', connectionId: 'second' },
    { accountId: 'partner', connectionId: 'partner-connection' },
  ]
  const reconnected = mergeTablePeers(initial, [
    { accountId: 'opponent', connectionId: 'new' },
    { accountId: 'partner', connectionId: 'partner-connection' },
  ])
  assert.deepEqual(mutedTableConnections(reconnected, ['opponent'], ['partner-connection']), ['old', 'second', 'new'])
  assert.deepEqual(mutedTableConnections(reconnected, [], ['partner-connection']), [])
  assert.deepEqual(mutedTableConnections(reconnected, ['opponent'], ['new']), ['old', 'second'])
})

test('a stream that arrives before its peer mapping stays silent until identified', () => {
  const peers = [{ accountId: 'other-opponent', connectionId: 'other' }]
  const active = ['other', 'incoming', 'member', 'hidden']
  assert.deepEqual(mutedTableConnections(peers, ['muted-opponent'], ['member'], active, ['hidden']), ['incoming'])
  const resolved = mergeTablePeers(peers, [{ accountId: 'muted-opponent', connectionId: 'incoming' }])
  assert.deepEqual(mutedTableConnections(resolved, ['muted-opponent'], ['member'], active, ['hidden']), ['incoming'])
  const differentOpponent = mergeTablePeers(peers, [{ accountId: 'another-opponent', connectionId: 'incoming' }])
  assert.deepEqual(mutedTableConnections(differentOpponent, ['muted-opponent'], ['member'], active, ['hidden']), [])
  assert.deepEqual(mutedTableConnections(peers, [], ['member'], active, ['hidden']), [])
})
