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

test('conversation reopening keeps session avatars and uses the selected friend avatar immediately', () => {
  const close = notifications.slice(notifications.indexOf('const closeConversation ='), notifications.indexOf("  useEffect(() => {\n    if (!conversation)"))
  const sessionReset = notifications.slice(notifications.indexOf('const syncSession ='), notifications.indexOf("window.addEventListener(SESSION_CHANGED_EVENT"))
  assert.doesNotMatch(close, /setFriendAvatars/)
  assert.match(sessionReset, /setFriendAvatars\(\{\}\)/)
  assert.match(notifications, /avatarId !== undefined\) setFriendAvatars\(\(current\) => \(\{ \.\.\.current, \[friendId\]: avatarId \}\)\)/)
  assert.match(notifications, /openConversation\(detail\.friendId, detail\.friendName, detail\.avatarId\)/)
  assert.equal((lobby.match(/friendName: friend\.displayName, avatarId: friend\.avatarId/g) ?? []).length, 2)
})

test('long direct-message names cannot push header actions outside the dialog', () => {
  assert.match(notifications, /<h2 title=\{conversation\.friendName\}>\{conversation\.friendName\}[\s\S]*?<\/h2>/)
  assert.match(css, /\.direct-message-dialog \{[^}]*min-width:\s*0/)
  assert.match(css, /\.direct-message-dialog:not\(\.group-message-dialog\) > \.direct-message-heading > div \{[^}]*min-width:\s*0/)
  assert.match(css, /\.direct-message-dialog:not\(\.group-message-dialog\) > \.direct-message-heading h2 \{[^}]*text-overflow:\s*ellipsis/)
  assert.match(css, /\.direct-message-dialog:not\(\.group-message-dialog\) > \.direct-message-heading > \.notification-dismiss \{[^}]*flex:\s*none/)
})
