import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const callPanel = ts.createSourceFile('CallPanel.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const declaration = callPanel.statements.find((statement) =>
  ts.isFunctionDeclaration(statement) && statement.name?.text === 'MediaElement')
assert.ok(declaration)
const compiled = ts.transpile(declaration.getText(callPanel).replace(/^export\s+/, ''), {
  jsx: ts.JsxEmit.React,
  target: ts.ScriptTarget.ES2022,
})

test('room audio retries autoplay after a user gesture and applies report mutes directly', () => {
  const document = new EventTarget()
  const audio = Object.assign(new EventTarget(), {
    paused: true,
    muted: false,
    srcObject: null,
    plays: 0,
    play() {
      this.plays++
      if (this.plays === 1) return Promise.reject(new Error('autoplay blocked'))
      this.paused = false
      return Promise.resolve()
    },
  })
  const stream = new EventTarget()
  stream.getTracks = () => []
  let cleanup
  const component = new Function('React', 'useRef', 'useEffect', 'useLayoutEffect', 'document', `${compiled};return MediaElement;`)(
    { createElement: (type, props) => ({ type, props }) },
    () => ({ current: audio }),
    (effect) => { cleanup = effect() },
    (effect) => { effect() },
    document,
  )

  const element = component({ stream, kind: 'audio', muted: true })
  assert.equal(audio.muted, true)
  assert.equal(audio.plays, 1)

  document.dispatchEvent(new Event('pointerdown'))
  assert.equal(audio.plays, 2)

  cleanup()
  document.dispatchEvent(new Event('pointerdown'))
  assert.equal(audio.plays, 2)

  component({ stream, kind: 'audio', muted: false })
  assert.equal(audio.muted, false)
})
