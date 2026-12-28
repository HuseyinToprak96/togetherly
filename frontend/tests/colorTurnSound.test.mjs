import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as module from 'node:module'
import test from 'node:test'

const source = await readFile(new URL('../src/components/colorTurnSound.ts', import.meta.url), 'utf8')
let compiled
if (module.stripTypeScriptTypes) compiled = module.stripTypeScriptTypes(source)
else {
  const ts = (await import('typescript')).default
  compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
}
const { playColorTurnSound } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

function audio() {
  const sources = []
  const filters = []
  let buffers = 0
  const parameter = () => ({
    values: [],
    setValueAtTime(value) { this.values.push(value) },
    exponentialRampToValueAtTime(value) { this.values.push(value) },
  })
  const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {} })
  return {
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    sources,
    filters,
    get buffers() { return buffers },
    createBuffer(_channels, length) { buffers++; return { getChannelData: () => new Float32Array(length) } },
    createBufferSource() { const source = node(); sources.push(source); return source },
    createBiquadFilter() { const filter = { ...node(), Q: {}, frequency: parameter() }; filters.push(filter); return filter },
    createGain() { return { ...node(), gain: parameter() } },
    createOscillator() { return { ...node(), frequency: parameter() } },
  }
}

test('every played card has a card swipe; penalties add the corresponding draw sounds', () => {
  for (const [kind, sources] of Object.entries({ number: 1, skip: 1, reverse: 2, 'draw-two': 3, wild: 1, 'wild-four': 5 })) {
    const context = audio()
    playColorTurnSound(context, kind)
    assert.equal(context.sources.length, sources, kind)
    assert.deepEqual(context.filters[0].frequency.values, [3200, 900], `${kind} starts with the card swipe`)
  }
})

test('reverse sweeps back and forth and the draw effect is separate', () => {
  const context = audio()
  playColorTurnSound(context, 'reverse')
  assert.deepEqual(context.filters[1].frequency.values, [450, 3000, 550, 3400, 600, 3000, 400])
  playColorTurnSound(context, 'draw')
  assert.deepEqual(context.filters.at(-1).frequency.values, [1200, 3600])
  assert.equal(context.buffers, 1, 'noise buffer is reused for the same audio context')
})
