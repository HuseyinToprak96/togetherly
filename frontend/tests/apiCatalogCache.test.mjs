import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = (await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8'))
  .replace('import.meta.env.VITE_API_URL', 'undefined')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const moduleUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
const api = await import(moduleUrl)

test('catalog requests share in-flight data, expire after 15 seconds, and invalidate independently', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.localStorage
  const originalNow = Date.now
  let now = 1000
  const requests = []
  globalThis.localStorage = { getItem: (key) => key === 'togetherly:installation-id' ? 'a'.repeat(64) : null }
  globalThis.fetch = async (url) => {
    requests.push(String(url))
    return new Response(JSON.stringify({ value: requests.length }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }
  Date.now = () => now

  try {
    const [first, concurrent] = await Promise.all([api.getRoomThemes(), api.getRoomThemes()])
    assert.strictEqual(first, concurrent)
    assert.equal(requests.length, 1)

    await api.getRoomThemes()
    now += 14_999
    await api.getRoomThemes()
    assert.equal(requests.length, 1)

    now += 1
    await api.getRoomThemes()
    assert.equal(requests.length, 2)

    api.invalidateRoomThemeCatalogCache()
    await api.getRoomThemes()
    assert.equal(requests.length, 3)

    await api.getAvatarCatalog()
    await api.getAvatarCatalog()
    assert.equal(requests.length, 4)
    api.invalidateAvatarCatalogCache()
    await api.getAvatarCatalog()
    assert.equal(requests.length, 5)
  } finally {
    globalThis.fetch = originalFetch
    globalThis.localStorage = originalStorage
    Date.now = originalNow
  }
})

test('failed catalog requests are not retained in the cache', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.localStorage
  let shouldFail = true
  let requests = 0
  globalThis.localStorage = { getItem: (key) => key === 'togetherly:installation-id' ? 'a'.repeat(64) : null }
  globalThis.fetch = async () => {
    requests++
    if (shouldFail) throw new Error('network unavailable')
    return new Response(JSON.stringify({ themes: [] }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    api.invalidateRoomThemeCatalogCache()
    await assert.rejects(api.getRoomThemes(), /network unavailable/)
    shouldFail = false
    await api.getRoomThemes()
    assert.equal(requests, 2)
  } finally {
    globalThis.fetch = originalFetch
    globalThis.localStorage = originalStorage
    api.invalidateRoomThemeCatalogCache()
  }
})

test('server errors are distinguished from network failures', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.localStorage
  globalThis.localStorage = { getItem: (key) => key === 'togetherly:installation-id' ? 'a'.repeat(64) : null }
  globalThis.fetch = async () => new Response('', { status: 500 })

  try {
    await assert.rejects(api.loginAccount('member@example.com', 'password'),
      (error) => error instanceof api.ApiError &&
        error.status === 500 &&
        error.message === 'Sunucuda geçici bir hata oluştu. Lütfen tekrar dene.')
  } finally {
    globalThis.fetch = originalFetch
    globalThis.localStorage = originalStorage
  }
})

test('invalidating while a request is pending prevents its stale response from repopulating the cache', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.localStorage
  const resolvers = []
  globalThis.localStorage = { getItem: (key) => key === 'togetherly:installation-id' ? 'a'.repeat(64) : null }
  globalThis.fetch = () => new Promise((resolve) => resolvers.push(resolve))
  const response = (value) => new Response(JSON.stringify({ value }), {
    headers: { 'Content-Type': 'application/json' },
  })

  try {
    api.invalidateRoomThemeCatalogCache()
    const oldRequest = api.getRoomThemes()
    api.invalidateRoomThemeCatalogCache()
    const newRequest = api.getRoomThemes()
    assert.equal(resolvers.length, 2)
    resolvers[1](response('new'))
    assert.equal((await newRequest).value, 'new')
    resolvers[0](response('old'))
    assert.equal((await oldRequest).value, 'old')
    assert.equal((await api.getRoomThemes()).value, 'new')
    assert.equal(resolvers.length, 2)
  } finally {
    globalThis.fetch = originalFetch
    globalThis.localStorage = originalStorage
    api.invalidateRoomThemeCatalogCache()
  }
})
