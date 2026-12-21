import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'

const loadTypeScript = async (path) => {
  const source = await (await import('node:fs/promises')).readFile(new URL(path, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

test('update notes describe user-facing changes without admin-only details', async () => {
  const { UPDATE_NOTES, UPDATE_NOTES_VERSION } = await loadTypeScript('../src/lib/updateNotes.ts')
  assert.equal(UPDATE_NOTES_VERSION, '2026-12-21-ui-notifications')
  assert.deepEqual(UPDATE_NOTES.map(({ title }) => title), [
    'Daha düzenli bildirimler',
    'Çizim oyunu',
    'Gündüz ve gece görünümü',
    'Arkadaşlık istekleri',
  ])
  assert.ok(UPDATE_NOTES.every((note) => !/admin/i.test(`${note.title} ${note.detail}`)))
})

test('visible pair-room listings exclude pair rooms already accessible from the profile', async () => {
  const { visiblePairRoomsForAccount } = await loadTypeScript('../src/lib/roomLists.ts')
  const visible = [{ id: 'my-pair' }, { id: 'other-public-pair' }]
  const own = [{ id: 'my-pair' }]
  assert.deepEqual(visiblePairRoomsForAccount(visible, own), [{ id: 'other-public-pair' }])
})
