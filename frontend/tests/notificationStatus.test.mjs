import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const source = await readFile(new URL('../src/lib/notificationStatus.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { latestNotifications, notificationTime, unreadFlagNotificationIds, unreadNotificationIds } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('cinema flag shows the current video and a join action', async () => {
  const component = await readFile(new URL('../src/components/CinemaFlagCard.tsx', import.meta.url), 'utf8')
  const output = ts.transpileModule(component, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  const { CinemaFlagCard } = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)
  const markup = renderToStaticMarkup(createElement(CinemaFlagCard, {
    flag: { roomName: 'Sinema odası', ownerName: 'Deniz', videoTitle: 'Bir film', videoAuthor: 'Kanal' },
    joining: false, disabled: false, onJoin() {},
  }))
  assert.match(markup, /Sinema odası/)
  assert.match(markup, /Şu an izleniyor/)
  assert.match(markup, /Bir film/)
  assert.match(markup, /Kanal/)
  assert.match(markup, />Katıl</)
})

test('only active unseen flags contribute to the badge, including newly posted flags', () => {
  const seen = new Set(['flag:first', 'friend:second'])
  const flags = [{ id: 'first' }, { id: 'second' }]
  assert.deepEqual(unreadFlagNotificationIds(flags, seen), ['flag:second'])
  seen.add('flag:second')
  assert.deepEqual(unreadFlagNotificationIds(flags, seen), [])
  assert.deepEqual(unreadFlagNotificationIds([...flags, { id: 'third' }], seen), ['flag:third'])
  assert.deepEqual(unreadFlagNotificationIds([{ id: 'first' }], new Set(['flag:second'])), ['flag:first'])
})

test('counts only notifications not recorded as seen, including new instances from the same sender', () => {
  const items = [
    { id: 'friend:alice:old' },
    { id: 'friend:alice:new' },
    { id: 'arrival:1' },
  ]
  const seen = new Set(['friend:alice:old'])
  assert.deepEqual(unreadNotificationIds(items, seen), ['friend:alice:new', 'arrival:1'])
  for (const id of unreadNotificationIds(items, seen)) seen.add(id)
  assert.deepEqual(unreadNotificationIds(items, seen), [])
  assert.deepEqual(unreadNotificationIds([...items, { id: 'poke:new' }], seen), ['poke:new'])
})

test('shows at most the newest 20 notifications across types without changing the source', () => {
  const items = Array.from({ length: 25 }, (_, index) => ({
    id: `${['friend', 'room', 'arrival', 'poke', 'missed-call'][index % 5]}:${index}`,
    createdAt: notificationTime(index % 2 === 0 ? new Date(index * 1000).toISOString() : index * 1000),
  })).reverse()
  const original = [...items]
  const visible = latestNotifications(items)
  assert.equal(visible.length, 20)
  assert.deepEqual(visible.map((item) => item.createdAt), Array.from({ length: 20 }, (_, index) => (24 - index) * 1000))
  assert.deepEqual(items, original)
  assert.deepEqual(unreadNotificationIds(visible, new Set(visible.slice(0, 2).map((item) => item.id))), visible.slice(2).map((item) => item.id))
})

test('orders equal timestamps deterministically and rejects invalid timestamps', () => {
  assert.deepEqual(latestNotifications([]), [])
  assert.deepEqual(latestNotifications([{ id: 'b', createdAt: 1 }, { id: 'a', createdAt: 1 }]).map((item) => item.id), ['a', 'b'])
  assert.throws(() => notificationTime('not-a-date'), /Bildirim tarihi geçersiz/)
})

test('admin room calls remain available after a successful entry until explicitly closed', async () => {
  const source = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
  const handler = source.match(/if \(item\.kind === 'admin-room'\) \{[\s\S]*?return\s*\n\s*\}/)?.[0]
  assert.ok(handler)
  assert.match(handler, /createAdminRoomJoinAccess/)
  assert.match(handler, /onEnterRoom/)
  assert.doesNotMatch(handler, /deleteAdminRoomJoinRequest/)
})
