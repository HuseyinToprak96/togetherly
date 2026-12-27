import assert from 'node:assert/strict'
import { File } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/prepareAvatarImage.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { prepareAvatarImage } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('prepares large images within server limits while retaining their aspect ratio', async () => {
  const originals = { Image: globalThis.Image, document: globalThis.document, File: globalThis.File, URL: globalThis.URL }
  const sizes = []
  const qualities = []
  let revoked = false
  globalThis.File = File
  globalThis.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => { revoked = true } }
  globalThis.Image = class {
    naturalWidth = 1024
    naturalHeight = 1536
    set src(_) { queueMicrotask(() => this.onload()) }
  }
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({ drawImage: (...args) => sizes.push(args.slice(3)) }),
    toBlob: (callback, _type, quality) => {
      qualities.push(quality)
      callback(new Blob([new Uint8Array(quality === 0.95 ? 1100000 : 900000)], { type: 'image/webp' }))
    },
  }
  globalThis.document = { createElement: () => canvas }
  try {
    const result = await prepareAvatarImage(new File([new Uint8Array(1500000)], 'chatgpt.png', { type: 'image/png' }))
    assert.equal(result.type, 'image/webp')
    assert.ok(result.size <= 1024 * 1024)
    assert.deepEqual(sizes, [[1024, 1536]])
    assert.deepEqual(qualities, [0.95, 0.9])
    assert.equal(revoked, true)
  } finally {
    Object.assign(globalThis, originals)
  }
})

test('preserves original high-resolution files that fit the improved upload limits', async () => {
  const originals = { Image: globalThis.Image, File: globalThis.File, URL: globalThis.URL }
  globalThis.File = File
  globalThis.URL = { createObjectURL: () => 'blob:test', revokeObjectURL() {} }
  globalThis.Image = class {
    naturalWidth = 2048
    naturalHeight = 2048
    set src(_) { queueMicrotask(() => this.onload()) }
  }
  try {
    const file = new File([new Uint8Array(800000)], 'avatar.png', { type: 'image/png' })
    assert.equal(await prepareAvatarImage(file), file)
  } finally {
    Object.assign(globalThis, originals)
  }
})

test('keeps already suitable files and reports unreadable images', async () => {
  const originals = { Image: globalThis.Image, URL: globalThis.URL }
  let revoked = 0
  let fail = false
  globalThis.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => { revoked++ } }
  globalThis.Image = class {
    naturalWidth = 512
    naturalHeight = 512
    set src(_) { queueMicrotask(() => fail ? this.onerror() : this.onload()) }
  }
  try {
    const file = new File(['image'], 'avatar.png', { type: 'image/png' })
    assert.equal(await prepareAvatarImage(file), file)
    fail = true
    await assert.rejects(prepareAvatarImage(file), /Görsel açılamadı/)
    await assert.rejects(prepareAvatarImage(new File(['x'], 'image.svg', { type: 'image/svg+xml' })), /PNG, JPEG veya WebP/)
    assert.equal(revoked, 2)
  } finally {
    Object.assign(globalThis, originals)
  }
})
