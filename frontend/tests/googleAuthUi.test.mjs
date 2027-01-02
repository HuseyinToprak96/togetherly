import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('Google auth uses independent button instances and configured OAuth client', async () => {
  const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const authConfig = await readFile(new URL('../../backend/WatchTogether.Api/appsettings.json', import.meta.url), 'utf8')

  assert.match(lobby, /function GoogleAuthButton/)
  assert.match(lobby, /<GoogleAuthButton[\s\S]*onCredential=\{handleGoogleCredential\}/)
  assert.doesNotMatch(lobby, /googleButtonRef/)
  assert.match(authConfig, /312831963887-7mava3kpqhdo15pamvtdsvoqs6828kou\.apps\.googleusercontent\.com/)
})

test('Google auth backend requires subject-only login and authenticated linking', async () => {
  const authController = await readFile(
    new URL('../../backend/WatchTogether.Api/Controllers/AuthController.cs', import.meta.url),
    'utf8',
  )

  assert.match(authController, /\[Authorize\][\s\S]*HttpPost\("google\/link"\)/)
  assert.match(authController, /googleSubjects\/\{google\.Subject\}/)
  assert.match(authController, /Bu e-posta adresiyle kayıtlı bir hesap var/)
})
