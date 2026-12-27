import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'
import { createServer } from 'vite'

const candidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)
let chrome
for (const candidate of candidates) {
  try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
}

for (const [label, size, theme] of [['mobile night', '390,844', 'night'], ['desktop day', '1280,900', 'day']]) {
test(`daily leaderboards and streaks work on ${label}`, { skip: !chrome && 'Chrome is not installed', timeout: 90000 }, async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const profile = await mkdtemp(join(tmpdir(), 'togetherly-daily-games-'))
  const server = await createServer({ root, logLevel: 'silent', server: { host: '127.0.0.1', port: 0 } })
  try {
    await server.listen()
    const url = new URL('tests/fixtures/dailyGamesLeaderboard.html', server.resolvedUrls.local[0])
    url.searchParams.set('theme', theme)
    const { stdout } = await promisify(execFile)(chrome, [
      '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${profile}`, `--window-size=${size}`, '--virtual-time-budget=10000', '--dump-dom', url.href,
    ], { timeout: 75000, maxBuffer: 4 * 1024 * 1024 })
    const result = stdout.match(/data-result="([^"]*)"/)?.[1]
    assert.equal(result, 'ok', `Daily leaderboard failed: ${result ?? 'no result'}`)
  } finally {
    await server.close()
    await rm(profile, { recursive: true, force: true })
  }
})
}
