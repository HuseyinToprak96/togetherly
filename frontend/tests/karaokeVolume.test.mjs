import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/karaokeVolume.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { createKaraokeVolume } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('karaoke volume is local and restores the original player volume on exit', () => {
  let volume = 70
  const player = { getVolume: () => volume, setVolume: (value) => { volume = value } }
  const apply = createKaraokeVolume()
  apply(player, true, 25)
  assert.equal(volume, 25)
  apply(player, true, 40)
  assert.equal(volume, 40)
  apply(player, false, 40)
  assert.equal(volume, 70)
  apply(player, true, 20)
  apply(player, false, 20)
  assert.equal(volume, 70)
})

test('ready and unavailable players do not keep a stale volume after leaving', () => {
  let volume = 60
  const player = { getVolume: () => volume, setVolume: (value) => { volume = value } }
  const apply = createKaraokeVolume()
  apply(null, true, 25)
  apply(player, true, 25)
  assert.equal(volume, 25)
  apply(null, false, 25)
  volume = 90
  apply(player, false, 25)
  assert.equal(volume, 90)
})
