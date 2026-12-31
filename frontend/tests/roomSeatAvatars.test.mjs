import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/RoomSeatAvatars.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const avatarSource = await readFile(new URL('../src/lib/Avatar.tsx', import.meta.url), 'utf8')
const featuredAvatarSource = await readFile(new URL('../src/lib/featuredAvatars.tsx', import.meta.url), 'utf8')
const lobbySource = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from '../lib/Avatar'", "from 'data:text/javascript,export function Avatar(props){return props.name}'")
const { RoomSeatAvatars } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const carouselSource = await readFile(new URL('../src/components/RoomMembersCarousel.tsx', import.meta.url), 'utf8')
const carouselCompiled = ts.transpileModule(carouselSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", "from 'data:text/javascript,export const useRef=(v)=>globalThis.roomCarouselHooks.ref(v);export const useState=(v)=>globalThis.roomCarouselHooks.state(v);export const useEffect=(f)=>globalThis.roomCarouselHooks.effects.push(f);export const useCallback=(f)=>f'")
  .replace("from './RoomSeatAvatars'", "from 'data:text/javascript,export function RoomSeatAvatars(){}'")
const { RoomMembersCarousel } = await import(`data:text/javascript;base64,${Buffer.from(carouselCompiled).toString('base64')}`)

test('seat previews show occupied avatars and the remaining empty seats', () => {
  for (const [capacity, members, empty] of [
    [4, [{ displayName: 'Deniz' }], 3],
    [6, [{ displayName: 'Deniz' }], 5],
    [4, [], 4],
    [4, Array.from({ length: 4 }, (_, i) => ({ displayName: `Kişi ${i}` })), 0],
    [2, Array.from({ length: 3 }, (_, i) => ({ displayName: `Kişi ${i}` })), 0],
  ]) {
    const markup = renderToStaticMarkup(createElement(RoomSeatAvatars, { members, capacity }))
    assert.equal((markup.match(/class="private-room-member"/g) ?? []).length, Math.max(capacity, members.length))
    assert.equal((markup.match(/aria-label="Boş koltuk"/g) ?? []).length, empty)
    if (members.length) assert.match(markup, new RegExp(members[0].displayName))
  }
})

test('room seat previews have no edge shadows and room counts stay at the card top right', () => {
  assert.doesNotMatch(styles, /\.private-room-members-wrap\.is-auto-scrolling::(?:before|after)/)
  assert.match(styles, /\.public-room-counts\s*\{[^}]*position:\s*absolute;[^}]*top:\s*14px;[^}]*right:\s*14px;/)
  assert.match(lobbySource, /className="public-room-counts"><RoomCardCounts/)
})

test('room-list member avatars and labels stay clearly visible against card artwork', () => {
  assert.match(styles, /\.private-room-member \.avatar-art \{[^}]*box-sizing: border-box; width: 44px; height: 44px;[^}]*border: 2px solid rgba\(255,255,255,\.88\);[^}]*box-shadow: 0 2px 7px rgba\(0,0,0,\.52\)/)
  assert.match(styles, /\.private-room-member span \{[^}]*font-size: 11px; font-weight: 600/)
  assert.match(styles, /@media \(max-width: 480px\)[\s\S]*?\.private-room-member \.avatar-art, \.private-room-member \.avatar-art\.avatar-photo, \.room-seat-avatar-empty \{[^}]*width: 40px; height: 40px;/)
})

test('avatar artwork and shared avatar frames use rounded-square shapes', () => {
  assert.match(styles, /\.avatar-art \{[^}]*border-radius: 22%/)
  assert.match(styles, /\.profile-avatar-button \{[^}]*border-radius: 18px/)
  assert.match(styles, /\.room-seat-avatar-wrap \{[^}]*border-radius: 16px/)
  assert.match(avatarSource, /<rect width="100" height="100" rx="14" fill=\{option\.background\}/)
  assert.match(avatarSource, /<rect width="64" height="64" rx="9" fill=\{option\.background\}/)
  assert.match(featuredAvatarSource, /<rect x="6" y="6" width="88" height="88" rx="10"/)
})

