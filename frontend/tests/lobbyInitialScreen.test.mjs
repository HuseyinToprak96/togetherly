import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { createServer } from 'vite'

test('opening the lobby keeps unauthenticated users on login until a session is restored', async () => {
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
    assert.doesNotMatch(anonymous, /class="lobby-tabs"/)
    assert.match(anonymous, /<h2>Üye girişi<\/h2>/)
    assert.match(anonymous, /Hesabın yok mu\? Üye ol/)
    assert.match(anonymous, /Togetherly cebine geliyor/)
    assert.match(anonymous, /GOOGLE PLAY<\/small><strong>Yakında<\/strong>/)
    assert.match(anonymous, /APP STORE<\/small><strong>Yakında<\/strong>/)
    assert.doesNotMatch(anonymous, /id="rooms-panel"/)

    globalThis.localStorage = { getItem: () => 'saved-session' }
    const returning = renderToStaticMarkup(React.createElement(Lobby, props))
    assert.doesNotMatch(returning, /class="lobby-tabs"/)
    assert.doesNotMatch(returning, /id="rooms-panel"/)
    assert.match(returning, /Hesap kontrol ediliyor/)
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

test('bottom navigation orders daily features around the centered rooms tab', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  const start = source.indexOf('<nav className="lobby-tabs"')
  const end = source.indexOf('</nav>', start)
  assert.ok(start >= 0 && end > start)
  const nav = source.slice(start, end)
  const ids = [...nav.matchAll(/id="(tasks|games|rooms|messages|profile)-tab"/g)].map((match) => match[1])
  assert.deepEqual(ids, ['tasks', 'games', 'rooms', 'messages', 'profile'])
  assert.match(nav, /visibleTaskStatus\?\.enabled/)
  assert.match(nav, /lobby-rooms-orb/)
  assert.match(css, /\.lobby-tabs \{[^}]*grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/)
  assert.match(css, /#rooms-tab \{ grid-column: 3; \}/)
  assert.match(css, /prefers-reduced-motion: reduce[^}]*lobby-rooms-orb \{ animation: none;/)
})

test('wallet balance increases show a visible gold credit effect in lobby and profile', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  assert.match(source, /walletBalanceRef\.current = overview\.balance/)
  assert.match(source, /balance > previous/)
  assert.match(source, /setGoldCreditEffect\(\{ amount, id: Date\.now\(\) \}\)/)
  assert.match(source, /\+\{goldCreditEffect\.amount\} altın/)
  assert.match(source, /aria-label=\{`Hesaba \$\{goldCreditEffect\.amount\} altın eklendi`\}/)
  assert.match(css, /\.lobby-gold-credit-effect \{[^}]*animation: lobby-gold-credit-rise/)
  assert.match(css, /@keyframes lobby-gold-credit-rise/)
})

test('bottom navigation returns to the default room, message and profile sections on every click', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('Lobby.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const handlers = new Map()
  function visit(node) {
    if (ts.isJsxOpeningElement(node)) {
      const id = node.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText(tree) === 'id')
      const click = node.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText(tree) === 'onClick')
      if (id?.initializer && ts.isStringLiteral(id.initializer) && click?.initializer && ts.isJsxExpression(click.initializer))
        handlers.set(id.initializer.text, click.initializer.expression.getText(tree))
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  for (const [id, initial, expected] of [
    ['rooms-tab', { activeTab: 'profile', roomSection: 'private' }, { activeTab: 'rooms', roomSection: 'public' }],
    ['messages-tab', { activeTab: 'rooms', messageCategory: 'groups' }, { activeTab: 'messages', messageCategory: 'direct' }],
    ['profile-tab', { activeTab: 'messages', profileSubtab: 'wallet' }, { activeTab: 'profile', profileSubtab: 'friends' }],
  ]) {
    const state = { ...initial }
    const set = (key) => (value) => { state[key] = value }
    assert.ok(handlers.has(id), `${id} has a click handler`)
    const click = runInNewContext(`(${handlers.get(id)})`, {
      setActiveTab: set('activeTab'), setRoomSection: set('roomSection'),
      setMessageCategory: set('messageCategory'), setProfileSubtab: set('profileSubtab'),
    })
    click()
    assert.deepEqual(state, expected)
    Object.assign(state, initial, { activeTab: expected.activeTab })
    click()
    assert.deepEqual(state, expected, `${id} also resets its sub-section when already selected`)
  }
})
