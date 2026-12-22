import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/roomCreationOperation.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { reserveRoomCreation, clearRoomCreation } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const data = new Map()
globalThis.localStorage = {
  getItem: (key) => data.get(key) ?? null,
  setItem: (key, value) => data.set(key, value),
  removeItem: (key) => data.delete(key),
}

function installIndexedDB() {
  let tail = Promise.resolve()
  globalThis.indexedDB = {
    open() {
      const request = {}
      request.result = {
        close() {},
        transaction() {
          let release
          const previous = tail
          tail = new Promise((resolve) => { release = resolve })
          let aborted = false
          const transaction = {
            objectStore() {
              return {
                get() {
                  const read = {}
                  void previous.then(() => {
                    read.onsuccess()
                    if (!aborted) {
                      transaction.oncomplete()
                      release()
                    }
                  })
                  return read
                },
              }
            },
            abort() {
              aborted = true
              queueMicrotask(() => { transaction.onabort(); release() })
            },
          }
          return transaction
        },
      }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  }
}

test('concurrent selections reserve only one operation and preserve the original', async () => {
  data.clear()
  installIndexedDB()
  const results = await Promise.allSettled([
    reserveRoomCreation('account', 'draft', 0, 'daily'),
    reserveRoomCreation('account', 'draft', 0, 'unlimited'),
  ])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.match(results.find((result) => result.status === 'rejected').reason.message, /önceki oda oluşturma/)
  assert.deepEqual(JSON.parse(data.get('account')), results.find((result) => result.status === 'fulfilled').value)
})

test('a later selection cannot replace a pending operation, including free creation', async () => {
  data.clear()
  installIndexedDB()
  const pending = await reserveRoomCreation('account', 'draft', 10)
  await assert.rejects(reserveRoomCreation('account', 'draft', 0, 'daily'), /önceki oda oluşturma/)
  await assert.rejects(reserveRoomCreation('account', 'draft', 0), /önceki oda oluşturma/)
  assert.equal(data.get('account'), JSON.stringify(pending))
})

test('retry retains the same operation and does not replace a different pending one', async () => {
  data.clear()
  installIndexedDB()
  const pending = await reserveRoomCreation('account', 'draft', 0, 'daily')
  assert.deepEqual(await reserveRoomCreation('account', 'draft', 0, 'daily', pending), pending)
  await assert.rejects(reserveRoomCreation('account', 'draft', 0, 'unlimited', pending), /önceki oda oluşturma/)
  data.delete('account')
  assert.deepEqual(await reserveRoomCreation('account', 'draft', 0, 'daily', pending), pending)
  const newer = { key: 'other', id: 'newer', price: 1 }
  data.set('account', JSON.stringify(newer))
  await assert.rejects(reserveRoomCreation('account', 'draft', 0, 'daily', pending), /önceki oda oluşturma/)
  assert.deepEqual(JSON.parse(data.get('account')), newer)
})

test('cleanup removes only the operation that finished', async () => {
  data.clear()
  installIndexedDB()
  const pending = await reserveRoomCreation('account', 'draft', 10)
  await clearRoomCreation('account', 'different-operation')
  assert.equal(data.get('account'), JSON.stringify(pending))
  await clearRoomCreation('account', pending.id)
  assert.equal(data.has('account'), false)
})

test('creation fails explicitly when atomic browser storage is unavailable', async () => {
  globalThis.indexedDB = undefined
  await assert.rejects(reserveRoomCreation('account', 'draft', 10), /tarayıcı depolaması kullanılamıyor/)
})
