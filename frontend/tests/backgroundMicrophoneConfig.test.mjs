import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const ios = await readFile(new URL('../ios/App/App/Info.plist', import.meta.url), 'utf8')
const manifest = await readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8')
const service = await readFile(new URL('../android/app/src/main/java/com/gathermates/app/BackgroundMicrophoneService.java', import.meta.url), 'utf8')
const plugin = await readFile(new URL('../android/app/src/main/java/com/gathermates/app/BackgroundMicrophonePlugin.java', import.meta.url), 'utf8')

test('iOS permits active voice capture while the app is backgrounded', () => {
  assert.match(ios, /<key>UIBackgroundModes<\/key>\s*<array>\s*<string>audio<\/string>/)
})

test('Android foreground microphone service is declared, typed and toggleable', () => {
  assert.match(manifest, /android\.permission\.FOREGROUND_SERVICE_MICROPHONE/)
  assert.match(manifest, /android:name="\.BackgroundMicrophoneService"[\s\S]*?android:foregroundServiceType="microphone"/)
  assert.match(service, /ServiceInfo\.FOREGROUND_SERVICE_TYPE_MICROPHONE/)
  assert.match(service, /setOngoing\(true\)/)
  assert.match(plugin, /startForegroundService\(intent\)/)
  assert.match(plugin, /stopService\(intent\)/)
})
