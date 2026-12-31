import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/minimizedMicrophone.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { canToggleMinimizedMicrophone } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('minimized microphone can always be turned off but only enabled when permitted', () => {
  assert.equal(canToggleMinimizedMicrophone(true, false, true), true)
  assert.equal(canToggleMinimizedMicrophone(false, false, true), false)
  assert.equal(canToggleMinimizedMicrophone(false, true, true), true)
  assert.equal(canToggleMinimizedMicrophone(true, true, false), false)
})
