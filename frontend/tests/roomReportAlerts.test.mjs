import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/roomReportAlerts.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { requiresRoomAttention } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)

test('room alert requires at least half the current participants', () => {
  assert.equal(requiresRoomAttention(0, 0), false)
  assert.equal(requiresRoomAttention(1, 3), false)
  assert.equal(requiresRoomAttention(2, 4), true)
  assert.equal(requiresRoomAttention(2, 3), true)
})