test('seat and room-card portraits fill their frames while participant lists retain the wider framing', async (t) => {
  let chrome
  for (const candidate of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)) {
    try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
  }
  if (!chrome) return t.skip('Chrome is not installed')
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-avatar-frame-'))
  try {
    const file = join(dir, 'frame.html')
    const image = '<img class="avatar-custom-image" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'100\' height=\'150\'%3E%3C/svg%3E">'
    await writeFile(file, `<!doctype html><link rel="stylesheet" href="${new URL('../src/App.css', import.meta.url)}">
      <span class="avatar-art" style="width:100px;height:100px">${image}</span>
      <div class="private-room-people"><div class="room-guests-dialog"><div class="public-listener-grid">
        <span class="avatar-art room-person-avatar" style="width:100px;height:100px">${image}</span>
      </div></div></div>
      <div class="private-room-people">
        <article class="room-person-card" style="width:200px;height:266px">
          <span class="room-person-avatar avatar-art" style="width:200px;height:266px">${image}</span>
        </article>
      </div>
      <div class="room-seats" style="position:relative;width:100px;height:150px">
        <span class="avatar-art room-seat-avatar" style="width:100px;height:150px">${image}</span>
      </div>
      <span class="avatar-art cinema-seat-avatar" style="width:100px;height:150px">${image}</span>
      <article class="private-room-card" style="width:min(600px,90vw)">
        <div class="private-room-portrait"><span class="avatar-art">${image}</span></div>
        <div class="private-room-content">Herkese açık oda</div>
      </article>
      <article class="private-room-card one-to-one" style="width:min(600px,90vw)">
        <div class="private-room-portrait"><span class="avatar-art">${image}</span></div>
        <div class="private-room-content">İkili oda</div>
        <div class="private-room-portrait"><span class="avatar-art">${image}</span></div>
      </article>
      <pre id="result"></pre><script>
        document.querySelector('#result').textContent = btoa(JSON.stringify(
          [...document.querySelectorAll('.avatar-custom-image')].map(img => {
            const frame = img.parentElement.getBoundingClientRect(), box = img.getBoundingClientRect(), style = getComputedStyle(img);
            const portrait = img.closest('.private-room-portrait');
            const portraitBox = portrait?.getBoundingClientRect();
            return { parent: img.parentElement.className, pair: !!img.closest('.room-person-card'), portrait: !!portrait, card: portrait?.closest('.private-room-card')?.className, width: box.width / frame.width, height: box.height / frame.height, frameWidth: portraitBox ? frame.width / portraitBox.width : 1, frameHeight: portraitBox ? frame.height / portraitBox.height : 1, left: box.left - frame.left, top: box.top - frame.top, fit: style.objectFit, position: style.objectPosition, radius: style.borderRadius };
          })
        ));
      </script>`)
    for (const width of [390, 1280]) {
      const result = spawnSync(chrome, ['--headless', '--disable-gpu', '--disable-dev-shm-usage',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${join(dir, `profile-${width}`)}`,
        `--window-size=${width},844`, '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000 })
      assert.equal(result.status, 0, result.stderr)
      const encoded = result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1]
      assert.ok(encoded, 'browser did not return measurements')
      const checks = JSON.parse(Buffer.from(encoded, 'base64').toString())
      assert.equal(checks.length, 8)
      assert.equal(checks.filter((check) => check.portrait && check.card === 'private-room-card').length, 1)
      assert.equal(checks.filter((check) => check.portrait && check.card === 'private-room-card one-to-one').length, 2)
      for (const check of checks) {
        const fillsFrame = check.pair || check.portrait || /(?:room-seat-avatar|cinema-seat-avatar)/.test(check.parent)
        const size = fillsFrame ? 1 : 0.9
        assert.ok(Math.abs(check.width - size) < 0.01 && Math.abs(check.height - size) < 0.01, JSON.stringify(check))
        assert.equal(check.fit, fillsFrame ? 'cover' : 'contain')
        if (fillsFrame) assert.equal(check.position, '50% 0%')
        if (check.portrait) {
          assert.ok(Math.abs(check.frameWidth - 1) < 0.01 && Math.abs(check.frameHeight - 1) < 0.01, JSON.stringify(check))
          assert.ok(Math.abs(check.left) < 0.01 && Math.abs(check.top) < 0.01, JSON.stringify(check))
        }
        assert.equal(check.radius, '0px')
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('overflowing seat carousel moves in both directions and respects reduced motion', () => {
  const previousWindow = globalThis.window
  const strip = { scrollWidth: 101, clientWidth: 100, scrollLeft: 0 }
  const effects = []
  let refIndex = 0
  let stateIndex = 0
  let frame
  globalThis.roomCarouselHooks = {
    effects,
    ref: (value) => ({ current: refIndex++ === 0 ? strip : value }),
    state: (value) => [stateIndex++ === 1 ? true : value, () => {}],
  }
  globalThis.window = {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (callback) => { frame = callback; return 1 },
    cancelAnimationFrame: () => {},
  }
  try {
    RoomMembersCarousel({ members: [], capacity: 4 })
    const cleanup = effects[2]()
    frame(100)
    frame(150)
    assert.ok(strip.scrollLeft > 0)
    frame(200)
    assert.equal(strip.scrollLeft, 1)
    frame(250)
    assert.ok(strip.scrollLeft < 1)
    cleanup()
    frame = undefined
    globalThis.window.matchMedia = () => ({ matches: true })
    effects[2]()
    assert.equal(frame, undefined)
  } finally {
    globalThis.window = previousWindow
    delete globalThis.roomCarouselHooks
  }
})
