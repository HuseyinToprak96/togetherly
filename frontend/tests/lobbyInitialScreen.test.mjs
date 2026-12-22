import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('opening the lobby shows login without a session and rooms while restoring a session', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  const originalStorage = globalThis.localStorage
  const originalLocation = globalThis.location
  try {
    const { Lobby } = await server.ssrLoadModule('/src/components/Lobby.tsx')
    globalThis.location = { search: '' }
    const props = {
      initialCode: null, roomEntryBlocked: false, onEnter: async () => true,
      onConfirmRoomCreation: () => '', unreadMessageSenders: [], unreadMessageError: null,
      unreadRoomChatCount: 0, hasMinimizedRoom: false, onRestoreRoom() {},
      notificationHostRef() {}, displayHostRef() {}, appearanceAvailable: false,
      modernAppearance: false, appearanceError: null, onChooseAppearance() {},
    }

    globalThis.localStorage = { getItem: () => null }
    const anonymous = renderToStaticMarkup(React.createElement(Lobby, props))
    assert.match(anonymous, /id="profile-tab"[^>]*aria-selected="true"/)
    assert.match(anonymous, /<h2>Üye girişi<\/h2>/)
    assert.match(anonymous, /Hesabın yok mu\? Üye ol/)
    assert.doesNotMatch(anonymous, /id="rooms-panel"/)

    globalThis.localStorage = { getItem: () => 'saved-session' }
    const returning = renderToStaticMarkup(React.createElement(Lobby, props))
    assert.match(returning, /id="rooms-tab"[^>]*aria-selected="true"/)
    assert.match(returning, /id="rooms-panel"/)
  } finally {
    if (originalStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = originalStorage
    if (originalLocation === undefined) delete globalThis.location
    else globalThis.location = originalLocation
    await server.close()
  }
})

test('failed session restoration returns to login and inline login opens rooms', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  assert.match(source, /setAccount\(null\)\s+setActiveTab\('profile'\)\s+setAccountMode\('login'\)/)
  assert.match(source, /setAuthDialogOpen\(false\)\s+if \(!authDialogOpen\) setActiveTab\('rooms'\)/)
})
