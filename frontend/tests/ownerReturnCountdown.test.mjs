import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/ownerReturnCountdown.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { ownerReturnSeconds } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('founder countdown stays at zero until the server confirms the transfer', () => {
  assert.equal(ownerReturnSeconds(30000, 19999), null)
  assert.equal(ownerReturnSeconds(30000, 20000), 10)
  assert.equal(ownerReturnSeconds(30000, 20001), 10)
  assert.equal(ownerReturnSeconds(30000, 29000), 1)
  assert.equal(ownerReturnSeconds(30000, 29999), 1)
  assert.equal(ownerReturnSeconds(30000, 30000), 0)
  assert.equal(ownerReturnSeconds(30000, 35000), 0)
})
