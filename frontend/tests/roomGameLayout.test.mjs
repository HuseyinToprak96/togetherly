import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const roomSource = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const cssSource = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')

test('active games apply the full room game layout for every supported game mode', () => {
  assert.match(roomSource, /const roomGameActive = Boolean/)
  assert.match(roomSource, /roomGameActive \? ' room-game-active' : ''/)
  assert.match(roomSource, /tabooActive/)
  assert.match(roomSource, /privateTeamGame && Boolean\(state\.teamGame\)/)
  assert.match(roomSource, /state\.activeGame === 'element-parkour'/)
  assert.match(roomSource, /state\.activeGame === 'backgammon'/)
  assert.match(roomSource, /state\.activeGame === 'memory-match'/)
  assert.match(roomSource, /state\.activeGame === 'okey101'/)
  assert.match(roomSource, /pairTableActive/)
})

test('game layout gives the table area full available room width and height', () => {
  assert.match(cssSource, /\.app-shell\.room-game-active/)
  assert.match(cssSource, /\.room-game-active \.room-content/)
  assert.match(cssSource, /height: 100%;/)
  assert.match(cssSource, /\.room-game-active \.room-content > \.private-team-game-room/)
})
