import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
const usernameValidation = await readFile(new URL('../src/lib/usernameValidation.ts', import.meta.url), 'utf8')
const rule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`${escaped} \\{([^}]+)\\}`))?.[1] ?? ''
}
const rgb = (hex) => hex.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16))
const luminance = (color) => color.map((value) => {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0)
const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

test('friend count is visible on inactive and active profile tabs in every season', () => {
  assert.match(lobby, /<ActionIcon name="friends" \/>\s*<b>Arkadaşlar<\/b>\s*<span>\{friends\.length\}<\/span>/)
  const inactive = rule('.profile-section-tabs button span')
  const active = rule('.profile-section-tabs button.active span')
  const inactiveText = rgb(inactive.match(/color:\s*(#[0-9a-f]{6})/i)[1])
  const inactiveBackground = rgb(inactive.match(/background:\s*(#[0-9a-f]{6})/i)[1])
  const activeText = rgb(active.match(/color:\s*(#[0-9a-f]{6})/i)[1])
  const opacity = Number(active.match(/background:\s*rgba\(0,0,0,([\d.]+)\)/)[1])
  assert.ok(contrast(inactiveText, inactiveBackground) >= 4.5)
  for (const selector of [':root', ':root[data-season="summer"]', ':root[data-season="autumn"]', ':root[data-season="winter"]']) {
    const accent = rgb(rule(selector).match(/--lime:\s*(#[0-9a-f]{6})/i)[1])
    assert.ok(contrast(activeText, accent.map((value) => value * (1 - opacity))) >= 4.5, selector)
  }
})

test('profile uses theme colors and keeps about text readable in both themes', () => {
  assert.match(rule('.profile-hero'), /--profile-text: var\(--ink\); --profile-muted: var\(--muted\)/)
  assert.match(rule('.profile-hero.has-avatar-theme'), /--profile-text: #fff/)
  assert.match(rule(':root[data-app-theme="day"] .profile-hero .profile-hero-about-form'), /background: transparent/)
  assert.doesNotMatch(rule('.profile-hero'), /#0758bd|#073674/)
  assert.match(lobby, /style=\{profileAvatarCardStyle\} aria-label="Profil bilgileri"/)
})

test('room rights remain available in the profile header and rooms remain a profile tab', () => {
  const hero = lobby.slice(lobby.indexOf('aria-label="Profil bilgileri"'), lobby.indexOf('<nav className="profile-section-tabs"'))
  assert.match(hero, /aria-label=\{`Sese çıkma hakkı:/)
  assert.match(hero, /aria-label=\{`Süre uzatma hakkı:/)
  assert.match(hero, /aria-label=\{`Arkadaş ekleme hakkı: \$\{roomRights\.friendRequestsUnlimited \? 'sınırsız' : roomRights\.friendRequestsRemaining\}`\}/)
  assert.match(hero, /className="profile-room-rights-grid"/)
  assert.equal((hero.match(/<details name="profile-room-rights" onToggle=\{closeOtherRights\}>/g) ?? []).length, 5)
  assert.equal((hero.match(/<ProfileRightDismiss \/>/g) ?? []).length, 5)
  assert.match(lobby, /function ProfileRightDismiss\(\)[\s\S]*aria-label="Bilgiyi kapat"[\s\S]*removeAttribute\('open'\)/)
  assert.match(hero, /Süreli oda kartı/)
  assert.match(hero, /Süresiz oda kartı/)
  assert.match(hero, /Süreli oda kartı: 1/)
  assert.match(hero, /\.slice\(0, 1\)/)
  assert.match(lobby, /id="account-rooms-tab"/)
  assert.match(lobby, /id="account-rooms-panel" role="tabpanel" aria-labelledby="account-rooms-tab"/)
  assert.match(lobby, /sortRooms\(ownPairs\)/)
})

test('call history opens from the profile action menu rather than the profile tabs', () => {
  const menu = lobby.slice(lobby.indexOf('<ActionMenu label="Profil işlemleri">'), lobby.indexOf('</ActionMenu>', lobby.indexOf('<ActionMenu label="Profil işlemleri">')))
  const tabs = lobby.slice(lobby.indexOf('<nav className="profile-section-tabs"'), lobby.indexOf('</nav>', lobby.indexOf('<nav className="profile-section-tabs"')))
  assert.match(menu, /onClick=\{\(\) => setProfileSubtab\('calls'\)\}>\s*<ActionIcon name="call" \/><span>Aramalar<\/span>/)
  assert.doesNotMatch(tabs, /Aramalar|account-calls-tab/)
  assert.match(lobby, /visibleProfileSubtab === 'calls' && <CallHistory/)
  assert.match(lobby, /id="account-calls-panel" aria-labelledby="account-calls-title"/)
})

test('profile rights fit five compact controls with legible counters', () => {
  const grid = rule('.profile-room-rights-grid')
  const control = rule('.profile-room-rights-grid > details > summary')
  const icon = rule('.profile-room-rights-grid > details > summary > svg')
  const counter = rule('.profile-room-rights-grid > details > summary > strong')
  assert.match(grid, /grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*30px\)\)/)
  assert.match(grid, /max-width:\s*170px/)
  assert.match(control, /min-height:\s*30px/)
  assert.match(control, /font-size:\s*10px/)
  assert.match(icon, /width:\s*10px;\s*height:\s*10px/)
  assert.match(counter, /font-size:\s*8px/)
})

test('opening a profile right closes other open rights, including without native details grouping', () => {
  const callbacks = new Map()
  let nextTimer = 1
  globalThis.window = {
    setTimeout(callback, delay) {
      assert.equal(delay, 3000)
      callbacks.set(nextTimer, callback)
      return nextTimer++
    },
    clearTimeout(id) { callbacks.delete(id) },
  }
  const tree = ts.createSourceFile('Lobby.tsx', lobby, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const declaration = tree.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'closeOtherRights')
  assert.ok(declaration)
  const timerDeclarations = tree.statements.filter((node) => ts.isVariableStatement(node) &&
    node.declarationList.declarations.some((item) => ts.isIdentifier(item.name) &&
      ['PROFILE_RIGHT_DISPLAY_MS', 'profileRightTimers'].includes(item.name.text)))
  const js = ts.transpileModule(`${timerDeclarations.map((node) => node.getText(tree)).join('\n')}\n${declaration.getText(tree)}\nexport { closeOtherRights }`, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`).then(({ closeOtherRights }) => {
    const details = Array.from({ length: 5 }, () => ({
      open: false,
      removeAttribute(name) { if (name === 'open') this.open = false },
    }))
    const parent = { querySelectorAll: () => details.filter((item) => item.open) }
    details.forEach((item) => { item.parentElement = parent })
    details[0].open = true
    closeOtherRights({ currentTarget: details[0] })
    assert.equal(callbacks.size, 1)
    details[1].open = true
    closeOtherRights({ currentTarget: details[1] })
    assert.deepEqual(details.map((item) => item.open), [false, true, false, false, false])
    assert.equal(callbacks.size, 1)
    details[1].open = false
    closeOtherRights({ currentTarget: details[1] })
    assert.equal(details.some((item) => item.open), false)
    details[4].open = true
    closeOtherRights({ currentTarget: details[4] })
    assert.equal(details[4].open, true)
    const dismiss = callbacks.get(3)
    callbacks.delete(3)
    dismiss()
    assert.equal(details[4].open, false)
    assert.equal(callbacks.size, 0)
    delete globalThis.window
  })
})

test('friend requests are visible above the friend list without nested tabs', () => {
  assert.doesNotMatch(lobby, /friendListTab|profile-friend-tabs|account-friend-requests-tab/)
  assert.match(lobby, /\(incomingRequests\.length > 0 \|\| outgoingRequests\.length > 0\)/)
  assert.match(lobby, /<section className="friend-request-inbox" aria-labelledby="friend-request-inbox-title">/)
  assert.match(lobby, /incomingRequests\.map\(\(request\) => \(/)
  assert.match(lobby, /outgoingRequests\.map\(\(request\) => \(/)
  assert.match(lobby, /<small>Yanıt bekleniyor<\/small>/)
  assert.match(lobby, /placeholder="Arkadaş ara"/)
})

test('incoming friend requests can be rejected and refresh the social lists', () => {
  assert.match(api, /export const rejectFriendRequest = \(accountId: string\) =>\s*request<void>\(`\/api\/friends\/requests\/\$\{encodeURIComponent\(accountId\)\}\/reject`, \{ method: 'POST' \}\)/)
  assert.match(lobby, /const rejectRequest = async \(request: FriendRequest\) =>/)
  assert.match(lobby, /await rejectFriendRequest\(request\.accountId\)\s+await refreshSocial\(\)/)
  assert.match(lobby, /className="friend-request-action accept" aria-label=\{`\$\{request\.displayName\} arkadaşlık isteğini kabul et`\}/)
  assert.match(lobby, /className="friend-request-action reject" aria-label=\{`\$\{request\.displayName\} arkadaşlık isteğini reddet`\}/)
  assert.match(lobby, /onClick=\{\(\) => void rejectRequest\(request\)\}/)
  assert.match(css, /\.friend-request-action svg \{ width: 18px; height: 18px; \}/)
})

test('incoming requests show avatars and offer a block action with profile unblock controls', () => {
  assert.match(lobby, /<Avatar avatarId=\{request\.avatarId\} name=\{request\.displayName\} \/>/)
  assert.match(lobby, /await blockFriendRequester\(request\.accountId\)\s+await refreshSocial\(\)/)
  assert.match(lobby, /aria-label=\{`\$\{request\.displayName\} kişisini engelle`\}/)
  assert.match(lobby, /<span>Engellediklerim<\/span>/)
  assert.match(lobby, /await unblockFriendRequester\(blocked\.accountId\)/)
  assert.match(lobby, /Engelleme ne yapar\?/)
  assert.match(lobby, /yalnızca arkadaşlık isteklerini kapsar/)
  assert.match(api, /\/api\/friends\/request-blocks/)
})

test('registration and profile username fields enforce the 15-character alphanumeric rule', () => {
  assert.equal((lobby.match(/maxLength=\{15\} minLength=\{2\} pattern=\{USERNAME_PATTERN\}/g) ?? []).length, 2)
  assert.match(lobby, /accountMode === 'register'.*containsDisallowedUsernameText/)
  assert.match(lobby, /normalizeUsername\(newUsername\)/)
  assert.match(usernameValidation, /\\p\{L\}\\p\{Nd\}\]\{2,15\}/)
  assert.match(usernameValidation, /toLocaleLowerCase\('tr-TR'\)/)
  assert.match(usernameValidation, /normalized\.includes\('admin'\)/)
})

test('wallet displays referral details and all documented gold earning paths', () => {
  assert.match(lobby, /Referans kodu \(isteğe bağlı\)/)
  assert.match(lobby, /registerAccount\(password, normalizeUsername\(accountName\), confirmPassword, isAdultConfirmed, referralCode\.trim\(\)\)/)
  assert.match(lobby, /walletOverview\?\.referralCode \|\| account\.friendCode/)
  assert.match(lobby, /walletOverview\?\.referralReward \?\? 25/)
  assert.match(lobby, /Her yeni üyeye \+25 altın/)
  assert.match(lobby, /Günlük görevleri tamamla/)
  assert.match(lobby, /Günlük oyunlarda birinci ol/)
  assert.doesNotMatch(lobby, /Üyelikte 100 altın hediye edilir\. İşlem ücretleri yönetim tarafından belirlenir\./)
})
