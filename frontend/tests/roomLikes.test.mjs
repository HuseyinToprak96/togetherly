import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/roomLikes.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { applyMemberLikeState, sendLikeOnce, setMemberLikesTransport, getWatchedMemberLikes, updateWatchedMemberLikes } =
  await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('duplicate pending likes are suppressed and a failed like can be retried', async () => {
  const pending = new Set()
  let attempts = 0
  let reject
  const first = sendLikeOnce(pending, 'account', () => {
    attempts++
    return new Promise((_, fail) => { reject = fail })
  })
  await sendLikeOnce(pending, 'account', async () => { attempts++ })
  assert.equal(attempts, 1)
  reject(new Error('offline'))
  await assert.rejects(first, /offline/)
  assert.equal(await sendLikeOnce(pending, 'account', async () => ++attempts), 2)
})

test('new room loads a persistent count and the current account’s like', () => {
  const room = { memberLikeCounts: {}, likedMemberConnectionIds: [], memberLikeRevisions: {} }
  const result = applyMemberLikeState(room, { connectionId: 'new-connection', likeCount: 3, isLiked: true, revision: 5 })
  assert.equal(result.memberLikeCounts['new-connection'], 3)
  assert.deepEqual(result.likedMemberConnectionIds, ['new-connection'])
})

test('older requests cannot overwrite newer likes and equal revisions can refresh personal state', () => {
  const room = { memberLikeCounts: { target: 2 }, likedMemberConnectionIds: ['target'], memberLikeRevisions: { target: 5 } }
  assert.equal(applyMemberLikeState(room, { connectionId: 'target', likeCount: 1, isLiked: false, revision: 4 }), room)
  const result = applyMemberLikeState(room, { connectionId: 'target', likeCount: 2, isLiked: false, revision: 5 })
  assert.deepEqual(result.likedMemberConnectionIds, [])
})

test('watched accounts load once per session and live changes survive delayed responses', async () => {
  let resolve
  let calls = 0
  setMemberLikesTransport({ token: 'first', load: () => { calls++; return new Promise((done) => { resolve = done }) } })
  const first = getWatchedMemberLikes('target', 'first')
  const second = getWatchedMemberLikes('target', 'first')
  updateWatchedMemberLikes('target', 'first', 10, 5)
  updateWatchedMemberLikes('target', 'first', 9, 4, true)
  resolve({ likeCount: 2, isLiked: false, revision: 1 })
  assert.deepEqual(await first, { likeCount: 10, isLiked: true, revision: 5 })
  assert.deepEqual(await second, { likeCount: 10, isLiked: true, revision: 5 })
  assert.deepEqual(await getWatchedMemberLikes('target', 'first'), { likeCount: 10, isLiked: true, revision: 5 })
  assert.equal(await getWatchedMemberLikes('target', 'other'), null)
  assert.equal(calls, 1)
  setMemberLikesTransport(null)
  assert.equal(await getWatchedMemberLikes('target', 'first'), null)
})

test('failed or disconnected subscriptions do not cache a stale result', async () => {
  let resolve
  setMemberLikesTransport({ token: 'second', load: () => new Promise((done) => { resolve = done }) })
  const pending = getWatchedMemberLikes('target', 'second')
  setMemberLikesTransport(null)
  resolve({ likeCount: 1, isLiked: false, revision: 1 })
  await assert.rejects(pending, /bağlantısı yenilendi/)
  setMemberLikesTransport({ token: 'second', load: async () => ({ likeCount: 4, isLiked: false, revision: 4 }) })
  assert.equal((await getWatchedMemberLikes('target', 'second')).likeCount, 4)
  setMemberLikesTransport(null)
})
