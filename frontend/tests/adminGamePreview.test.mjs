import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('every game renders its real screen with offline sample data', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const [{ AdminGamePreview }, { GAMES }] = await Promise.all([
      server.ssrLoadModule('/src/components/AdminGamePreview.tsx'),
      server.ssrLoadModule('/src/lib/games.ts'),
    ])
    for (const game of GAMES) {
      const html = renderToStaticMarkup(React.createElement(AdminGamePreview, { game: game.id }))
      assert.ok(html.includes(game.id === 'okey101' ? 'class="okey101-table"' : '<section'),
        `${game.name} should render an actual game screen`)
      if (game.id !== 'element-parkour')
        assert.ok(html.includes('Deniz'), `${game.name} should display sample players`)
    }
  } finally {
    await server.close()
  }
})

test('the control room displays public room and game sections without a redundant join button', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { AdminControlRoom } = await server.ssrLoadModule('/src/components/AdminControlRoom.tsx')
    const props = { isPrimaryAdmin: true, canViewReports: true, onEnterRoom: async () => true }
    const inside = renderToStaticMarkup(React.createElement(AdminControlRoom, { ...props, controlRoomCode: 'ADMIN' }))
    assert.match(inside, /Public odalar/)
    assert.match(inside, /Oyun önizlemeleri/)
    assert.match(inside, /101 Okey/)
    assert.doesNotMatch(inside, /Yönetim odasına gir/)
    const panel = renderToStaticMarkup(React.createElement(AdminControlRoom, props))
    assert.match(panel, /Yönetim odasına gir/)
  } finally {
    await server.close()
  }
})

test('Renk Sırası uses a full screen with accessible room seats and confirmed move feedback', { timeout: 60_000 }, async (t) => {
  let chrome
  for (const candidate of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)) {
    try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
  }
  if (!chrome) return t.skip('Chrome is not installed')
  const profile = await mkdtemp(join(tmpdir(), 'togetherly-color-turn-'))
  const server = await createServer({
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'color-turn-test-wait-window',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          if (!html.includes("import { ColorTurnScreen, ColorTurnTable } from '/src/components/ColorTurnTable.tsx'")) return html
          const waitLoop = 'for (let i = 0; i < 100; i++)'
          if (!html.includes(waitLoop)) throw new Error('Renk Sırası bekleme döngüsü bulunamadı')
          return html.replace(waitLoop, 'for (let i = 0; i < 160; i++)')
        },
      },
    }],
  })
  try {
    await server.listen()
    const pairSeatSizes = new Map()
    for (const [width, height, theme, capacity, publicRoom] of [
      [320, 640, 'day', 2], [390, 760, 'day', 2], [740, 360, 'night', 2], [1024, 768, 'night', 2],
      [320, 640, 'day', 6], [390, 760, 'day', 6, true], [1024, 768, 'night', 6],
    ]) {
      const url = new URL(`tests/fixtures/colorTurn.html?width=${width}&height=${height}&theme=${theme}&capacity=${capacity}`, server.resolvedUrls.local[0])
      if (publicRoom) url.searchParams.set('publicRoom', '1')
      const { stdout } = await promisify(execFile)(chrome, [
        '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
        '--force-device-scale-factor=2',
        `--user-data-dir=${profile}`, `--window-size=${width},844`, '--virtual-time-budget=10000', '--dump-dom', url.href,
      ], { timeout: 15_000 })
      assert.equal(stdout.match(/data-result="([^"]*)"/)?.[1], 'ok', `${width}×${height} ${theme}, capacity ${capacity}`)
      const seatSize = stdout.match(/data-seat-size="([^"]*)"/)?.[1]
      assert.ok(seatSize)
      if (capacity === 2) pairSeatSizes.set(width, seatSize)
      else assert.equal(seatSize, pairSeatSizes.get(width), `pair and group avatars at ${width}×${height}`)
    }
    const previewUrl = new URL('tests/fixtures/colorTurn.html?adminPreview=1', server.resolvedUrls.local[0])
    const { stdout } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', previewUrl.href,
    ], { timeout: 15_000 })
    assert.equal(stdout.match(/data-result="([^"]*)"/)?.[1], 'ok', 'Seed preview removes a played card')
    const drawUrl = new URL('tests/fixtures/colorTurn.html?autoDraw=1', server.resolvedUrls.local[0])
    const { stdout: drawOutput } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', drawUrl.href,
    ], { timeout: 15_000 })
    assert.equal(drawOutput.match(/data-result="([^"]*)"/)?.[1], 'ok', 'Empty turn draws once and highlights the drawn special card')
    const sequenceUrl = new URL('tests/fixtures/colorTurn.html?drawSequence=1', server.resolvedUrls.local[0])
    const { stdout: sequenceOutput } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', sequenceUrl.href,
    ], { timeout: 15_000 })
    assert.equal(sequenceOutput.match(/data-result="([^"]*)"/)?.[1], 'ok', 'Draws animate in sequence before the next automatic turn')
    const failureUrl = new URL('tests/fixtures/colorTurn.html?drawFailure=1', server.resolvedUrls.local[0])
    const { stdout: failureOutput } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', failureUrl.href,
    ], { timeout: 15_000 })
    assert.equal(failureOutput.match(/data-result="([^"]*)"/)?.[1], 'ok', 'Failed automatic draw offers a manual retry')
    const soundUrl = new URL('tests/fixtures/colorTurn.html?sound=1', server.resolvedUrls.local[0])
    const { stdout: soundOutput } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', soundUrl.href,
    ], { timeout: 15_000 })
    assert.equal(soundOutput.match(/data-result="([^"]*)"/)?.[1], 'ok', 'Special cards have distinct sounds and can be muted')
  } finally {
    await server.close()
    await rm(profile, { recursive: true, force: true })
  }
})
