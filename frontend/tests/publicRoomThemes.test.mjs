import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/publicRoomThemes.ts', import.meta.url), 'utf8')
const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { publicRoomTheme } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('listening room has headphones without changing other music rooms or category selection', () => {
  const listeningRoom = 'c0000000-0000-0000-0000-000000000003'
  assert.equal(publicRoomTheme('Müzik', listeningRoom).icon, '🎧')
  assert.equal(publicRoomTheme('Müzik', 'c0000000-0000-0000-0000-000000000004').icon, '♫')
  assert.equal(publicRoomTheme('Dinleme', 'another-room').icon, '🎧')
  assert.equal(publicRoomTheme('İlişkiler', listeningRoom).icon, '♡')
})

test('admin presence keeps occupied seat avatars opaque and adds an arrival cue', () => {
  const opaqueSeats = css.match(/\.room-admin-background \.room-seat\.occupied \.room-seat-avatar,\s*\.room-admin-background \.room-seat\.occupied \.room-seat-avatar-wrap video \{([^}]+)\}/)
  assert.ok(opaqueSeats)
  assert.match(opaqueSeats[1], /opacity:\s*1/)
  assert.match(room, /hasAdminRoomBackground && \(\s*<span className="room-admin-presence" role="img" aria-label="Oda yöneticisi odada"/)
  assert.match(css, /\.room-admin-presence \{[^}]*animation: room-admin-presence-arrive/)
})
