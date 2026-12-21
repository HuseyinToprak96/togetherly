import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const callPanel = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const notifications = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')

test('room and direct chat profiles expose room card gifting with previews', () => {
  assert.match(callPanel, /Oda kartı gönder/)
  assert.match(callPanel, /room-card-gift-preview/)
  assert.match(callPanel, /Kartı hediye et/)
  assert.match(notifications, /direct-room-card-gift-button/)
  assert.match(notifications, /direct-room-card-preview/)
  assert.match(notifications, /Kartı hediye et/)
})

test('room card transfer uses an operation id and the authenticated gift endpoint', () => {
  assert.match(api, /export const giftRoomCard[\s\S]*\/api\/room-cards\/gift/)
  assert.match(notifications, /crypto\.randomUUID\(\)/)
  assert.match(api, /recipientAccountId/)
  assert.match(styles, /\.room-card-gift-preview/)
  assert.match(styles, /\.direct-room-card-preview/)
})
