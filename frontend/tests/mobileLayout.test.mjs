import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import ts from 'typescript'

const viewportSource = await readFile(new URL('../src/lib/appViewport.ts', import.meta.url), 'utf8')
const viewportCode = ts.transpileModule(viewportSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { observeAppViewportHeight } = await import(`data:text/javascript;base64,${Buffer.from(viewportCode).toString('base64')}`)

test('mobile room title keeps its layout and scrolls overflowing text', async () => {
  const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  assert.match(styles, /\.app-shell:not\(\.public-seat-room\) > \.topbar \.top-actions \{ order: 1; width: 100%; justify-content: center; \}/)
  assert.match(styles, /\.app-shell:not\(\.public-seat-room\) > \.topbar \.room-brand \{ order: 2; flex: 0 0 100%; min-width: 0; justify-content: center; \}/)
  assert.match(styles, /\.room-header-name-clip \{[^}]*overflow: hidden; white-space: nowrap;/)
  assert.match(styles, /\.room-header-name-scroll \{ animation: room-title-scroll/)
  assert.match(styles, /prefers-reduced-motion: reduce[^}]*\.room-header-name-scroll \{ animation: none;/)
  assert.match(room, /className="room-header-name" title=\{state\.name\}/)
  assert.match(room, /observeRoomTitleOverflow\(roomTitleViewport\.current, roomTitleText\.current, setRoomTitleOverflow\)/)
  assert.match(room, /className=\{`topbar\$\{state\.isPublic \? ' public-room-topbar' : ''\}`\}/)
  assert.match(styles, /\.app-shell > \.topbar\.public-room-topbar \.room-brand \{ order: 0;/)
  assert.match(styles, /\.app-shell > \.topbar\.public-room-topbar \.top-actions \{ order: 1;/)
})

test('pair room countdown is in the header and keeps ticking without timed members', async () => {
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  const panel = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  assert.match(room, /if \(!hasTimedMembers && !hasPairRoomTimer\) return/)
  assert.match(room, /pairRoomExpiresAt - serverNow/)
  assert.match(room, /className=\{`pair-room-header-timer/)
  assert.match(room, /formatDailyGameTime\(pairRoomSecondsRemaining \* 1000\)/)
  assert.doesNotMatch(panel, /pairRoomExpiresAt|pair-room-person-expiry/)
  assert.match(styles, /\.pair-room-header-timer \{[^}]*flex: none/)
})

test('new direct-message popup sits below the mobile safe area', async () => {
  const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  assert.match(styles, /\.direct-message-toast \{[^}]*top: max\(32px, calc\(env\(safe-area-inset-top\) \+ 20px\)\);/)
})

test('room title overflow is remeasured on resizing and the observer is cleaned up', async () => {
  const source = await readFile(new URL('../src/lib/roomTitleOverflow.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const { observeRoomTitleOverflow } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
  const previousWindow = globalThis.window
  const previousObserver = globalThis.ResizeObserver
  const listeners = new Map()
  let resize
  let disconnected = false
  const observed = []
  globalThis.window = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name),
  }
  globalThis.ResizeObserver = class {
    constructor(callback) { resize = callback }
    observe(element) { observed.push(element) }
    disconnect() { disconnected = true }
  }
  try {
    const viewport = { clientWidth: 100 }
    const text = { scrollWidth: 100 }
    const distances = []
    const cleanup = observeRoomTitleOverflow(viewport, text, (distance) => distances.push(distance))
    assert.deepEqual(observed, [viewport, text])
    assert.deepEqual(distances, [0])
    text.scrollWidth = 210
    resize()
    assert.equal(distances.at(-1), 110)
    viewport.clientWidth = 220
    listeners.get('resize')()
    assert.equal(distances.at(-1), 0)
    cleanup()
    assert.equal(disconnected, true)
    assert.equal(listeners.size, 0)
  } finally {
    globalThis.window = previousWindow
    globalThis.ResizeObserver = previousObserver
  }
})

const browserCandidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)
let browser
for (const candidate of browserCandidates) {
  try { await access(candidate); browser = candidate; break } catch { /* Try the next browser. */ }
}

test('microphone indicators match pair rooms in both themes and appearances', { skip: !browser && 'Chrome is not installed' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-microphone-'))
  try {
    const file = join(dir, 'microphone.html')
    await writeFile(file, `<!doctype html><meta charset="UTF-8">
      <link rel="stylesheet" href="${new URL('../src/index.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/App.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/modernAppearance.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/themeText.css', import.meta.url)}">
      <main class="app-shell" data-room-one-to-one>
        <div class="room-people-section private-room-people"><div class="room-person-copy"><span class="room-seat-mic-indicator"></span><span class="room-seat-mic-indicator is-open"></span></div></div>
      </main>
      <main class="app-shell public-seat-room">
        <div class="room-seats"><div class="room-seat-name"><span class="room-seat-mic-indicator"></span><span class="room-seat-mic-indicator is-open"></span></div></div>
        <div class="room-person-status"><i class="room-person-mic"></i><i class="room-person-mic is-open"></i></div>
        <div class="cinema-seat-name"><span class="cinema-seat-mic"></span><span class="cinema-seat-mic is-open"></span></div>
      </main>
      <button class="call-button microphone on"></button>
      <pre id="result"></pre><script>
        const results = [];
        for (const theme of ['night', 'day']) for (const appearance of ['classic', 'modern']) {
          document.documentElement.dataset.appTheme = theme;
          document.documentElement.dataset.appearance = appearance;
          const pairs = ['.private-room-people .room-seat-mic-indicator', '.room-seats .room-seat-mic-indicator',
            '.room-person-status .room-person-mic', '.cinema-seat-mic'].map(selector =>
            [...document.querySelectorAll(selector)].map(node => {
              const style = getComputedStyle(node); return [style.color, style.backgroundColor, style.borderColor];
            }));
          const microphone = getComputedStyle(document.querySelector('.call-button.microphone.on'));
          results.push({theme, appearance, pairs, color: microphone.color, background: microphone.backgroundColor});
        }
        document.querySelector('#result').textContent = JSON.stringify(results);
      </script>`)
    const result = spawnSync(browser, ['--headless', '--disable-gpu', '--disable-dev-shm-usage',
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${join(dir, 'profile')}`,
      '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    assert.equal(result.status, 0, result.stderr)
    const match = result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)
    assert.ok(match)
    for (const theme of JSON.parse(match[1])) {
      const pairStyle = theme.pairs[0][0]
      for (const [closed, open] of theme.pairs) {
        assert.deepEqual(closed, pairStyle, `${theme.theme} ${theme.appearance}`)
        assert.deepEqual(open, pairStyle, `${theme.theme} ${theme.appearance}`)
      }
      assert.equal(theme.background, theme.theme === 'day' ? 'rgb(220, 228, 236)' : 'rgb(29, 30, 36)')
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('public and pair room names remain visible beside toolbar actions', { skip: !browser && 'Chrome is not installed' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-room-header-'))
  try {
    const file = join(dir, 'header.html')
    await writeFile(file, `<!doctype html><meta charset="UTF-8">
      <link rel="stylesheet" href="${new URL('../src/index.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/App.css', import.meta.url)}">
      <style>@media (min-width: 641px) { .app-shell { width: 1024px !important; } }</style>
      ${['public-seat-room', ''].flatMap((roomClass) => [false, true].map((animated) => `
        <main class="app-shell ${roomClass}" ${roomClass ? '' : 'data-room-one-to-one'} data-animated="${animated}" style="width:320px">
          <header class="topbar ${roomClass ? 'public-room-topbar' : ''}">
            <div class="brand room-brand"><span class="live-dot"></span>
              <span class="room-header-name"><span class="room-header-name-clip"><span>Film Gecesi</span></span>${roomClass ? '' : '<span class="pair-room-header-timer">12:00:00</span>'}</span>
            </div>
            <div class="top-actions">
              <div class="room-wallet-balance"><span>🪙</span><strong>${animated ? '84074' : '5000'}</strong>${animated ? '<span class="lobby-gold-credit-effect">+50</span>' : ''}<span class="room-wallet-label">altın</span></div>
              <div class="notification-host"><button class="notification-bell"></button></div>
              ${'<button class="ghost-button room-toolbar-icon"></button>'.repeat(3)}
            </div>
          </header>
        </main>`)).join('')}
      <pre id="result"></pre><script>
        document.querySelector('#result').textContent = JSON.stringify([...document.querySelectorAll('.app-shell')].map(room => {
          const clip = room.querySelector('.room-header-name-clip');
          const actions = room.querySelector('.top-actions');
          const header = room.querySelector('.topbar');
          const timer = room.querySelector('.pair-room-header-timer');
          return { animated: room.dataset.animated === 'true', width: clip.clientWidth, textWidth: clip.firstElementChild.scrollWidth, display: getComputedStyle(clip).display,
            textDisplay: getComputedStyle(clip.firstElementChild).display,
            headerWidth: header.clientWidth, scrollWidth: header.scrollWidth,
            timerFits: !timer || timer.getBoundingClientRect().right <= header.getBoundingClientRect().right,
            timerAfterTitle: !timer || timer.getBoundingClientRect().left >= clip.getBoundingClientRect().right,
            overlap: clip.getBoundingClientRect().right > actions.getBoundingClientRect().left &&
              clip.getBoundingClientRect().top < actions.getBoundingClientRect().bottom &&
              clip.getBoundingClientRect().bottom > actions.getBoundingClientRect().top };
        }));
      </script>`)
    for (const width of [500, 1024]) {
      const result = spawnSync(browser, ['--headless', '--disable-gpu', '--disable-dev-shm-usage',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--window-size=${width},800`,
        `--user-data-dir=${join(dir, `profile-${width}`)}`, '--dump-dom', pathToFileURL(file).href],
      { encoding: 'utf8', timeout: 30000 })
      assert.equal(result.status, 0, result.stderr)
      const match = result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)
      assert.ok(match, 'browser did not return room header measurements')
      for (const header of JSON.parse(match[1])) {
        assert.equal(header.display, 'block', JSON.stringify(header))
        assert.equal(header.textDisplay, 'block', JSON.stringify(header))
        assert.ok(header.textWidth > 0, JSON.stringify(header))
        if (!header.animated) assert.ok(header.width >= Math.min(header.textWidth, 80), JSON.stringify(header))
        assert.ok(header.scrollWidth <= header.headerWidth, JSON.stringify(header))
        assert.equal(header.timerFits, true, JSON.stringify(header))
        assert.equal(header.timerAfterTitle, true, JSON.stringify(header))
        assert.equal(header.overlap, false, JSON.stringify(header))
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('long room titles actually move inside the header without moving short names', { skip: !browser && 'Chrome is not installed' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-title-'))
  try {
    const source = await readFile(new URL('../src/lib/roomTitleOverflow.ts', import.meta.url), 'utf8')
    const script = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText.replace('export function ', 'function ')
    const file = join(dir, 'title.html')
    await writeFile(file, `<!doctype html><meta charset="UTF-8">
      <link rel="stylesheet" href="${new URL('../src/index.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/App.css', import.meta.url)}">
      <div class="topbar" style="width:160px;box-sizing:border-box">
        <div class="brand room-brand"><span class="live-dot"></span><span class="room-header-name">
          <span class="room-header-name-clip"><span>Oda</span></span>
        </span></div>
      </div><pre id="result"></pre><script>
        ${script}
        const clip = document.querySelector('.room-header-name-clip');
        const text = clip.firstElementChild;
        const distances = [];
        observeRoomTitleOverflow(clip, text, distance => {
          distances.push(distance);
          text.className = distance ? 'room-header-name-scroll' : '';
          text.style.setProperty('--room-title-distance', distance + 'px');
          text.style.setProperty('--room-title-duration', '10s');
        });
        const shortDistance = distances.at(-1);
        text.textContent = 'Kahra çok uzun ve tamamen okunması gereken oda ismi';
        window.dispatchEvent(new Event('resize'));
        const longDistance = distances.at(-1);
        const animation = text.getAnimations()[0];
        if (animation) animation.currentTime = 9000;
        const transform = getComputedStyle(text).transform;
        document.querySelector('.topbar').style.width = '900px';
        window.dispatchEvent(new Event('resize'));
        document.querySelector('#result').textContent = JSON.stringify({
          shortDistance, longDistance, transform, expandedDistance: distances.at(-1),
          clipped: getComputedStyle(clip).overflow
        });
      </script>`)
    const result = spawnSync(browser, ['--headless', '--disable-gpu', '--disable-dev-shm-usage',
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${join(dir, 'profile')}`,
      '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
    assert.equal(result.status, 0, result.stderr)
    const match = result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)
    assert.ok(match, 'browser did not return room title measurements')
    const measured = JSON.parse(match[1])
    assert.equal(measured.shortDistance, 0)
    assert.ok(measured.longDistance > 0)
    assert.notEqual(measured.transform, 'none')
    assert.match(measured.transform, /matrix\(1, 0, 0, 1, -/)
    assert.equal(measured.expandedDistance, 0)
    assert.equal(measured.clipped, 'hidden')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('app height follows the visible mobile viewport and cleans up listeners', () => {
  const styles = new Map()
  const windowListeners = new Map()
  const viewportListeners = new Map()
  const listen = (listeners) => ({
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => {
      if (listeners.get(name) === callback) listeners.delete(name)
    },
  })
  const viewport = { height: 640, offsetTop: 0, ...listen(viewportListeners) }
  const browserWindow = {
    innerHeight: 800,
    visualViewport: viewport,
    ...listen(windowListeners),
  }
  const root = {
    style: {
      setProperty: (name, value) => styles.set(name, value),
      removeProperty: (name) => styles.delete(name),
    },
  }
  const cleanup = observeAppViewportHeight(root, browserWindow)
  assert.equal(styles.get('--app-height'), '640px')
  assert.equal(styles.get('--app-viewport-bottom-inset'), '160px')
  viewport.height = 520
  viewportListeners.get('resize')()
  assert.equal(styles.get('--app-height'), '520px')
  assert.equal(styles.get('--app-viewport-bottom-inset'), '280px')
  viewport.offsetTop = 100
  viewportListeners.get('scroll')()
  assert.equal(styles.get('--app-viewport-bottom-inset'), '180px')
  cleanup()
  assert.equal(styles.has('--app-height'), false)
  assert.equal(styles.has('--app-viewport-bottom-inset'), false)
  assert.equal(windowListeners.size, 0)
  assert.equal(viewportListeners.size, 0)
})

test('message send button is disabled while checking access or sending', async () => {
  const source = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('Notifications.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  function find(node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === 'button' &&
        node.getText(tree).includes("messageBusy ? 'Kontrol ediliyor…' : editingDirectMessageId ? 'Kaydet' : 'Gönder'")) return node
    return ts.forEachChild(node, find)
  }
  const button = find(tree)
  assert.ok(button)
  const code = ts.transpileModule(`return (${button.getText(tree)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText
  const { createElement } = await import('react')
  const render = new Function('React', 'features', 'editingDirectMessageId', 'messageBusy', code)
  assert.deepEqual(render({ createElement }, { 'direct-messages': true }, null, false).props.children, 'Gönder')
  assert.equal(render({ createElement }, { 'direct-messages': true }, null, false).props.disabled, false)
  assert.equal(render({ createElement }, { 'direct-messages': true }, null, true).props.children, 'Kontrol ediliyor…')
  assert.equal(render({ createElement }, { 'direct-messages': true }, null, true).props.disabled, true)
  assert.equal(render({ createElement }, { 'direct-messages': false }, null, false).props.disabled, true)
  assert.equal(render({ createElement }, { 'direct-messages': true }, 'id', false).props.children, 'Kaydet')
})

test('paid first-message approval gates queueing; declining leaves the draft unsent', async () => {
  const source = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('Notifications.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  function find(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'sendMessage') return node.initializer
    return ts.forEachChild(node, find)
  }
  const handler = find(tree)
  assert.ok(handler)
  function findQueue(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'queueMessage') return node.initializer
    return ts.forEachChild(node, findQueue)
  }
  const queue = findQueue(tree)
  assert.ok(queue)
  const code = ts.transpileModule(`const queueMessage = ${queue.getText(tree)}; return (${handler.getText(tree)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText
  const messages = []
  const queued = []
  const makeHandler = new Function('conversation', 'messageDraft', 'messageBusy', 'editingDirectMessageId',
    'setMessageError', 'stopTyping', 'outbox', 'setMessageDraft', 'setDirectReplyTarget', 'directReplyTarget',
    'conversationRef', 'getMessageAccess', 'setMessageBusy', 'navigator', 'window', code)
  const event = { preventDefault() {} }
  const target = { friendId: 'friend', friendName: 'Ada' }
  const draftChanges = []
  const createHandler = (draft, approved) => makeHandler(target, draft, false, null,
    (value) => messages.push(value), () => {}, { enqueue: (...args) => queued.push(args) },
    (value) => draftChanges.push(value), () => {}, null,
    { current: target }, async () => ({ active: false, price: 5, durationMinutes: 30 }),
    () => {}, { onLine: true }, { confirm: () => approved })
  await createHandler('mesajım', false)(event)
  assert.equal(queued.length, 0)
  assert.deepEqual(draftChanges, [])
  assert.deepEqual(messages, [null])
  await createHandler('mesajım', true)(event)
  assert.equal(queued.length, 1)
  assert.deepEqual(queued[0], ['friend', 'Ada', 'mesajım', undefined, {
    expectedPrice: 5, expectedDurationMinutes: 30, confirmStart: true,
  }])
  assert.deepEqual(draftChanges, [''])
  await createHandler('  ', true)(event)
  assert.equal(messages.at(-1), 'Önce bir mesaj yaz.')
})
