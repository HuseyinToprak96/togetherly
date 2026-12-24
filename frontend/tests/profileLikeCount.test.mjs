import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
const likesSource = await readFile(new URL('../src/lib/roomLikes.ts', import.meta.url), 'utf8')
const likesUrl = moduleUrl(ts.transpileModule(likesSource, { compilerOptions: options }).outputText)
const { getCachedProfileLikes, loadProfileLikes, refreshProfileLikesForSession, updateProfileLikes } = await import(likesUrl)
const react = moduleUrl('export const useSyncExternalStore = (subscribe, get) => get()')
const jsx = moduleUrl('export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx')
const api = moduleUrl("export const AUTH_TOKEN_KEY = 'token'; export const getMyLikeCount = () => globalThis.profileLikeRequest()")
const source = await readFile(new URL('../src/components/ProfileLikeCount.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: options }).outputText
  .replaceAll('"react/jsx-runtime"', JSON.stringify(jsx))
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/api'", `from '${api}'`)
  .replace("from '../lib/roomLikes'", `from '${likesUrl}'`)
const { ProfileLikeCount } = await import(moduleUrl(compiled))

test('startup loads once and reopening the profile uses the cached count', async () => {
  let requests = 0
  globalThis.localStorage = { getItem: () => 'session-a' }
  globalThis.profileLikeRequest = async () => { requests++; return { count: 7 } }
  await loadProfileLikes('alice', 'session-a', globalThis.profileLikeRequest)
  await loadProfileLikes('alice', 'session-a', globalThis.profileLikeRequest)
  assert.equal(ProfileLikeCount({ accountId: 'alice' }).props['aria-label'], '7 beğeni')
  assert.equal(ProfileLikeCount({ accountId: 'alice' }).props['aria-label'], '7 beğeni')
  assert.equal(requests, 1)
  delete globalThis.localStorage
})

test('newer like events win over startup responses and other sessions remain isolated', async () => {
  let resolve
  const pending = loadProfileLikes('bob', 'session-b', () => new Promise((done) => { resolve = done }))
  updateProfileLikes('bob', 'session-b', 9, 4)
  resolve({ count: 3 })
  await pending
  updateProfileLikes('bob', 'session-b', 1, 3)
  assert.equal(getCachedProfileLikes('bob', 'session-b').count, 9)
  assert.equal(getCachedProfileLikes('bob', 'other-session'), null)
  assert.equal(getCachedProfileLikes('other', 'session-b'), null)
})

test('failed startup is visible and explicit retry can recover', async () => {
  globalThis.localStorage = { getItem: () => 'session-c' }
  await loadProfileLikes('carol', 'session-c', async () => { throw new Error('offline') })
  const error = ProfileLikeCount({ accountId: 'carol' })
  assert.match(error.props.children[0], /alınamadı/)
  globalThis.profileLikeRequest = async () => ({ count: 2 })
  error.props.children[1].props.onClick()
  await Promise.resolve()
  assert.equal(ProfileLikeCount({ accountId: 'carol' }).props['aria-label'], '2 beğeni')
  delete globalThis.localStorage
})

test('reconnection refreshes only the current session without hiding the cached value', async () => {
  await loadProfileLikes('dave', 'session-d', async () => ({ count: 3 }))
  let resolve
  refreshProfileLikesForSession('session-d', () => new Promise((done) => { resolve = done }))
  assert.equal(getCachedProfileLikes('dave', 'session-d').count, 3)
  updateProfileLikes('dave', 'session-d', 5, 2)
  resolve({ count: 4 })
  await Promise.resolve()
  assert.equal(getCachedProfileLikes('dave', 'session-d').count, 5)
})
