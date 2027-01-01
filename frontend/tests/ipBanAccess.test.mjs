import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replaceAll('import.meta.env.VITE_API_URL', 'undefined')
const api = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('a blocked access response notifies the application, unlike a normal authorization failure', async () => {
  globalThis.window = new EventTarget()
  globalThis.localStorage = { getItem: () => null }
  const events = []
  window.addEventListener('togetherly:access-blocked', (event) => events.push(event.detail))
  globalThis.fetch = async () => Response.json({ code: 'access_blocked', detail: 'Erişim engellendi.' }, { status: 403 })
  await assert.rejects(api.getSocialFeatures(), /Erişim engellendi/)
  assert.deepEqual(events, ['Erişim engellendi.'])
  globalThis.fetch = async () => Response.json({ detail: 'Yetkin yok.' }, { status: 403 })
  await assert.rejects(api.getSocialFeatures(), /Yetkin yok/)
  assert.equal(events.length, 1)
})
