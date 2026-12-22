import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import ts from 'typescript'

const callPanel = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const notifications = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
const giftTextSource = await readFile(new URL('../src/lib/roomCardGift.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(giftTextSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { directMessageText } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('room and direct chat profiles expose room card gifting with previews', () => {
  assert.match(callPanel, /Oda kartı gönder/)
  assert.match(notifications, /direct-room-card-gift-button/)
  assert.match(callPanel, /Kalıcı kartı gönder/)
  assert.match(callPanel, /24 saatlik kartı gönder/)
  assert.match(notifications, /Kalıcı kartı gönder/)
  assert.match(notifications, /24 saatlik kartı gönder/)
})

test('room card transfer uses an operation id and the authenticated gift endpoint', () => {
  assert.match(api, /export const giftRoomCard[\s\S]*\/api\/room-cards\/gift/)
  assert.match(notifications, /crypto\.randomUUID\(\)/)
  assert.match(api, /recipientAccountId/)
  assert.match(callPanel, /new Map\(roomCards!\.map/)
  assert.match(notifications, /new Map/)
})

test('legacy permanent card gifts are clarified without changing other messages', () => {
  assert.equal(directMessageText({ type: 'room-card-gift', text: 'Kalıcı oda açma kartı gönderildi.' }), 'Oda kartı hediye gönderdi')
  assert.equal(directMessageText({ type: 'room-card-gift', text: '24 saatlik oda açma kartı gönderildi.' }, true), 'Oda kartı hediye gönderdin')
  assert.equal(directMessageText({ type: null, text: 'Kalıcı oda açma kartı gönderildi.' }), 'Kalıcı oda açma kartı gönderildi.')
})

const chromeCandidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)
let chrome
for (const candidate of chromeCandidates) {
  try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
}

test('gift cards stay inside sent and received message bubbles at narrow and desktop widths', { skip: !chrome && 'Chrome is not installed' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-card-gift-'))
  try {
    const file = join(dir, 'gift.html')
    await writeFile(file, `<!doctype html><meta charset="UTF-8">
      <link rel="stylesheet" href="${new URL('../src/index.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/App.css', import.meta.url)}">
      <div class="direct-message-list"></div><pre id="result"></pre>
      <script>
        const list = document.querySelector('.direct-message-list');
        const checks = [];
        for (const theme of ['day', 'night']) for (const width of [320, 390, 480]) for (const own of [false, true]) {
          document.documentElement.dataset.appTheme = theme;
          list.style.width = width + 'px';
          list.innerHTML = '<article class="direct-message' + (own ? ' own' : '') + '"><strong class="direct-message-sender">Sen</strong><div class="direct-message-card-gift"><span>🎟️</span><strong>Oda kartı hediye gönderdin</strong></div></article>';
          const bubble = list.firstElementChild.getBoundingClientRect();
          const card = list.querySelector('.direct-message-card-gift').getBoundingClientRect();
          checks.push({ theme, width, own, bubble: [bubble.left, bubble.right], card: [card.left, card.right], cardHeight: card.height,
            scrollWidth: list.scrollWidth, clientWidth: list.clientWidth });
        }
        document.querySelector('#result').textContent = btoa(JSON.stringify(checks));
      </script>`)
    const result = spawnSync(chrome, ['--headless', '--disable-gpu', '--disable-dev-shm-usage',
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${join(dir, 'profile')}`,
      '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    assert.equal(result.status, 0, result.stderr)
    const encoded = result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1]
    assert.ok(encoded, 'browser did not return measurements')
    const checks = JSON.parse(Buffer.from(encoded, 'base64').toString())
    for (const check of checks) {
      assert.ok(check.card[0] >= check.bubble[0] && check.card[1] <= check.bubble[1], JSON.stringify(check))
      assert.ok(check.scrollWidth <= check.clientWidth, JSON.stringify(check))
      assert.ok(check.cardHeight <= 48, JSON.stringify(check))
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
