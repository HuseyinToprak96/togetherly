import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/players.ts', import.meta.url), 'utf8')
const mediaSource = await readFile(new URL('../src/lib/media.ts', import.meta.url), 'utf8')
const mediaCompiled = ts.transpileModule(mediaSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const mediaModule = `data:text/javascript;base64,${Buffer.from(mediaCompiled).toString('base64')}`
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from './media'", `from '${mediaModule}'`).replace(
  /import \{ extensionBridge \} from ['"]\.\/extension['"];?/,
  'const extensionBridge = { onPlayback: () => () => {}, send: () => {} };',
)
const { createAdapter } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('reuses the YouTube player when loading the next synchronized video', async () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const instances = []

  class MockYouTubePlayer {
    calls = []

    constructor(_element, options) {
      this.options = options
      instances.push(this)
      queueMicrotask(() => options.events.onReady())
    }

    getIframe() { return {} }
    loadVideoById(videoId, startSeconds) { this.calls.push(['load', videoId, startSeconds]) }
    cueVideoById(videoId, startSeconds) { this.calls.push(['cue', videoId, startSeconds]) }
    playVideo() {}
    pauseVideo() {}
    seekTo() {}
    getCurrentTime() { return 0 }
    getVolume() { return this.volume ?? 80 }
    setVolume(volume) { this.volume = volume }
    getVideoUrl() { return this.currentUrl ?? 'https://www.youtube.com/watch?v=video-one' }
    getPlayerState() { return 2 }
    destroy() {}
  }

  globalThis.window = { YT: { Player: MockYouTubePlayer } }
  globalThis.document = { createElement: () => ({}) }

  try {
    let markReady
    const ready = new Promise((resolve) => { markReady = resolve })
    const host = { appendChild() {}, replaceChildren() {} }
    const adapter = createAdapter(
      { kind: 'youtube', id: 'video-one', url: 'https://youtu.be/video-one', service: 'YouTube', color: '#f00' },
      host,
      { ready: markReady, play() {}, pause() {}, seek() {}, ended() {} },
    )

    adapter.loadVideo('video-two', 0, true)
    await ready
    assert.equal(adapter.getVolume(), 80)
    adapter.setVolume(25)
    assert.equal(adapter.getVolume(), 25)
    assert.equal(adapter.isCurrentVideo(), false)
    instances[0].currentUrl = 'https://www.youtube.com/watch?v=video-two'
    assert.equal(adapter.isCurrentVideo(), true)
    adapter.loadVideo('video-three', 12, false)
    assert.equal(adapter.isCurrentVideo(), false)
    instances[0].currentUrl = 'https://youtu.be/video-three'
    assert.equal(adapter.isCurrentVideo(), true)

    assert.equal(instances.length, 1)
    assert.equal(instances[0].options.videoId, 'video-one')
    assert.deepEqual(instances[0].calls, [
      ['load', 'video-two', 0],
      ['cue', 'video-three', 12],
    ])
    adapter.destroy()
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})
