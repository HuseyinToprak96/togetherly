import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')

test('one-to-one room creation explains who can join and when the room is deleted', () => {
  assert.match(lobby, /\{createType === 'open' \? \([\s\S]*?\) : \([\s\S]*?className="room-create-info"[\s\S]*?Özel oda hakkında[\s\S]*?Yalnızca sen ve seçtiğin arkadaşın katılabilir[\s\S]*?Arkadaşını arkadaş listesinden çıkarırsan ikili özel odalarınız silinir/)
  assert.match(styles, /\.room-create-info \{[^}]*background: rgba\(var\(--accent-rgb\), \.08\)/)
  assert.match(styles, /:root\[data-app-theme="day"\] \.room-create-info \{[^}]*background: rgba\(var\(--accent-rgb\), \.07\)/)
})
