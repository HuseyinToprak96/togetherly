import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/coopGame.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { initialCoopPlayer, stepCoopPlayer } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('moves and jumps the local character using its controls', () => {
  const player = initialCoopPlayer(0, true)
  const result = stepCoopPlayer(player, initialCoopPlayer(1), 0.016, { left: false, right: true, jump: true }, true, 0)
  assert.ok(result.player.x > player.x)
  assert.ok(result.player.y < player.y)
  assert.equal(result.player.grounded, false)
})

test('returns a character to its own start after entering the wrong element pool', () => {
  const player = { ...initialCoopPlayer(1, true), x: 340, y: 419, velocityY: 100, grounded: false }
  const result = stepCoopPlayer(player, initialCoopPlayer(0), 0.02, { left: false, right: false, jump: false }, false, 1)
  assert.equal(result.died, true)
  assert.equal(result.player.x, 895)
  assert.equal(result.player.y, 420)
  assert.equal(result.player.ready, true)
})

test('unlocks only when both element players stand on their matching switches', () => {
  const ember = { ...initialCoopPlayer(0, true), x: 420, y: 255, grounded: true }
  const flow = { ...initialCoopPlayer(1, true), x: 540, y: 255, grounded: true }
  const aligned = stepCoopPlayer(ember, flow, 0.016, { left: false, right: false, jump: false }, true, 0)
  const misaligned = stepCoopPlayer(ember, { ...flow, x: 510 }, 0.016, { left: false, right: false, jump: false }, true, 0)
  assert.equal(aligned.player.gateUnlocked, true)
  assert.equal(misaligned.player.gateUnlocked, false)
})

test('the closed gate blocks crossing until the paired switches unlock it', () => {
  const ember = { ...initialCoopPlayer(0, true), x: 456, y: 255, grounded: true }
  const locked = stepCoopPlayer(ember, initialCoopPlayer(1), 0.05, { left: false, right: true, jump: false }, true, 0)
  const open = stepCoopPlayer({ ...ember, gateUnlocked: true }, initialCoopPlayer(1), 0.05, { left: false, right: true, jump: false }, true, 0)
  assert.equal(locked.player.x, 456)
  assert.ok(open.player.x > 456)
})

test('marks the team complete only after both players reach the open exit', () => {
  const ember = { ...initialCoopPlayer(0, true), x: 920, y: 255, gateUnlocked: true }
  const flow = { ...initialCoopPlayer(1, true), x: 930, y: 255, gateUnlocked: true }
  assert.equal(stepCoopPlayer(ember, flow, 0.016, { left: false, right: false, jump: false }, true, 0).player.won, true)
})
