import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const notifications = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')

test('direct message list shows each friend online or offline status', () => {
  const list = lobby.slice(lobby.indexOf("messageCategory === 'direct' ? ("), lobby.indexOf('id="group-messages-panel"'))
  assert.match(list, /friend\.isOnline \? ' is-online' : ' is-offline'/)
  assert.match(list, /friend\.isOnline \? 'Çevrim içi' : 'Çevrim dışı'/)
  assert.doesNotMatch(list, /message-presence-dot/)
  assert.match(list, /friend-presence-dot/)
})

test('open direct conversation shows live friend presence from refreshed friend data', () => {
  assert.match(notifications, /setFriendPresence\(Object\.fromEntries\(overview\.friends\.map\(\(friend\) => \[friend\.id, friend\.isOnline\]\)\)\)/)
  assert.match(notifications, /setFriendPresenceLoaded\(true\)/)
  assert.match(notifications, /friendPresence\[conversation\.friendId\] === true \? 'Çevrim içi'/)
  assert.match(notifications, /friendPresence\[conversation\.friendId\] === false \? 'Çevrim dışı'/)
  assert.match(notifications, /Çevrim içi durumu yükleniyor/)
  assert.match(css, /\.direct-message-heading \.message-presence \{ margin-top: 4px; \}/)
})
