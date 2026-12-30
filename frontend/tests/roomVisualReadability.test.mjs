import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const roomStyles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const pairStyles = await readFile(new URL('../src/components/PairGameLobby.css', import.meta.url), 'utf8')

test('themed room seats keep stronger surfaces in dark and light themes', () => {
  assert.match(roomStyles, /\.public-room-themed \.cinema-seat \{ background-color: rgba\(32,33,39,\.58\); \}/)
  assert.match(roomStyles, /:root\[data-app-theme="day"\] \.public-room-themed \.cinema-seat \{ background-color: rgba\(232,229,224,\.62\); \}/)
  assert.match(roomStyles, /\.public-room-themed \.room-seat\.occupied \{[\s\S]*rgba\(27,28,34,\.58\)/)
  assert.match(roomStyles, /:root\[data-app-theme="day"\] \.public-room-themed \.room-seat\.occupied \{[\s\S]*rgba\(228,233,232,\.62\)/)
})

test('mobile VS match labels use a readable minimum size', () => {
  assert.match(pairStyles, /\.pair-match-list-card \{ grid-template-columns: 26px minmax\(0,1fr\) 32px minmax\(0,1fr\) 58px;/)
  assert.match(pairStyles, /\.pair-match-list-player strong \{ font-size: 10px; \}/)
  assert.match(pairStyles, /\.pair-match-list-status \{ min-width: 58px; font-size: 9px; \}/)
  assert.match(pairStyles, /\.pair-live-member > span \{ font-size: 8px; \}/)
})
