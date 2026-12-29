import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/publicRoomThemes.ts', import.meta.url), 'utf8')
const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const wheelCss = await readFile(new URL('../src/components/GoldWheel.css', import.meta.url), 'utf8')
const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { BI_KAHVE_ROOM_ID, GOLD_PARTY_ROOM_ID, publicRoomTheme } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('listening room has headphones without changing other music rooms or category selection', () => {
  const listeningRoom = 'c0000000-0000-0000-0000-000000000003'
  assert.equal(publicRoomTheme('Müzik', listeningRoom).icon, '🎧')
  assert.equal(publicRoomTheme('Müzik', 'c0000000-0000-0000-0000-000000000004').icon, '♫')
  assert.equal(publicRoomTheme('Dinleme', 'another-room').icon, '🎧')
  assert.equal(publicRoomTheme('İlişkiler', listeningRoom).icon, '♡')
})

test('Gold Party has a shared room id, gold theme and animated wheel preview', () => {
  assert.equal(publicRoomTheme('Oyun', GOLD_PARTY_ROOM_ID).className, 'topic-gold-party')
  assert.equal(publicRoomTheme('Oyun', GOLD_PARTY_ROOM_ID.toUpperCase()).className, 'topic-gold-party')
  assert.equal(publicRoomTheme('Oyun', GOLD_PARTY_ROOM_ID).icon, '🎡')
  assert.match(room, /import \{ BI_KAHVE_ROOM_ID, GOLD_PARTY_ROOM_ID \} from '\.\.\/lib\/publicRoomThemes'/)
  assert.match(lobby, /room\.id\.toLowerCase\(\) === GOLD_PARTY_ROOM_ID/)
  assert.match(lobby, /public-room-gold-wheel-disc/)
  assert.match(css, /\.public-room-gold-wheel-disc \{[^}]*animation: public-room-gold-wheel-spin/)
  assert.match(lobby, /room\.id\.toLowerCase\(\) === GOLD_PARTY_ROOM_ID && !room\.adminBackgroundEnabled/)
  assert.match(css, /\.public-room-gold-theme \{[^}]*url\("\/room-themes\/gold-party\.png"\)/)
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*?\.public-room-gold-wheel-disc, \.public-room-gold-theme > span \{ animation: none;/)
})

test('Bi Kahve uses the supplied artwork inside and on its card, without overriding admin backgrounds', async () => {
  assert.equal(publicRoomTheme('Sohbet', BI_KAHVE_ROOM_ID).className, 'topic-coffee')
  assert.equal(publicRoomTheme('Sohbet', BI_KAHVE_ROOM_ID.toUpperCase()).icon, '☕')
  assert.equal(publicRoomTheme('Sohbet', 'c0000000-0000-0000-0000-000000000006').className, 'topic-default')
  assert.match(room, /state\.roomId\.toLowerCase\(\) === BI_KAHVE_ROOM_ID \? ' bi-kahve-room'/)
  assert.match(room, /data-room-themed=\{activeThemeStyle \|\| state\.roomId\.toLowerCase\(\) === BI_KAHVE_ROOM_ID/)
  assert.match(css, /\.public-room\.topic-coffee:not\(\[data-admin-background="true"\]\)::before \{[^}]*bi-kahve\.png/)
  assert.match(css, /\.app-shell\.bi-kahve-room:not\(\.room-admin-background\) \{[^}]*bi-kahve\.png/)
  assert.ok((await readFile(new URL('../public/room-themes/bi-kahve.png', import.meta.url))).length > 0)
})

test('Gold Party background uses its bundled artwork without replacing the admin background', async () => {
  assert.match(wheelCss, /\.app-shell\.gold-party-room:not\(\.room-admin-background\) \{[^}]*url\("\/room-themes\/gold-party\.png"\)/)
  assert.ok((await readFile(new URL('../public/room-themes/gold-party.png', import.meta.url))).length > 0)
})

test('admin presence keeps occupied seat avatars opaque and adds an arrival cue', () => {
  assert.match(css, /\.room-admin-background \.room-seat\.occupied \.room-seat-avatar,[\s\S]*?\.app-shell\[data-room-themed\] \.room-seat\.occupied \.room-seat-avatar-wrap video \{ opacity: 1; \}/)
  assert.match(room, /hasAdminRoomBackground && \(\s*<span className="room-admin-presence" role="img" aria-label="Oda yöneticisi odada"/)
  assert.match(css, /\.room-admin-presence \{[^}]*animation: room-admin-presence-arrive/)
})
