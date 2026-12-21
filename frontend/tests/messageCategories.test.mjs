import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')

test('messages are separated into direct and group tabs with category-specific unread counts', () => {
  assert.match(source, /Bire bir sohbet\{unreadMessageSenders\.length > 0 && <span className="message-category-count">\{unreadMessageSenders\.length\}/)
  assert.match(source, /Grup sohbetleri\{unreadGroupMessageCount > 0 && <span className="message-category-count">\{unreadGroupMessageCount\}/)
  assert.match(source, /id="direct-messages-panel"[^>]*hidden=\{Boolean\(account && messageCategory !== 'direct'\)\}/)
  assert.match(source, /id="group-messages-panel"[^>]*hidden=\{messageCategory !== 'groups'\}/)
})
