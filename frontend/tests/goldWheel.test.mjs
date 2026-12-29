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
    const [
      { GoldWheel },
      {
        goldWheelTargetRotation, goldWheelNextRefreshDelay, goldWheelSpinRotation, goldWheelSpinSpeed,
        goldWheelScheduledRotation,
      },
      { displayErrorMessage },
      { goldWheelSoundTick, playGoldWheelTick },
    ] = await Promise.all([
      server.ssrLoadModule('/src/components/GoldWheel.tsx'),
      server.ssrLoadModule('/src/lib/goldWheel.ts'),
      server.ssrLoadModule('/src/lib/errorPresentation.ts'),
      server.ssrLoadModule('/src/components/goldWheelSound.ts'),
    ])
    for (const previous of [0, 1530]) for (let color = 0; color < 8; color++) {
      const target = goldWheelTargetRotation(previous, color)
      const pointerAngle = ((color * 45 - 67.5 + target) % 360 + 360) % 360
      assert.ok(Math.abs(pointerAngle - 270) <= 0.5)
      assert.ok(target - previous >= 2880)
    }
    assert.equal(goldWheelSpinRotation(0, 0), 0)
    assert.equal(goldWheelSpinSpeed(0), 0)
    assert.ok(goldWheelSpinSpeed(100) < goldWheelSpinSpeed(600))
    assert.ok(goldWheelSpinRotation(0, 10000) < 12000)
    for (const base of [0, 1530]) for (let target = 0; target < 360; target += 45) {
      const start = goldWheelScheduledRotation(base, target, 6000)
      const next = goldWheelScheduledRotation(base, target, 6001)
      assert.ok(Math.abs((next - start) * 1000 - 1080) < 3)
      const middle = goldWheelScheduledRotation(base, target, 9000)
      const finish = goldWheelScheduledRotation(base, target, 10000)
      assert.ok(middle > start && finish > goldWheelScheduledRotation(base, target, 9900), 'wheel keeps moving until the end')
      assert.ok(Math.abs(((finish - target) % 360 + 360) % 360) < 0.001)
      assert.equal(goldWheelScheduledRotation(base, target, 11000), finish)
      const speeds = [6000, 7000, 8000, 9000, 9900].map((time) =>
        goldWheelScheduledRotation(base, target, time + 1) - goldWheelScheduledRotation(base, target, time))
      assert.ok(speeds.every((speed, index) => speed > 0 && (index === 0 || speed < speeds[index - 1])))
    }
    const ticks = []
    let previous = goldWheelScheduledRotation(0, 0, 0)
    for (let elapsed = 10; elapsed <= 10000; elapsed += 10) {
      const current = goldWheelScheduledRotation(0, 0, elapsed)
      if (goldWheelSoundTick(previous, current)) ticks.push(elapsed)
      previous = current
    }
    const during = ticks.filter((time) => time >= 7500 && time < 8000).length
    const braking = ticks.filter((time) => time >= 9500).length
    assert.ok(braking < during, 'ticks slow down with the wheel')
    assert.equal(goldWheelSoundTick(previous, goldWheelScheduledRotation(0, 0, 11000)), false)
    const frequencies = []
    const param = { setValueAtTime: (value) => frequencies.push(value), exponentialRampToValueAtTime: () => {} }
    const gain = { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }
    const context = {
      currentTime: 0, sampleRate: 44100, destination: {},
      createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
      createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
      createBiquadFilter: () => ({ frequency: param, Q: {}, connect() {} }),
      createGain: () => gain,
    }
    playGoldWheelTick(context, 100)
    playGoldWheelTick(context, 1000)
    assert.ok(frequencies[0] < frequencies[1], 'tick pitch follows wheel speed')
    assert.equal(displayErrorMessage("An unexpected error occurred invoking 'PlaceGoldWheelBet' on the server."),
      'Bir hata oluştu.')
    const props = {
      bets: { red: 100 }, enabled: true, secondsRemaining: 17, rotation: 0,
      leaderboard: [], participants: [], winners: [{ accountId: '1', name: 'Deniz', amount: 500 }],
      recentResults: ['red', 'blue', 'green', 'purple', 'yellow', 'orange', 'red'].map((color, index) =>
        ({ color, multiplier: index === 0 ? 15 : null })),
      onBet: async () => {},
    }
    const settings = { bettingSeconds: 1, revealSeconds: 1, resultSeconds: 1, maximumBet: 1000, maximumColors: 4 }
    assert.equal(goldWheelNextRefreshDelay({ startedAt: 1000, phase: 'revealing', settings }, 2900), 125)
    assert.equal(goldWheelNextRefreshDelay({ startedAt: 1000, phase: 'spinning', settings }, 7990), 1000)
    const betting = renderToStaticMarkup(React.createElement(GoldWheel, { ...props, phase: 'betting', multipliers: {} }))
    assert.match(betting, /Bahis için 17 saniye/)
    assert.match(betting, /class="gold-wheel-personal-bet" role="status" aria-label="Toplam bahis: 100 altın">.*🚀.*100 altın/)
    assert.equal((betting.match(/class="gold-wheel-recent-color"/g) ?? []).length, 6)
    assert.match(betting, /aria-label="Kırmızı, 15 kat" role="img">15x/)
    assert.ok(betting.indexOf('aria-label="Turuncu, çarpan bilinmiyor"') < betting.indexOf('aria-label="Kırmızı, 15 kat"'))
    assert.equal((betting.match(/class="gold-wheel-unassigned-value"/g) ?? []).length, 8)
    assert.equal((betting.match(/role="button" tabindex="0"/g) ?? []).length, 8)
    assert.equal((betting.match(/>1000<\/button>/g) ?? []).length, 1)
    assert.ok(betting.indexOf('gold-wheel-unassigned') < betting.indexOf('gold-wheel-recent'))
    assert.equal((betting.match(/data-assigned="true"/g) ?? []).length, 0)
    const result = renderToStaticMarkup(React.createElement(GoldWheel, {
      ...props, phase: 'result', multipliers: { blue: 3, pink: 9, cyan: 15 },
    }))
    assert.match(result, /Deniz: 500 altın/)
    assert.match(result, /data-multiplier="3" data-assigned="true"/)
    assert.match(result, /class="gold-wheel-unassigned-value" style="visibility:hidden">3x/)
    assert.match(result, /data-multiplier="9" data-assigned="true"/)
    assert.match(result, /data-multiplier="15" data-assigned="true"/)
    assert.match(result, /aria-disabled="true"/)
    const limited = renderToStaticMarkup(React.createElement(GoldWheel, {
      ...props, phase: 'betting', multipliers: {},
      settings: { bettingSeconds: 20, revealSeconds: 5, resultSeconds: 2, maximumBet: 100, maximumColors: 2 },
    }))
    assert.doesNotMatch(limited, /spinSeconds|gold-wheel-spin-duration/)
    assert.equal((limited.match(/aria-disabled="true"/g) ?? []).length, 8)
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
