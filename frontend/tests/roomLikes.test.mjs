import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/roomLikes.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { applyMemberLikeState, sendLikeOnce } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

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
