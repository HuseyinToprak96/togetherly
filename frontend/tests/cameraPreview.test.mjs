import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/cameraPreview.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { CameraPreview } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

function fakeStream(deviceId = 'front') {
  const track = { stopped: false, stop() { this.stopped = true }, getSettings: () => ({ deviceId, facingMode: 'user' }) }
  return { track, getTracks: () => [track], getVideoTracks: () => [track] }
}

test('cancelling releases the preview, while confirming transfers it without stopping it', async () => {
  const first = fakeStream()
  const second = fakeStream()
  const streams = [first, second]
  const preview = new CameraPreview(async () => streams.shift())
  assert.equal(await preview.open('user'), first)
  preview.close()
  assert.equal(first.track.stopped, true)
  assert.equal(preview.current(), null)
  await preview.open('user')
  assert.equal(preview.take(), second)
  preview.close()
  assert.equal(second.track.stopped, false)
})

test('a late permission result is stopped after the preview is cancelled', async () => {
  let resolve
  const preview = new CameraPreview(() => new Promise((done) => { resolve = done }))
  const pending = preview.open('user')
  preview.close()
  const stream = fakeStream()
  resolve(stream)
  assert.equal(await pending, null)
  assert.equal(stream.track.stopped, true)
  assert.equal(preview.current(), null)
})

test('switching cameras retains the old preview on failure and requests the chosen facing', async () => {
  const front = fakeStream()
  const constraints = []
  const preview = new CameraPreview(async (value) => {
    constraints.push(value)
    if (constraints.length === 1) return front
    throw new DOMException('No rear camera', 'OverconstrainedError')
  })
  await preview.open('user')
  await assert.rejects(preview.open('environment', true), { name: 'OverconstrainedError' })
  assert.deepEqual(constraints[1], { video: { facingMode: { exact: 'environment' } } })
  assert.equal(preview.current(), front)
  assert.equal(front.track.stopped, false)
})

test('switching releases a camera first when the device cannot open both at once', async () => {
  const front = fakeStream()
  const rear = fakeStream('rear')
  let attempts = 0
  const preview = new CameraPreview(async () => {
    attempts++
    if (attempts === 1) return front
    if (attempts === 2) throw new DOMException('Camera busy', 'NotReadableError')
    assert.equal(front.track.stopped, true)
    return rear
  })
  await preview.open('user')
  assert.equal(await preview.open('environment', true), rear)
  assert.equal(preview.current(), rear)
  preview.close()
  assert.equal(rear.track.stopped, true)
})

test('a failed switch restores the previous camera after exclusive access', async () => {
  const front = fakeStream()
  const restored = fakeStream()
  let attempts = 0
  const preview = new CameraPreview(async () => {
    attempts++
    if (attempts === 1) return front
    if (attempts === 2) throw new DOMException('Camera busy', 'NotReadableError')
    if (attempts === 3) throw new DOMException('No rear camera', 'OverconstrainedError')
    return restored
  })
  await preview.open('user')
  await assert.rejects(preview.open('environment', true), { name: 'OverconstrainedError' })
  assert.equal(front.track.stopped, true)
  assert.equal(preview.current(), restored)
  preview.close()
  assert.equal(restored.track.stopped, true)
})
