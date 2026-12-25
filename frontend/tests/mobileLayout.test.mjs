import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const viewportSource = await readFile(new URL('../src/lib/appViewport.ts', import.meta.url), 'utf8')
const viewportCode = ts.transpileModule(viewportSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { observeAppViewportHeight } = await import(`data:text/javascript;base64,${Buffer.from(viewportCode).toString('base64')}`)

test('mobile room title sits centered below the actions without wrapping', async () => {
  const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  assert.match(styles, /\.app-shell:not\(\.public-seat-room\) > \.topbar \.top-actions \{ order: 1; width: 100%; justify-content: center; \}/)
  assert.match(styles, /\.app-shell:not\(\.public-seat-room\) > \.topbar \.room-brand \{ order: 2; flex: 0 0 100%; min-width: 0; justify-content: center; \}/)
  assert.match(styles, /\.topbar \.room-brand \.room-header-name \{ display: block; flex: 0 1 auto;[^}]*border-radius: 999px;[^}]*white-space: nowrap; text-overflow: ellipsis; text-align: center; \}/)
  assert.match(room, /className="room-header-name" title=\{state\.name\}>\{state\.name\}/)
})

test('app height follows the visible mobile viewport and cleans up listeners', () => {
  const styles = new Map()
  const windowListeners = new Map()
  const viewportListeners = new Map()
  const listen = (listeners) => ({
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => {
      if (listeners.get(name) === callback) listeners.delete(name)
    },
  })
  const viewport = { height: 640, offsetTop: 0, ...listen(viewportListeners) }
  const browserWindow = {
    innerHeight: 800,
    visualViewport: viewport,
    ...listen(windowListeners),
  }
  const root = {
    style: {
      setProperty: (name, value) => styles.set(name, value),
      removeProperty: (name) => styles.delete(name),
    },
  }
  const cleanup = observeAppViewportHeight(root, browserWindow)
  assert.equal(styles.get('--app-height'), '640px')
  assert.equal(styles.get('--app-viewport-bottom-inset'), '160px')
  viewport.height = 520
  viewportListeners.get('resize')()
  assert.equal(styles.get('--app-height'), '520px')
  assert.equal(styles.get('--app-viewport-bottom-inset'), '280px')
  viewport.offsetTop = 100
  viewportListeners.get('scroll')()
  assert.equal(styles.get('--app-viewport-bottom-inset'), '180px')
  cleanup()
  assert.equal(styles.has('--app-height'), false)
  assert.equal(styles.has('--app-viewport-bottom-inset'), false)
  assert.equal(windowListeners.size, 0)
  assert.equal(viewportListeners.size, 0)
})

test('message send button remains available while sending or with an empty draft', async () => {
  const source = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('Notifications.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  function find(node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === 'button' &&
        node.getText(tree).includes("editingDirectMessageId ? 'Kaydet' : 'Gönder'")) return node
    return ts.forEachChild(node, find)
  }
  const button = find(tree)
  assert.ok(button)
  const code = ts.transpileModule(`return (${button.getText(tree)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText
  const { createElement } = await import('react')
  const render = new Function('React', 'features', 'editingDirectMessageId', code)
  assert.deepEqual(render({ createElement }, { 'direct-messages': true }, null).props.children, 'Gönder')
  assert.equal(render({ createElement }, { 'direct-messages': true }, null).props.disabled, false)
  assert.equal(render({ createElement }, { 'direct-messages': false }, null).props.disabled, true)
  assert.equal(render({ createElement }, { 'direct-messages': true }, 'id').props.children, 'Kaydet')
})

test('empty submissions show an error and repeated sends are queued while another send is busy', async () => {
  const source = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('Notifications.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  function find(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'sendMessage') return node.initializer
    return ts.forEachChild(node, find)
  }
  const handler = find(tree)
  assert.ok(handler)
  function findQueue(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'queueMessage') return node.initializer
    return ts.forEachChild(node, findQueue)
  }
  const queue = findQueue(tree)
  assert.ok(queue)
  const code = ts.transpileModule(`const queueMessage = ${queue.getText(tree)}; return (${handler.getText(tree)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText
  const messages = []
  const queued = []
  const makeHandler = new Function('conversation', 'messageDraft', 'messageBusy', 'editingDirectMessageId',
    'setMessageError', 'stopTyping', 'outbox', 'setMessageDraft', 'setDirectReplyTarget', 'directReplyTarget', code)
  const event = { preventDefault() {} }
  const run = (draft) => makeHandler({ friendId: 'friend', friendName: 'Ada' }, draft, true, null,
    (value) => messages.push(value), () => {}, { enqueue: (...args) => queued.push(args) },
    () => {}, () => {}, null)(event)
  await run('hello')
  await run('hello')
  await run('  ')
  assert.deepEqual(queued.map((args) => args[2]), ['hello', 'hello'])
  assert.deepEqual(messages, [null, null, 'Önce bir mesaj yaz.'])
})
