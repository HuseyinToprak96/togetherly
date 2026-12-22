import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('message composers no longer offer sticker sending while historical stickers still render', async () => {
  for (const file of ['Chat.tsx', 'Notifications.tsx', 'GroupMessages.tsx']) {
    const source = await readFile(new URL(`../src/components/${file}`, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /StickerPicker/)
    assert.match(source, /MessageContent/)
  }
})
