import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const tree = ts.createSourceFile('Room.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

function declaration(name) {
  let result
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === name && node.initializer)
      result = node.initializer.getText(tree)
    if (!result) ts.forEachChild(node, visit)
  }
  visit(tree)
  assert.ok(result, `${name} exists`)
  return result
}

test('pair panel close handler is in the room component scope', () => {
  let gameHandler, closeHandler
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'selectGame') gameHandler = node
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === 'closePairOkey') closeHandler = node
    ts.forEachChild(node, visit)
  }
  visit(tree)
  assert.ok(gameHandler && closeHandler)
  assert.equal(gameHandler.parent.parent.parent, closeHandler.parent.parent.parent)
})

function makeHandler(name, context) {
  const names = Object.keys(context)
  const code = ts.transpileModule(`return (${declaration(name)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText
  return new Function(...names, code)(...Object.values(context))
}

test('pair room 101 is initially closed and choosing it opens the pair panel', async () => {
  assert.match(source, /const \[showPairOkey, setShowPairOkey\] = useState\(false\)/)
  assert.match(source, /state\.isOneToOne && showPairOkey &&/)
  const calls = []
  const select = makeHandler('selectGame', {
    state: { isOneToOne: true, activeGame: null }, activityBusy: false,
    setShowGames: (value) => calls.push(['menu', value]),
    setShowPairOkey: (value) => calls.push(['panel', value]),
    setActivityBusy: () => { throw new Error('ordinary activation should not run') },
    setSocialError() {}, room: { setActiveGame() { throw new Error('pair 101 has no regular activation') } },
  })
  await select('okey101')
  assert.deepEqual(calls, [['menu', false], ['panel', true]])
})

test('closing a waiting pair panel cancels own consent but leaves an active table intact', async () => {
  const calls = []
  const context = {
    state: { okey101Table: null, okey101PairQueue: { consentedPlayerIds: ['me'] } },
    me: { accountId: 'me' }, status: 'online',
    room: { setOkey101PairConsent: async (value) => calls.push(['consent', value]) },
    setShowPairOkey: (value) => calls.push(['panel', value]), setSocialError: (value) => calls.push(['error', value]),
  }
  await makeHandler('closePairOkey', context)()
  assert.deepEqual(calls, [['consent', false], ['panel', false]])
  calls.length = 0
  context.state.okey101Table = {}
  await makeHandler('closePairOkey', context)()
  assert.deepEqual(calls, [['panel', false]])
  calls.length = 0
  context.state.okey101Table = null
  context.status = 'offline'
  await makeHandler('closePairOkey', context)()
  assert.equal(calls[0][0], 'error')
  assert.equal(calls.length, 1)
})
