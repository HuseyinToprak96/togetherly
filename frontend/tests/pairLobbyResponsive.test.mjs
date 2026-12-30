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

test('pair matchmaking controls remain reachable on narrow and short screens', { skip: !chrome && 'Chrome is not installed', timeout: 60000 }, async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const profile = await mkdtemp(join(tmpdir(), 'togetherly-pair-lobby-'))
  const server = await createServer({ root, logLevel: 'silent', server: { host: '127.0.0.1', port: 0 } })
  try {
    await server.listen()
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]]) {
      const url = new URL(`tests/fixtures/pairLobby.html?host=1&width=${width}&height=${height}`, server.resolvedUrls.local[0]).href
      const { stdout } = await promisify(execFile)(chrome, [
        '--headless', '--disable-gpu', '--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
        `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', url,
      ], { timeout: 15000, maxBuffer: 4 * 1024 * 1024 })
      assert.equal(stdout.match(/data-result="([^"]*)"/)?.[1], 'ok', `${width}×${height}`)
    }
  } finally {
    await server.close()
    await rm(profile, { recursive: true, force: true })
  }
})
