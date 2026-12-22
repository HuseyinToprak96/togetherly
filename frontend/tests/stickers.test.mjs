import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const catalog = JSON.parse(await readFile(new URL('../src/lib/stickerCatalog.json', import.meta.url), 'utf8'))
const source = (await readFile(new URL('../src/lib/stickers.ts', import.meta.url), 'utf8'))
  .replace("import catalog from './stickerCatalog.json'", `const catalog = ${JSON.stringify(catalog)}`)
  .replace('import.meta.env.BASE_URL', "'/app/'")
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { stickers, stickerText, stickerImage, findSticker, searchStickers, stickerGroups } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)

test('known sticker messages resolve only to bundled images', async () => {
  assert.equal(stickers.length, 3145)
  assert.equal(new Set(stickers.map(stickerText)).size, stickers.length)
  for (const sticker of stickers) {
    assert.deepEqual(findSticker(stickerText(sticker)), sticker)
    assert.equal(stickerImage(sticker), `/app/stickers/fluent/${sticker.id}.png`)
    const bytes = await readFile(new URL(`../public/stickers/fluent/${sticker.id}.png`, import.meta.url))
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  }
})

test('Turkish search and categories include skin-tone variants', () => {
  const people = stickerGroups.find((group) => group.id === 'People & Body')
  const matches = searchStickers('ressam', people.id)
  assert.ok(matches.length >= 6)
  assert.ok(matches.every((sticker) => sticker.group === people.id))
  assert.ok(searchStickers('AÇIK CİLT TONU', people.id).some((sticker) => sticker.id === 'artist_light'))
  assert.equal(searchStickers('bu-çıkartma-yok', '').length, 0)
  assert.equal(stickerText(stickers.find((sticker) => sticker.id === 'clown_face')), '[Çıkartma: Palyaço]')
})

test('ordinary, unknown and partial messages stay as text', () => {
  for (const text of ['Merhaba', '[Çıkartma: bilinmeyen]', `${stickerText(stickers[0])} merhaba`, '']) {
    assert.equal(findSticker(text), undefined)
  }
})
