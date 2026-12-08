import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/season.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { getSeason } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('selects the northern-hemisphere season at each month boundary', () => {
  const seasons = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter']
  seasons.forEach((season, month) => {
    assert.equal(getSeason(new Date(2026, month, 1, 0, 0)), season)
    assert.equal(getSeason(new Date(2026, month + 1, 0, 23, 59)), season)
  })
  assert.equal(getSeason(new Date(2028, 1, 29)), 'winter')
  assert.equal(getSeason(new Date(2027, 0, 1)), 'winter')
})
