import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'
import { createServer } from 'vite'

let chrome
for (const candidate of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean)) {
  try { await access(candidate); chrome = candidate; break } catch { /* Try the next browser. */ }
}

test('log cards remain readable on mobile and desktop in both themes', { skip: !chrome && 'Chrome is not installed', timeout: 90000 }, async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const profile = await mkdtemp(join(tmpdir(), 'togetherly-logs-'))
  const server = await createServer({ root, logLevel: 'silent', server: { host: '127.0.0.1', port: 0 } })
  try {
    await server.listen()
    for (const width of [320, 390, 1024]) {
      for (const theme of ['day', 'night']) {
        for (const screen of ['activity', 'service']) {
          const url = new URL(`tests/fixtures/adminLogsResponsive.html?width=${width}&theme=${theme}&screen=${screen}`, server.resolvedUrls.local[0]).href
          const { stdout } = await promisify(execFile)(chrome, [
            '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
            `--user-data-dir=${profile}`, `--window-size=${width},844`, '--virtual-time-budget=5000', '--dump-dom', url,
          ], { timeout: 15000, maxBuffer: 4 * 1024 * 1024 })
          assert.equal(stdout.match(/data-result="([^"]*)"/)?.[1], 'ok', `${screen} ${theme} at ${width}px`)
        }
      }
    }
  } finally {
    await server.close()
    await rm(profile, { recursive: true, force: true })
  }
})
