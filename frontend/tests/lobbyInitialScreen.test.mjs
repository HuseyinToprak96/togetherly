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
    assert.match(anonymous, /class="account-auth-links"[\s\S]*Hesabın yok mu\? Üye ol[\s\S]*Kurtarma kodum var/)
    assert.match(anonymous, /Togetherly cebine geliyor/)
    assert.match(anonymous, /Android ve iOS için Togetherly uygulamaları\./)
    assert.doesNotMatch(anonymous, /mobile-app-preview|çok yakında/)
    assert.match(anonymous, /GOOGLE PLAY<\/small><strong>Yakında<\/strong>/)
    assert.match(anonymous, /APP STORE<\/small><strong>Yakında<\/strong>/)
    assert.doesNotMatch(anonymous, /id="rooms-panel"/)

    const { AppNameContext } = await server.ssrLoadModule('/src/lib/appIdentity.ts')
    const renamed = renderToStaticMarkup(React.createElement(AppNameContext.Provider, { value: 'Yeni Ad' }, React.createElement(Lobby, props)))
    assert.match(renamed, /class="lobby-brand"[^>]*>[\s\S]*Yeni Ad<\/div>/)
    assert.doesNotMatch(renamed, /class="lobby-brand"[^>]*>[\s\S]*?MIMO<\/div>/)
    const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
    assert.match(css, /\.account-auth-links \{[^}]*flex-direction: column/)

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

test('mobile app badges hide optional statuses and only link safe published store URLs', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { MobileAppsComingSoon } = await server.ssrLoadModule('/src/components/MobileAppsComingSoon.tsx')
    const hiddenStatus = renderToStaticMarkup(React.createElement(MobileAppsComingSoon, {
      settings: {
        eyebrow: 'MOBİL',
        heading: 'Togetherly',
        description: 'Android ve iOS için Togetherly uygulamaları.',
        googlePlay: { label: 'GOOGLE PLAY', status: '', url: null },
        appStore: { label: 'APP STORE', status: null, url: null },
      },
    }))
    assert.doesNotMatch(hiddenStatus, /<strong>/)
    assert.doesNotMatch(hiddenStatus, /<a class="mobile-app-store-badge"/)

    const published = renderToStaticMarkup(React.createElement(MobileAppsComingSoon, {
      settings: {
        eyebrow: 'YENİ',
        heading: 'Birlikte daha yakın',
        description: 'İndir',
        googlePlay: { label: 'GOOGLE PLAY', status: null, url: 'https://play.google.com/store/apps/details?id=togetherly' },
        appStore: { label: 'APP STORE', status: 'İndir', url: 'javascript:alert(1)' },
      },
    }))
    assert.match(published, /<p class="eyebrow">YENİ<\/p>/)
    assert.match(published, /<h3 id="mobile-apps-heading">Birlikte daha yakın<\/h3>/)
    assert.match(published, /<p>İndir<\/p>/)
    assert.match(published, /<a class="mobile-app-store-badge" role="listitem" href="https:\/\/play\.google\.com\/store\/apps\/details\?id=togetherly" target="_blank" rel="noopener noreferrer" aria-label="GOOGLE PLAY\. Yeni sekmede açılır\."/)
    assert.doesNotMatch(published, /href="javascript:/)
  } finally {
    await server.close()
  }
})

test('admin mobile-app form exposes editable heading, eyebrow, and description', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { AdminMobileApps } = await server.ssrLoadModule('/src/components/AdminMobileApps.tsx')
    const { canEditMobileAppSettings, isSafeHttpsUrl, updateMobileAppCopy } =
      await server.ssrLoadModule('/src/lib/mobileAppSettings.ts')
    const markup = renderToStaticMarkup(React.createElement(AdminMobileApps))
    assert.match(markup, /<legend>Tanıtım metinleri<\/legend>/)
    assert.match(markup, /Üst başlık/)
    assert.match(markup, /Ana başlık/)
    assert.match(markup, /Açıklama/)
    assert.match(markup, /value="Togetherly cebine geliyor"/)
    assert.match(markup, /Android ve iOS için Togetherly uygulamaları\./)
    assert.equal(canEditMobileAppSettings(false, false, false, 'Ayarlar alınamadı'), false)
    assert.equal(canEditMobileAppSettings(true, false, false, 'Ayarlar alınamadı'), false)
    assert.equal(canEditMobileAppSettings(true, false, false, null), true)
    assert.match(markup, /<button type="submit" class="primary-button" disabled="">/)
    assert.equal(isSafeHttpsUrl('https://play.google.com/store/apps'), true)
    assert.equal(isSafeHttpsUrl('http://play.google.com/store/apps'), false)
    assert.equal(isSafeHttpsUrl('https://name:password@play.google.com/store/apps'), false)
    const originalCopy = {
      eyebrow: 'MOBİL',
      heading: 'Togetherly cebine geliyor',
      description: 'Android ve iOS için Togetherly uygulamaları.',
      googlePlay: { label: 'GOOGLE PLAY', status: 'Yakında', url: null },
      appStore: { label: 'APP STORE', status: 'Yakında', url: null },
    }
    const editedCopy = updateMobileAppCopy(
      updateMobileAppCopy(
        updateMobileAppCopy(originalCopy, 'eyebrow', 'BİRLİKTE'),
        'heading',
        'Arkadaşlarınla her an',
      ),
      'description',
      'Android uygulaması yayında.',
    )
    assert.equal(editedCopy.eyebrow, 'BİRLİKTE')
    assert.equal(editedCopy.heading, 'Arkadaşlarınla her an')
    assert.equal(editedCopy.description, 'Android uygulaması yayında.')

    const teaserSource = await readFile(new URL('../src/components/MobileAppsComingSoon.tsx', import.meta.url), 'utf8')
    assert.match(teaserSource, /Mağaza bilgileri yüklenemedi; varsayılan tanıtım gösteriliyor/)
    assert.match(teaserSource, /Tekrar dene/)
    const adminSource = await readFile(new URL('../src/components/AdminMobileApps.tsx', import.meta.url), 'utf8')
    assert.match(adminSource, /Mağaza ayarları alınamadı/)
    assert.match(adminSource, /Tekrar dene/)
  } finally {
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
  assert.doesNotMatch(nav, /visibleTaskStatus\?\.enabled/)
  assert.match(nav, /togetherly:daily-tasks-opened/)
  assert.match(nav, /lobby-rooms-orb/)
  assert.match(css, /\.lobby-tabs \{[^}]*grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/)
  assert.match(css, /#rooms-tab \{ grid-column: 3; \}/)
  assert.match(css, /prefers-reduced-motion: reduce[^}]*lobby-rooms-orb \{ animation: none;/)
})

test('wallet balance increases show a visible gold credit effect in lobby and profile', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  const notifications = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
  const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  assert.match(source, /useGoldCreditEffect\(walletAccountId/)
  assert.match(room, /useGoldCreditEffect\([^;]+room\.walletBalance\)/)
  assert.match(notifications, /connection\.on\('walletBalanceChanged'[\s\S]*togetherly:wallet-balance-changed/)
  assert.match(source, /\+\{goldCreditEffect\.remaining\}/)
  assert.match(source, /aria-label=\{`Hesaba \$\{goldCreditEffect\.amount\} altın eklendi`\}/)
  assert.match(css, /:has\(\.lobby-gold-credit-effect\)[^{]*\{[^}]*box-shadow:/)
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
