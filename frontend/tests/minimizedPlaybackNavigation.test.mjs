import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/minimizedPlaybackNavigation.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { minimizedPlaybackNavigation } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const queue = [
  { id: 'first', position: 1, played: true },
  { id: 'current', position: 2, played: false },
  { id: 'last', position: 3, played: false },
]

test('minimized playback hides previous on the first track and next on the last track', () => {
  assert.deepEqual(minimizedPlaybackNavigation(queue.slice(1), 1, false, true), {
    previousTrackId: null, hasNextTrack: true,
  })
  assert.deepEqual(minimizedPlaybackNavigation(queue.slice(0, 2), 2, false, true), {
    previousTrackId: 'first', hasNextTrack: false,
  })
})

test('minimized playback respects music-room skip permissions and played tracks', () => {
  assert.deepEqual(minimizedPlaybackNavigation(queue, 2, true, false, 'someone-else', 'owner'), {
    previousTrackId: null, hasNextTrack: false,
  })
  assert.deepEqual(minimizedPlaybackNavigation(queue, 2, true, false, 'owner', 'owner'), {
    previousTrackId: null, hasNextTrack: true,
  })
})

test('ordinary public room members cannot skip but moderators and private members can', () => {
  assert.equal(minimizedPlaybackNavigation(queue, 2, false, false, null, null, true).hasNextTrack, false)
  assert.equal(minimizedPlaybackNavigation(queue, 2, false, true, null, null, true).hasNextTrack, true)
  assert.equal(minimizedPlaybackNavigation(queue, 2, false, false, null, null, false).hasNextTrack, true)
})
