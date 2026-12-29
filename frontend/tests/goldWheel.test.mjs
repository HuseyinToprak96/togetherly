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

test('wheel renders betting and result states with bounded recent history', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const [{ GoldWheel }, { goldWheelTargetRotation, goldWheelNextRefreshDelay }] = await Promise.all([
      server.ssrLoadModule('/src/components/GoldWheel.tsx'),
      server.ssrLoadModule('/src/lib/goldWheel.ts'),
    ])
    for (const previous of [0, 1530]) for (let color = 0; color < 6; color++) {
      const target = goldWheelTargetRotation(previous, color)
      assert.equal(((color * 60 - 60 + target) % 360 + 360) % 360, 270)
      assert.ok(target - previous >= 1080)
    }
    const props = {
      bets: { red: 100 }, enabled: true, secondsRemaining: 17, rotation: 0,
      leaderboard: [], winners: [{ accountId: '1', name: 'Deniz', amount: 500 }],
      recentResults: ['red', 'blue', 'green', 'purple', 'yellow', 'orange', 'red'],
      onBet: async () => {},
    }
    const settings = { bettingSeconds: 1, revealSeconds: 1, spinSeconds: 1, resultSeconds: 1, maximumBet: 1000, maximumColors: 3 }
    assert.equal(goldWheelNextRefreshDelay({ startedAt: 1000, phase: 'revealing', settings }, 2900), 125)
    assert.equal(goldWheelNextRefreshDelay({ startedAt: 1000, phase: 'spinning', settings }, 3990), 50)
    const betting = renderToStaticMarkup(React.createElement(GoldWheel, { ...props, phase: 'betting', multipliers: {} }))
    assert.match(betting, /Bahis için 17 saniye/)
    assert.equal((betting.match(/class="gold-wheel-recent-color"/g) ?? []).length, 6)
    assert.equal((betting.match(/class="gold-wheel-unassigned-value"/g) ?? []).length, 6)
    assert.ok(betting.indexOf('gold-wheel-unassigned') < betting.indexOf('gold-wheel-recent'))
    assert.equal((betting.match(/data-assigned="true"/g) ?? []).length, 0)
    const result = renderToStaticMarkup(React.createElement(GoldWheel, { ...props, phase: 'result', multipliers: { blue: 3 } }))
    assert.match(result, /Deniz: 500 altın/)
    assert.match(result, /data-multiplier="3" data-assigned="true"/)
    assert.match(result, /class="gold-wheel-unassigned-value" style="visibility:hidden">3x/)
    assert.match(result, /aria-disabled="true"/)
    const limited = renderToStaticMarkup(React.createElement(GoldWheel, {
      ...props, phase: 'betting', multipliers: {},
      settings: { bettingSeconds: 20, revealSeconds: 5, spinSeconds: 8, resultSeconds: 2, maximumBet: 100, maximumColors: 2 },
    }))
    assert.match(limited, /--gold-wheel-spin-duration:8s/)
    assert.equal((limited.match(/aria-disabled="true"/g) ?? []).length, 6)
  } finally { await server.close() }
})

test('gold wheel chips, color limits and top ten work together', { timeout: 30_000 }, async (t) => {
  if (process.getuid?.() === 0) return t.skip('Chrome sandbox requires a non-root user')
  let chrome
  for (const candidate of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)) {
    try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
  }
  if (!chrome) return t.skip('Chrome is not installed')
  const profile = await mkdtemp(join(tmpdir(), 'togetherly-gold-wheel-'))
  const server = await createServer({ logLevel: 'silent', server: { host: '127.0.0.1', port: 0 } })
  try {
    await server.listen()
    const url = new URL('tests/fixtures/goldWheel.html', server.resolvedUrls.local[0])
    const { stdout } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage',
      `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', url.href,
    ], { timeout: 20_000 })
    assert.equal(stdout.match(/data-result="([^"]*)"/)?.[1], 'ok')
    const previewUrl = new URL('tests/fixtures/goldWheelPreview.html?verify=1', server.resolvedUrls.local[0])
    const { stdout: preview } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage',
      `--user-data-dir=${profile}`, '--virtual-time-budget=65000', '--dump-dom', previewUrl.href,
    ], { timeout: 20_000 })
    assert.equal(preview.match(/data-result="([^"]*)"/)?.[1], 'ok')
    const syncUrl = new URL('tests/fixtures/goldWheelSync.html', server.resolvedUrls.local[0])
    const { stdout: sync } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage',
      `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', syncUrl.href,
    ], { timeout: 20_000 })
    assert.equal(sync.match(/data-result="([^"]*)"/)?.[1], 'ok')
  } finally {
    await server.close()
    await rm(profile, { recursive: true, force: true })
  }
})
