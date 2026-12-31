import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { iconsModule } from './helpers/icons.mjs'

const gamesSource = await readFile(new URL('../src/lib/games.ts', import.meta.url), 'utf8')
const gamesCompiled = ts.transpileModule(gamesSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const gamesModule = `data:text/javascript;base64,${Buffer.from(gamesCompiled).toString('base64')}`
const source = await readFile(new URL('../src/components/RoomVoiceCount.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from '../lib/games'", `from '${gamesModule}'`)
  .replace("from './GameIcon'", "from 'data:text/javascript,export function GameIcon(){return null}'")
  .replace("from './Icons'", `from '${iconsModule}'`)
const voiceModule = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
const { RoomVoiceCount, RoomCardCounts } = await import(voiceModule)
const roomSource = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const appStyles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const themeTextStyles = await readFile(new URL('../src/themeText.css', import.meta.url), 'utf8')
const membersSource = await readFile(new URL('../src/lib/roomMembers.ts', import.meta.url), 'utf8')
const membersCompiled = ts.transpileModule(membersSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { roomPresenceCounts, isVoiceMember } = await import(`data:text/javascript;base64,${Buffer.from(membersCompiled).toString('base64')}`)
const sortingSource = await readFile(new URL('../src/lib/roomSorting.ts', import.meta.url), 'utf8')
const sortingCompiled = ts.transpileModule(sortingSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from './publicRoomThemes'", `from 'data:text/javascript,export const GOLD_PARTY_ROOM_ID="c0000000-0000-0000-0000-000000000008";export const MICROPHONE_ROOM_ID="c0000000-0000-0000-0000-000000000004"'`)
const { sortRooms } = await import(`data:text/javascript;base64,${Buffer.from(sortingCompiled).toString('base64')}`)
const barSource = await readFile(new URL('../src/components/MinimizedRoomBar.tsx', import.meta.url), 'utf8')
const positionSource = await readFile(new URL('../src/lib/minimizedRoomPosition.ts', import.meta.url), 'utf8')
const positionCompiled = ts.transpileModule(positionSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const positionModule = `data:text/javascript;base64,${Buffer.from(positionCompiled).toString('base64')}`
const barCompiled = ts.transpileModule(barSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/Avatar'", `from 'data:text/javascript,export function Avatar(props){return props.name}'`)
  .replace("from '../lib/useMinimizedBarPosition'", `from 'data:text/javascript,export function useMinimizedBarPosition(){return {barRef:null,style:{},dragHandlers:{}}}'`)
  .replace("from '../lib/minimizedRoomPosition'", `from '${positionModule}'`)
  .replace("from './RoomVoiceCount'", `from '${voiceModule}'`)
const { MinimizedRoomBar } = await import(`data:text/javascript;base64,${Buffer.from(barCompiled).toString('base64')}`)

test('voice count shows occupied and total seats, including empty rooms', () => {
  for (const [count, expected] of [[0, '0/4'], [2, '2/4']]) {
    const markup = renderToStaticMarkup(createElement(RoomVoiceCount, { count, capacity: 4 }))
    assert.match(markup, new RegExp(`aria-label="${expected} seste"`))
    assert.match(markup, new RegExp(`>${expected}</span>`))
  }
})

test('listener-only participant lists exclude voice members and include extra listeners', () => {
  const room = {
    members: [{ connectionId: 'seated', seatIndex: 0 }, { connectionId: 'listener', seatIndex: null },
      { connectionId: 'expired', seatIndex: 1, expiresAt: 50 }],
    additionalListeners: [{ id: 'guest' }], listenerOnly: false, isOneToOne: false, isPublic: true, seatsRequired: true,
    activeGame: null, canUseYouTube: false, cinemaMode: false, cinemaSeats: {},
  }
  const listeners = room.members.filter((member) => !isVoiceMember(room, member, 100))
  assert.deepEqual(listeners.map((member) => member.connectionId), ['listener', 'expired'])
  assert.equal(listeners.length + room.additionalListeners.length, 3)
  assert.deepEqual(room.members.filter((member) => !isVoiceMember({ ...room, isOneToOne: true }, member, 100)), [])
})

test('rooms without seats show only the voice count', () => {
  const markup = renderToStaticMarkup(createElement(RoomVoiceCount, { count: 2, capacity: null }))
  assert.match(markup, /aria-label="2 seste"/)
  assert.doesNotMatch(markup, /2\/\d/)
})

test('room cards show voice and listener counts with icons, without visible labels', () => {
  const markup = renderToStaticMarkup(createElement(RoomCardCounts, { voiceCount: 0, voiceCapacity: 4, listenerCount: 5 }))
  assert.match(markup, /aria-label="0\/4 seste"/)
  assert.match(markup, /aria-label="5 dinleyici"/)
  assert.equal((markup.match(/<svg /g) ?? []).length, 2)
  assert.match(markup, />0\/4<\/span>/)
  assert.match(markup, />5<\/span>/)
  assert.doesNotMatch(markup, />[^<]*(?:seste|dinleyici|kişi içeride)/)
})

test('room-card count icons are sized and weighted for contrast on themed backgrounds', () => {
  assert.match(appStyles, /\.room-card-counts svg \{[^}]*width: 19px; height: 19px;[^}]*stroke-width: 2\.2;[^}]*drop-shadow/)
  assert.match(appStyles, /\.room-card-counts span \{[^}]*font-size: 13px; font-weight: 650;[^}]*text-shadow/)
})

test('room cards show the camera icon and count after headphones only when cameras are open', () => {
  const withoutCameras = renderToStaticMarkup(createElement(RoomCardCounts, {
    voiceCount: 1, voiceCapacity: 4, listenerCount: 2, cameraCount: 0,
  }))
  assert.doesNotMatch(withoutCameras, /kamera açık/)
  assert.equal((withoutCameras.match(/<svg /g) ?? []).length, 2)

  const withCameras = renderToStaticMarkup(createElement(RoomCardCounts, {
    voiceCount: 1, voiceCapacity: 4, listenerCount: 2, cameraCount: 3,
  }))
  assert.match(withCameras, /aria-label="3 kamera açık"/)
  assert.match(withCameras, />3<\/span>/)
  assert.ok(withCameras.indexOf('aria-label="2 dinleyici"') < withCameras.indexOf('aria-label="3 kamera açık"'))
})

test('room settings keep close and minimize actions separate and pin the heading while scrolling', () => {
  assert.match(roomSource, /className="ghost-button room-toolbar-icon" onClick=\{minimizeRoom\} aria-label="Odayı küçült" title="Odayı küçült"/)
  assert.match(roomSource, /onClick=\{\(\) => setShowRoomSettings\(false\)\} aria-label="Oda ayarlarını kapat"/)
  assert.match(appStyles, /#room-settings-panel > \.room-settings-heading \{ position: sticky; top: calc\(-1 \* var\(--settings-padding\)\);/)
  assert.match(appStyles, /#room-settings-panel > \.room-settings-heading \{[^}]*margin: calc\(-1 \* var\(--settings-padding\)\) calc\(-1 \* var\(--settings-padding\)\) 0;[^}]*background: var\(--settings-header-background\)/)
  assert.match(appStyles, /:root\[data-app-theme="day"\] #room-settings-panel \{ --settings-header-background: #eee9e1;/)
  assert.match(appStyles, /:root\[data-appearance="modern"\]\[data-app-theme\] #room-settings-panel \{ --settings-header-background: var\(--modern-surface\);/)
})

test('room activity icon appears beneath participant counts', () => {
  const activity = createElement('span', { className: 'private-room-activity', role: 'img', 'aria-label': 'YouTube etkinliği' }, '▶')
  const markup = renderToStaticMarkup(createElement(RoomCardCounts, {
    voiceCount: 2, voiceCapacity: 4, listenerCount: 3, activity,
  }))
  const countsPosition = markup.indexOf('class="room-card-counts"')
  const activityPosition = markup.indexOf('class="room-card-activity-row"')
  assert.ok(countsPosition >= 0)
  assert.ok(activityPosition > countsPosition)
  assert.match(markup, /aria-label="YouTube etkinliği"/)
})

test('room order uses total participants, speakers and founder expiry in that order', () => {
  const rooms = [
    { name: 'empty', voiceCount: 0, listenerCount: 0, ownerExpiresAt: null },
    { name: 'five speakers', voiceCount: 5, listenerCount: 5, ownerExpiresAt: 9000 },
    { name: 'shorter', voiceCount: 6, listenerCount: 4, ownerExpiresAt: 1000 },
    { name: 'longer', voiceCount: 6, listenerCount: 4, ownerExpiresAt: 2000 },
    { name: 'more people', voiceCount: 1, listenerCount: 10, ownerExpiresAt: null },
    { name: 'no founder', voiceCount: 6, listenerCount: 4, ownerExpiresAt: null },
    { name: 'another no founder', voiceCount: 6, listenerCount: 4, ownerExpiresAt: null },
  ]
  assert.deepEqual(sortRooms(rooms).map(room => room.name),
    ['more people', 'longer', 'shorter', 'no founder', 'another no founder', 'five speakers', 'empty'])
  assert.equal(rooms[0].name, 'empty')
})

test('minimized room counts follow seats, expiry and listener-only rooms', () => {
  const room = {
    members: [{ seatIndex: 0 }, { seatIndex: 1, expiresAt: 100 }, { seatIndex: null }, { inTabooVoice: true }],
    additionalListeners: [{}, {}], listenerOnly: false, isOneToOne: false, isPublic: true, seatsRequired: true,
    activeGame: 'taboo', canUseYouTube: false, cinemaMode: false, cinemaSeats: {},
  }
  assert.deepEqual(roomPresenceCounts(room, 99), { voiceCount: 3, listenerCount: 3 })
  assert.deepEqual(roomPresenceCounts(room, 100), { voiceCount: 2, listenerCount: 4 })
  assert.deepEqual(roomPresenceCounts({ ...room, listenerOnly: true }, 100), { voiceCount: 0, listenerCount: 6 })
  assert.deepEqual(roomPresenceCounts({ ...room, isOneToOne: true }, 100), { voiceCount: 4, listenerCount: 2 })
  assert.deepEqual(roomPresenceCounts({ ...room, isPublic: false, isOneToOne: false }, 99), { voiceCount: 1, listenerCount: 5 })
})

test('cinema-seat participants with an active voice session count as speakers', () => {
  const room = {
    members: [{ connectionId: 'cinema-speaker', expiresAt: 100 }, { connectionId: 'listener', expiresAt: null }],
    additionalListeners: [], listenerOnly: false, isOneToOne: false, isPublic: true, seatsRequired: true,
    activeGame: null, canUseYouTube: true, cinemaMode: true, cinemaSeats: { 'cinema-speaker': 4 },
  }
  assert.deepEqual(roomPresenceCounts(room, 99), { voiceCount: 1, listenerCount: 1 })
  assert.deepEqual(roomPresenceCounts(room, 100), { voiceCount: 0, listenerCount: 2 })
  assert.deepEqual(roomPresenceCounts({ ...room, cinemaMode: false }, 99), { voiceCount: 0, listenerCount: 2 })
})

test('cinema-seat participants with no personal expiry remain active voice members', () => {
  const room = {
    members: [{ connectionId: 'cinema-listener', expiresAt: null }],
    additionalListeners: [], listenerOnly: false, isOneToOne: false, isPublic: true, seatsRequired: true,
    activeGame: null, canUseYouTube: true, cinemaMode: true, cinemaSeats: { 'cinema-listener': 4 },
  }
  assert.deepEqual(roomPresenceCounts(room, 99), { voiceCount: 1, listenerCount: 0 })
})

test('voice seats are hidden and disabled while cinema mode is active', () => {
  assert.match(roomSource, /state\.isPublic && state\.seatsRequired && !state\.listenerOnly && !state\.cinemaMode/)
})

test('public non-card rooms load time-extension rights', () => {
  assert.match(roomSource, /state\.cardKind !== 0 &&\s*\(state\.cardKind != null \|\| state\.isPublic\)/)
  assert.match(roomSource, /const extensionPrice = roomRights === null \? undefined/)
  assert.match(roomSource, /!canPayForExtension/)
})

test('minimized room displays the name, own avatar, live counts and unread messages', () => {
  const markup = renderToStaticMarkup(createElement(MinimizedRoomBar, {
    summary: { name: 'Sohbet odası', displayName: 'Ben', avatarId: 'cat', voiceCount: 2, voiceCapacity: 4, listenerCount: 3, themeTone: 'light' },
    unreadCount: 5, onRestore() {},
  }))
  const unreadPosition = markup.indexOf('class="minimized-room-unread"')
  const countsPosition = markup.indexOf('class="minimized-room-counts"')
  assert.match(markup, /Sohbet odası/)
  assert.match(markup, /Ben/)
  assert.match(markup, /data-room-theme-tone="light"/)
  assert.match(markup, /aria-label="2\/4 seste"/)
  assert.match(markup, /aria-label="3 dinleyici"/)
  assert.match(markup, /aria-label="5 okunmamış mesaj"/)
  const listenerPosition = markup.indexOf('aria-label="3 dinleyici"')
  assert.ok(countsPosition >= 0 && listenerPosition > countsPosition && unreadPosition > listenerPosition)
  assert.match(appStyles, /\.minimized-room-heading\s*\{[^}]*display:\s*flex/)
  assert.match(themeTextStyles, /minimized-room-bar\[data-room-theme-tone="dark"\][^}]*color:\s*#f7f5f0/)
  assert.match(themeTextStyles, /minimized-room-bar\[data-room-theme-tone="light"\][^}]*color:\s*#243247/)
})

test('minimized room shows active game and enabled YouTube icons only when present', () => {
  const summary = { name: 'Oda', displayName: 'Ben', voiceCount: 1, voiceCapacity: null, listenerCount: 0 }
  const render = (activity) => renderToStaticMarkup(createElement(MinimizedRoomBar, {
    summary: { ...summary, ...activity }, unreadCount: 0, onRestore() {},
  }))
  const game = render({ activeGame: 'taboo', canUseYouTube: false })
  assert.match(game, /aria-label="Tabu etkinliği"/)
  assert.doesNotMatch(game, /YouTube etkinliği/)
  const youtube = render({ activeGame: null, canUseYouTube: true })
  assert.match(youtube, /aria-label="YouTube etkinliği"/)
  const none = render({ activeGame: null, canUseYouTube: false })
  assert.doesNotMatch(none, /class="private-room-activity"/)
})
