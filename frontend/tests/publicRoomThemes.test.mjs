import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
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
const roomSortingSource = await readFile(new URL('../src/lib/roomSorting.ts', import.meta.url), 'utf8')
const roomSortingCompiled = ts.transpileModule(roomSortingSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from './publicRoomThemes'", `from 'data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}'`)
const { publicRoomLayout } = await import(`data:text/javascript;base64,${Buffer.from(roomSortingCompiled).toString('base64')}`)

test('public lobby layout separates featured rooms, games and remaining rooms', () => {
  const room = (id, category, voiceCount, listenerCount) => ({
    id, name: id, joinCode: id, category, voiceCount, listenerCount, voiceMembers: [],
  })
  const layout = publicRoomLayout([
    room('c0000000-0000-0000-0000-000000000001', 'Dertleşme', 8, 20),
    room('c0000000-0000-0000-0000-000000000002', 'İlişkiler', 12, 30),
    room('c0000000-0000-0000-0000-000000000003', 'Müzik', 5, 10),
    room(GOLD_PARTY_ROOM_ID, 'Oyun', 20, 5),
  ])
  assert.deepEqual(layout.featured.map((item) => item.id), [
    'c0000000-0000-0000-0000-000000000002',
    'c0000000-0000-0000-0000-000000000001',
  ])
  assert.deepEqual(layout.games.map((item) => item.id), [GOLD_PARTY_ROOM_ID])
  assert.deepEqual(layout.remaining.map((item) => item.id), [
    'c0000000-0000-0000-0000-000000000003',
  ])
  const goldDisabledLayout = publicRoomLayout([
    room('c0000000-0000-0000-0000-000000000001', 'Dertleşme', 8, 20),
    room(GOLD_PARTY_ROOM_ID, 'Oyun', 20, 5),
  ], false)
  assert.deepEqual(goldDisabledLayout.games, [])
  assert.deepEqual(goldDisabledLayout.featured.map((item) => item.id), [
    'c0000000-0000-0000-0000-000000000001',
  ])
  const microphoneRoomId = 'c0000000-0000-0000-0000-000000000004'
  const emptyRoomLayout = publicRoomLayout([
    room('c0000000-0000-0000-0000-000000000001', 'Dertleşme', 0, 0),
    room(microphoneRoomId, 'Müzik', 0, 0),
  ])
  assert.equal(emptyRoomLayout.featured[0].id, microphoneRoomId)
  const adminSelectedLayout = publicRoomLayout([
    { ...room('c0000000-0000-0000-0000-000000000001', 'Dertleşme', 30, 0), isFeaturedPublicRoom: true },
    room(microphoneRoomId, 'Müzik', 0, 0),
  ])
  assert.equal(adminSelectedLayout.featured[0].id, 'c0000000-0000-0000-0000-000000000001')
  const participantDrivenLayout = publicRoomLayout([
    room('c0000000-0000-0000-0000-000000000001', 'Dertleşme', 2, 0),
    room(microphoneRoomId, 'Müzik', 0, 0),
  ])
  assert.equal(participantDrivenLayout.featured[0].id, 'c0000000-0000-0000-0000-000000000001')
  assert.match(lobby, /publicRoomLayoutResult\.featured\.slice\(0, 1\)\.map/)
  assert.match(lobby, /RoomMembersCarousel members=\{preview\.voiceMembers\} onJoin=\{onJoin\}/)
  assert.match(lobby, /public-game-strip/)
  assert.match(lobby, /publicRoomLayoutResult\.games\.map/)
  const gameCards = lobby.slice(lobby.indexOf('publicRoomLayoutResult.games.map'), lobby.indexOf('adminControlRoom &&', lobby.indexOf('publicRoomLayoutResult.games.map')))
  assert.match(gameCards, /<VoicePreview preview=\{\{ \.\.\.room, voiceCapacity: null \}\} \/>/)
  assert.match(lobby, /goldEnabled && canViewGameRooms && publicRoomLayoutResult\.games\.length > 0/)
  assert.match(lobby, /canAccessGameRooms\(moderationAccess\)/)
  assert.doesNotMatch(lobby, /Çarkıfelek|Oyun Keyfi/)
  assert.match(lobby, /publicRoomsForGrid\.map/)
  assert.match(lobby, /publicRoomsForGrid = \[\.\.\.publicRoomLayoutResult\.featured\.slice\(1\), \.\.\.publicRoomLayoutResult\.remaining\]/)
  assert.match(lobby, /HOŞ GELDİN 2027[\s\S]*Yeni yılda da birlikte[\s\S]*Senin için odalar/)
  assert.match(lobby, /publicActiveCount = publicRooms\.reduce/)
  assert.match(lobby, /public-rooms-festive-art/)
  assert.match(lobby, /<VoicePreview preview=\{room\} compactCounts/)
  assert.match(css, /\.public-room-compact \.room-voice-members, \.public-room-compact \.private-room-members/)
  assert.match(css, /\.public-room-list-remaining \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 9px;/)
  assert.match(css, /\.public-game-strip-list \{[^}]*repeat\(3/)
  assert.match(css, /\.public-game-card \.room-voice-preview \{[^}]*z-index: 4/)
  assert.match(css, /public-room\.public-room-featured/)
})

test('public room banner does not include holiday music', () => {
  assert.doesNotMatch(lobby, /HolidayMusicControl|Yılbaşı müziği/)
  assert.doesNotMatch(css, /\.public-rooms-music/)
})

test('New Year mode defaults on, is admin-configurable, and gates festive lobby elements', async () => {
  const adminPanel = await readFile(new URL('../src/components/AdminPanel.tsx', import.meta.url), 'utf8')
  assert.match(lobby, /socialFeatures\?\.\['new-year-mode'\] !== false/)
  assert.match(lobby, /\{newYearModeEnabled && \(\s*<header className="public-rooms-intro public-rooms-festive">/)
  assert.match(adminPanel, /setSocialFeature\('new-year-mode', enabled\)/)
  assert.match(adminPanel, /Yılbaşı modunu tüm kullanıcılara aç/)
})

test('other rooms retain their category theme', () => {
  assert.equal(publicRoomTheme('Müzik', 'another-room').icon, '♫')
  assert.equal(publicRoomTheme('Dinleme', 'another-room').icon, '🎧')
  assert.equal(publicRoomTheme('İlişkiler', 'another-room').icon, '♡')
})

test('Gold Party has a shared room id, gold theme and animated wheel preview', () => {
  assert.equal(publicRoomTheme('Oyun', GOLD_PARTY_ROOM_ID).className, 'topic-gold-party')
  assert.equal(publicRoomTheme('Oyun', GOLD_PARTY_ROOM_ID.toUpperCase()).className, 'topic-gold-party')
  assert.equal(publicRoomTheme('Oyun', GOLD_PARTY_ROOM_ID).icon, '🎡')
  assert.match(room, /import \{ BI_KAHVE_ROOM_ID, GOLD_PARTY_ROOM_ID, publicRoomTheme \} from '\.\.\/lib\/publicRoomThemes'/)
  assert.match(lobby, /room\.id\.toLowerCase\(\) === GOLD_PARTY_ROOM_ID/)
  assert.match(lobby, /public-room-gold-wheel-disc/)
  assert.match(css, /\.public-game-wheel-disc \{[^}]*animation: public-game-wheel-spin 12s cubic-bezier\(\.15,\.7,\.25,1\) infinite, public-game-wheel-glow 1\.3s ease-in-out infinite alternate/)
  assert.match(css, /\.public-game-stars \{[^}]*animation: public-game-stars-shine 1s ease-in-out infinite alternate/)
  assert.match(lobby, /public-game-result-15/)
  assert.match(lobby, /public-game-result-8/)
  assert.match(lobby, /public-game-result-3/)
  assert.match(css, /24% \{ transform: rotate\(1080deg\); \}[\s\S]*?33% \{ transform: rotate\(1080deg\); \}[\s\S]*?57% \{ transform: rotate\(2160deg\); \}[\s\S]*?66% \{ transform: rotate\(2160deg\); \}/)
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*?\.public-game-result-3 \{ opacity: 1;/)
  assert.match(css, /\.public-room-gold-wheel-disc \{[^}]*animation: public-room-gold-wheel-spin 3s linear infinite/)
  assert.match(css, /@keyframes public-room-gold-wheel-spin \{ from \{ transform: rotate\(0deg\); \} to \{ transform: rotate\(360deg\); \} \}/)
  assert.match(lobby, /room\.id\.toLowerCase\(\) === GOLD_PARTY_ROOM_ID \?/)
  assert.match(css, /\.public-room-gold-theme \{[^}]*url\("\/room-themes\/gold-party\.png"\)/)
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*?\.public-game-wheel-disc, \.public-game-stars, \.public-room-gold-wheel-disc, \.public-room-gold-theme > span \{ animation: none;/)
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

test('Mikrofon Sende has its own artwork in the room and on its card', async () => {
  const microphoneRoom = 'c0000000-0000-0000-0000-000000000004'
  assert.equal(publicRoomTheme('Müzik', microphoneRoom, 'Şarkı Söyle').className, 'topic-microphone')
  assert.equal(publicRoomTheme('Müzik', microphoneRoom.toUpperCase(), 'Yeniden adlandırıldı').icon, '🎙️')
  assert.equal(publicRoomTheme('Müzik', 'other-id', 'Mikrofon Sende').className, 'topic-music')
  assert.match(lobby, /publicRoomTheme\(room\.category, room\.id\)/)
  assert.match(room, /state\.isPublic \? publicRoomTheme\(state\.category, state\.roomId\)\?\.className : undefined/)
  assert.match(room, /roomThemeClass === 'topic-microphone'/)
  assert.match(room, /isMikrofonRoom \? ' mikrofon-sende-room'/)
  assert.match(room, /data-room-themed=\{[^}]*isMikrofonRoom/)
  assert.match(css, /\.public-room\.topic-microphone:not\(\[data-admin-background="true"\]\)::before \{[^}]*mikrofon-sende\.png/)
  assert.match(css, /\.app-shell\.mikrofon-sende-room:not\(\.room-admin-background\) \{[^}]*mikrofon-sende\.png/)
  assert.ok((await readFile(new URL('../public/room-themes/mikrofon-sende.png', import.meta.url))).length > 0)
})

test('Şarkı Dinle has its own artwork in the room and on its card', async () => {
  const listeningRoom = 'c0000000-0000-0000-0000-000000000003'
  assert.equal(publicRoomTheme('Müzik', listeningRoom, 'Şarkı Dinle').className, 'topic-listening')
  assert.equal(publicRoomTheme('Müzik', listeningRoom.toUpperCase(), 'Yeniden adlandırıldı').icon, '🎧')
  assert.equal(publicRoomTheme('Müzik', 'other-id', 'Birlikte Dinle').className, 'topic-music')
  assert.match(room, /roomThemeClass === 'topic-listening'/)
  assert.match(room, /isListeningRoom \? ' birlikte-dinle-room'/)
  assert.match(room, /data-room-themed=\{[^}]*isListeningRoom/)
  assert.match(css, /\.public-room\.topic-listening:not\(\[data-admin-background="true"\]\)::before \{[^}]*birlikte-dinle\.png/)
  assert.match(css, /\.app-shell\.birlikte-dinle-room:not\(\.room-admin-background\) \{[^}]*birlikte-dinle\.png/)
  assert.ok((await readFile(new URL('../public/room-themes/birlikte-dinle.png', import.meta.url))).length > 0)
})

test('Biraz Dertleşelim artwork is limited to its public room', async () => {
  const supportRoom = 'c0000000-0000-0000-0000-000000000001'
  assert.equal(publicRoomTheme('Dertleşme', supportRoom).className, 'topic-support-room')
  assert.equal(publicRoomTheme('Sohbet', supportRoom.toUpperCase()).className, 'topic-support-room')
  assert.equal(publicRoomTheme('Dertleşme', 'other-id').className, 'topic-support')
  assert.match(room, /roomThemeClass === 'topic-support-room'/)
  assert.match(room, /isSupportRoom \? ' biraz-dertleselim-room'/)
  assert.match(room, /data-room-themed=\{[^}]*isSupportRoom/)
  assert.ok((await readFile(new URL('../public/room-themes/biraz-dertleselim.png', import.meta.url))).length > 0)
})

test('Gönül İşleri artwork is limited to its public room', async () => {
  const relationshipsRoom = 'c0000000-0000-0000-0000-000000000002'
  assert.equal(publicRoomTheme('İlişkiler', relationshipsRoom).className, 'topic-relationships-room')
  assert.equal(publicRoomTheme('Sohbet', relationshipsRoom.toUpperCase()).className, 'topic-relationships-room')
  assert.equal(publicRoomTheme('İlişkiler', 'other-id').className, 'topic-relationships')
  assert.match(room, /roomThemeClass === 'topic-relationships-room'/)
  assert.match(room, /isRelationshipsRoom \? ' gonul-isleri-room'/)
  assert.match(room, /data-room-themed=\{[^}]*isRelationshipsRoom/)
  assert.ok((await readFile(new URL('../public/room-themes/gonul-isleri.png', import.meta.url))).length > 0)
})

test('public room artwork reaches card and room styles while admin background takes precedence', async (t) => {
  let chrome
  for (const candidate of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)) {
    try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
  }
  if (!chrome) return t.skip('Chrome is not installed')
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-public-themes-'))
  try {
    const themes = [
      [publicRoomTheme('Müzik', 'c0000000-0000-0000-0000-000000000003').className, 'birlikte-dinle-room', 'birlikte-dinle.png'],
      [publicRoomTheme('Müzik', 'c0000000-0000-0000-0000-000000000004').className, 'mikrofon-sende-room', 'mikrofon-sende.png'],
      [publicRoomTheme('Dertleşme', 'c0000000-0000-0000-0000-000000000001').className, 'biraz-dertleselim-room', 'biraz-dertleselim.png'],
      [publicRoomTheme('İlişkiler', 'c0000000-0000-0000-0000-000000000002').className, 'gonul-isleri-room', 'gonul-isleri.png'],
    ]
    const markup = themes.map(([card, shell]) => `
      <article class="public-room ${card}"></article>
      <main class="app-shell ${shell}"></main>
      <article class="public-room ${card}" data-admin-background="true"></article>
      <main class="app-shell ${shell} room-admin-background" style="background-image: url('/admin-room-background.jpg')"></main>`).join('')
    const file = join(dir, 'themes.html')
    await writeFile(file, `<!doctype html><link rel="stylesheet" href="${new URL('../src/App.css', import.meta.url)}">
      ${markup}<pre id="result"></pre><script>
        document.querySelector('#result').textContent = JSON.stringify([...document.querySelectorAll('article, main')].map(el =>
          getComputedStyle(el, el.tagName === 'ARTICLE' ? '::before' : null).backgroundImage))
      </script>`)
    for (const width of [390, 1200]) {
      const result = spawnSync(chrome, ['--headless', '--disable-gpu', '--disable-dev-shm-usage',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--window-size=${width},900`,
        `--user-data-dir=${join(dir, `profile-${width}`)}`, '--dump-dom', pathToFileURL(file).href],
      { encoding: 'utf8', timeout: 30000 })
      assert.equal(result.status, 0, result.stderr)
      const images = JSON.parse(result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1] ?? 'null')
      assert.ok(images, 'browser did not return background styles')
      themes.forEach(([, , artwork], i) => {
        assert.ok(images[i * 4].includes(artwork), images[i * 4])
        assert.ok(images[i * 4 + 1].includes(artwork), images[i * 4 + 1])
        assert.ok(images[i * 4 + 2].includes('admin-room-background.jpg'), images[i * 4 + 2])
        assert.ok(images[i * 4 + 3].includes('admin-room-background.jpg'), images[i * 4 + 3])
      })
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('public room cards and festive banner remain readable and clickable on narrow screens', async (t) => {
  let chrome
  for (const candidate of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)) {
    try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
  }
  if (!chrome) return t.skip('Chrome is not installed')
  const dir = await mkdtemp(join(tmpdir(), 'togetherly-public-layout-'))
  try {
    const file = join(dir, 'layout.html')
    await writeFile(file, `<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width">
      <link rel="stylesheet" href="${new URL('../src/index.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/App.css', import.meta.url)}">
      <link rel="stylesheet" href="${new URL('../src/modernAppearance.css', import.meta.url)}">
      <main class="public-rooms-card">
        <header class="public-rooms-intro public-rooms-festive">
          <div class="public-rooms-intro-copy"><span class="public-rooms-eyebrow">HOŞ GELDİN 2027</span><h1>Yeni yılda da birlikte</h1><p>Sohbet, müzik ve oyun için bir oda seç.</p></div>
          <div class="public-rooms-tools"><span class="public-rooms-live"><i></i>0 kişi aktif</span></div>
          <span class="public-rooms-festive-art"><span>🦌</span><span>🦌</span><span>🦌</span><b>🎅</b><i>🛷</i></span>
        </header>
        <div class="public-room-list"><article class="public-room public-room-featured public-room-hero topic-support-room">
          <button class="public-room-entry" aria-label="Odaya gir"></button><div class="public-room-icon">☁</div>
          <div class="public-room-info"><span class="public-room-featured-label">✦ ÖNE ÇIKAN ODA</span><small class="public-room-category">DERTLEŞME</small><strong>Biraz Dertleşelim</strong>
            <div class="room-voice-preview"><div class="public-room-counts"><div class="room-card-counts"><span>🎙 0/4</span><span>♬ 0</span></div></div></div>
          </div><span class="public-room-featured-arrow"><svg viewBox="0 0 24 24"><path d="M7 17 17 7"/></svg></span>
        </article></div>
        <div class="public-room-list public-room-list-remaining"><article class="public-room public-room-compact topic-relationships-room">
          <button class="public-room-entry" aria-label="Odaya gir"></button><div class="public-room-icon">♡</div>
          <div class="public-room-info"><small class="public-room-category">İLİŞKİLER</small><strong>Gönül İşleri</strong>
            <div class="room-voice-preview"><div class="public-room-counts"><div class="room-card-counts"><span>🎙 1/4</span><span>♬ 0</span></div></div>
              <div class="room-voice-members" role="region" tabindex="0" aria-label="Sesteki kişiler"><span class="room-voice-member">Deniz</span><span class="room-voice-member">Ece</span></div>
            </div>
          </div>
        </article></div>
      </main><pre id="result"></pre><script>
        const results = [];
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const overlaps = (a,b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
        const hit = selector => { const r = rect(selector); return document.elementFromPoint((r.left+r.right)/2, (r.top+r.bottom)/2)?.className; };
        for (const width of [320, 390, 720]) for (const theme of ['night', 'day']) for (const appearance of ['classic', 'modern']) {
          document.documentElement.dataset.appTheme = theme; document.documentElement.dataset.appearance = appearance;
          document.querySelector('main').style.width = width + 'px';
          const intro = document.querySelector('.public-rooms-intro');
          results.push({width, theme, appearance,
            artCopyOverlap: overlaps(rect('.public-rooms-festive-art'), rect('.public-rooms-intro-copy')),
            artCountOverlap: overlaps(rect('.public-rooms-festive-art'), rect('.public-rooms-live')),
            countTitleOverlap: overlaps(rect('.public-room-hero .public-room-counts'), rect('.public-room-hero strong')),
            introOverflow: intro.scrollWidth > intro.clientWidth + 1,
            heroHit: hit('.public-room-hero strong'), compactHit: hit('.public-room-compact strong'),
            memberHit: hit('.room-voice-member')});
        }
        document.querySelector('#result').textContent = JSON.stringify(results);
      </script>`)
    const result = spawnSync(chrome, ['--headless', '--disable-gpu', '--disable-dev-shm-usage',
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--window-size=500,1200',
      `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', pathToFileURL(file).href],
    { encoding: 'utf8', timeout: 30000 })
    assert.equal(result.status, 0, result.stderr)
    const results = JSON.parse(result.stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1] ?? 'null')
    assert.ok(results, 'browser did not return layout measurements')
    for (const layout of results) {
      const label = `${layout.width}px ${layout.theme} ${layout.appearance}`
      assert.equal(layout.artCopyOverlap || layout.artCountOverlap || layout.countTitleOverlap || layout.introOverflow, false, label)
      assert.equal(layout.heroHit, 'public-room-entry', label)
      assert.equal(layout.compactHit, 'public-room-entry', label)
      assert.equal(layout.memberHit, 'room-voice-member', label)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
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
