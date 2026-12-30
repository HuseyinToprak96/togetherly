import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const manifest = await readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8')
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8')

test('native builds do not offer or start the external digital-goods checkout', () => {
  assert.match(lobby, /import \{ Capacitor \} from '@capacitor\/core'/)
  assert.match(lobby, /const nativeStoreBuild = Capacitor\.isNativePlatform\(\)/)
  assert.match(lobby, /if \(nativeStoreBuild \|\| !selectedGoldPackage\) return/)
  assert.match(lobby, /nativeStoreBuild\s*\?\s*\(\s*<p className="account-empty">Mobil uygulamada altın satın alma/)
})

test('mobile defaults avoid restoring account data and allow accessible zoom', () => {
  assert.match(manifest, /android:allowBackup="false"/)
  assert.doesNotMatch(index, /user-scalable=no|maximum-scale=/)
})
