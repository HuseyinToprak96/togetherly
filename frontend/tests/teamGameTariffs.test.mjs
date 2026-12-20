import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
const start = source.indexOf('type TeamGameTariffResponse =')
const end = source.indexOf('export const getOkey101Settings', start)
assert.ok(start >= 0 && end > start)
const compiled = ts.transpileModule(source.slice(start, end), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replaceAll('export const ', 'const ')

test('team game prices use the API camelCase fields and map them to game IDs', async () => {
  const calls = []
  const request = async (path, options) => {
    calls.push({ path, options })
    return { batak: 1, pisti: 2, drawGuess: 3, teamQuiz: 4, teamLudo: 5, wordChain: 6 }
  }
  const api = new Function('request', `${compiled}; return { getPrivateTeamGameTariffs, setPrivateTeamGameTariffs }`)(request)
  const prices = await api.getPrivateTeamGameTariffs()
  assert.deepEqual(prices, { batak: 1, pisti: 2, 'draw-guess': 3, 'team-quiz': 4, 'team-ludo': 5, 'word-chain': 6 })
  assert.deepEqual(await api.setPrivateTeamGameTariffs(prices), prices)
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    batak: 1, pisti: 2, drawGuess: 3, teamQuiz: 4, teamLudo: 5, wordChain: 6,
  })
})
