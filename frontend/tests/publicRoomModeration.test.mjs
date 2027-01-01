import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const tree = ts.createSourceFile('Room.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const compile = (text) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
function find(node, predicate) {
  if (predicate(node)) return node
  return ts.forEachChild(node, (child) => find(child, predicate))
}
const initializer = (name) => {
  const declaration = find(tree, (node) => ts.isVariableDeclaration(node) && node.name.getText(tree) === name)
  assert.ok(declaration?.initializer, `${name} exists`)
  return declaration.initializer.getText(tree)
}
const permissionsSource = await readFile(new URL('../src/lib/adminPermissions.ts', import.meta.url), 'utf8')
const permissionsCode = ts.transpileModule(permissionsSource, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { canAccessAdminSection } = await import(`data:text/javascript;base64,${Buffer.from(permissionsCode).toString('base64')}`)

test('admin roles manage public room seats and removals without changing ban or private-room permissions', () => {
  for (const [access, seats, ban] of [
    [null, false, false],
    [{ isAdmin: false, canBan: true, menus: [] }, false, false],
    [{ isAdmin: true, isPrimaryAdmin: true, menus: [] }, true, true],
    [{ isAdmin: true, menus: ['public-rooms'] }, true, false],
    [{ isAdmin: true, menus: ['ban'] }, true, true],
    [{ isAdmin: true, menus: ['bans'] }, true, false],
    [{ isAdmin: true, menus: [] }, true, false],
    [{ isAdmin: false, menus: ['public-rooms'] }, true, false],
  ]) {
    for (const publicAdminRoom of [true, false]) {
      const actual = vm.runInNewContext(compile(`
        const canAdminSeats = ${initializer('canAdminSeats')};
        const canAdminBan = ${initializer('canAdminBan')};
        const canAdminKick = ${initializer('canAdminKick')};
        [canAdminSeats, canAdminBan, canAdminKick]
      `), { adminAccess: access, publicAdminRoom, canAccessAdminSection })
      assert.deepEqual(Array.from(actual), [publicAdminRoom && seats, publicAdminRoom && ban, publicAdminRoom && (seats || ban)])
    }
  }
})

function harness(overrides = {}) {
  const requests = [], errors = [], messages = [], targets = []
  const context = {
    Error,
    publicBanTarget: { connectionId: 'other', name: 'Other' }, canAdminBan: true, publicBanBusy: false,
    publicBanDuration: '1', publicBanDays: '', publicBanReason: 'Test reason',
    state: { roomId: 'public-room', microphoneSeats: 4 }, canAdminSeats: true, publicSeatBusy: false, publicSeatDraft: 6,
    status: 'online',
    setPublicBanError: (value) => errors.push(value),
    setSocialError: (value) => errors.push(value),
    setPublicBanBusy() {}, setPublicSeatBusy() {}, setPublicSeatDraft() {}, setSelectedMemberId() {},
    setPublicBanTarget: (value) => targets.push(value),
    setSocialMessage: (value) => messages.push(value),
    room: { banPublicMember: async (...args) => { requests.push(args); return Date.now() + 3600000 } },
    setAdminPublicRoomSeats: async (...args) => requests.push(args),
    ...overrides,
  }
  const handler = (name) => vm.runInNewContext(compile(`(${initializer(name)})`), context)
  return { context, requests, errors, messages, targets, handler }
}
const event = { preventDefault() {} }

test('account ban submits exact hourly or custom-day duration and closes only after server success', async () => {
  for (const [duration, days, expectedHours, expectedDays] of [
    ['1', '', 1, null], ['3', '', 3, null], ['6', '', 6, null], ['12', '', 12, null],
    ['days', '30', null, 30], ['days', '10000', null, 10000],
  ]) {
    const h = harness({ publicBanDuration: duration, publicBanDays: days })
    await h.handler('banPublicMember')(event)
    assert.deepEqual(Array.from(h.requests[0]), ['other', expectedHours, expectedDays, 'Test reason'])
    assert.deepEqual(h.targets, [null])
    assert.equal(h.messages.length, 1)
  }
})

test('invalid days, offline status, missing admin permission and server errors cannot announce a successful ban', async () => {
  for (const days of ['', '0', '-1', '1.5', 'not-a-number']) {
    const h = harness({ publicBanDuration: 'days', publicBanDays: days })
    await h.handler('banPublicMember')(event)
    assert.equal(h.requests.length, 0)
    assert.match(h.errors.at(-1), /tam gün/)
  }
  for (const overrides of [{ status: 'reconnecting' }, { canAdminBan: false }]) {
    const h = harness(overrides)
    await h.handler('banPublicMember')(event)
    assert.equal(h.requests.length, 0)
    assert.equal(h.messages.length, 0)
  }
  const h = harness({ room: { banPublicMember: async () => { throw new Error('Yetkin yok') } } })
  await h.handler('banPublicMember')(event)
  assert.equal(h.errors.at(-1), 'Yetkin yok')
  assert.equal(h.messages.length, 0)
  assert.equal(h.targets.length, 0)
})

test('public seat changes use the existing room endpoint and preserve its validation errors', async () => {
  const success = harness()
  await success.handler('savePublicSeats')(event)
  assert.deepEqual(success.requests[0], ['public-room', 6])
  const minimum = harness({ publicSeatDraft: 1 })
  await minimum.handler('savePublicSeats')(event)
  assert.deepEqual(minimum.requests[0], ['public-room', 1])
  for (const overrides of [{ canAdminSeats: false }, { status: 'reconnecting' }, { publicSeatDraft: 0 }, { publicSeatDraft: 21 }]) {
    const h = harness(overrides)
    await h.handler('savePublicSeats')(event)
    assert.equal(h.requests.length, 0)
  }
  const failed = harness({ setAdminPublicRoomSeats: async () => { throw new Error('Dolu koltukların altına inemezsin.') } })
  await failed.handler('savePublicSeats')(event)
  assert.match(failed.errors.at(-1), /Dolu koltuk/)
  assert.equal(failed.messages.length, 0)
})

test('admins can add test games to a private room list without changing its active game', async () => {
  const admin = await readFile(new URL('../src/components/AdminControlRoom.tsx', import.meta.url), 'utf8')
  const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
  const controller = await readFile(new URL('../../backend/WatchTogether.Api/Controllers/AdminPublicRoomsController.cs', import.meta.url), 'utf8')
  const participation = await readFile(new URL('../src/components/PublicGameParticipation.tsx', import.meta.url), 'utf8')
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  const useRoom = await readFile(new URL('../src/lib/useRoom.ts', import.meta.url), 'utf8')
  const hub = await readFile(new URL('../../backend/WatchTogether.Api/Hubs/RoomHub.cs', import.meta.url), 'utf8')
  assert.match(admin, /Oda oyun listesi/)
  assert.match(admin, /setRoomTestGames/)
  assert.match(admin, /GAMES\.filter/)
  assert.match(admin, /mevcut oyunu başlatmaz/)
  assert.match(api, /setAdminPrivateRoomTestGames/)
  assert.match(api, /test-games/)
  assert.match(controller, /roomTestGamesChanged/)
  assert.match(room, /room\.gameVisibility\?\.\[game\.id\] \|\| state\?\.testGameIds\?\.includes\(game\.id\)/)
  assert.match(useRoom, /roomTestGamesChanged/)
  assert.match(hub, /TestGameIds/)
  assert.match(participation, /İzleyici olarak kal/)
  assert.match(participation, /izleyici olarak kalır/)
  assert.match(hub, /live\.ActiveGame == "okey101" && live\.IsInVoice/)
})

test('game flags are offered only in private group rooms and private room controls are primary-admin-only', async () => {
  const admin = await readFile(new URL('../src/components/AdminControlRoom.tsx', import.meta.url), 'utf8')
  const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  const hub = await readFile(new URL('../../backend/WatchTogether.Api/Hubs/RoomHub.cs', import.meta.url), 'utf8')
  const presence = await readFile(new URL('../../backend/WatchTogether.Api/Realtime/RoomPresence.cs', import.meta.url), 'utf8')
  assert.match(admin, /getAdminPrivateRooms\(\)/)
  assert.match(admin, /ÖZEL ODA · \$\{selectedRoom\.isOneToOne \? 'İKİLİ' : 'GRUP'\}/)
  assert.match(api, /getAdminPrivateRooms[\s\S]*private-rooms/)
  assert.match(room, /onPostFlag=\{!state\.isPublic && !state\.isOneToOne/)
  assert.match(hub, /game == "cinema" \? live\.IsGroupRoom && !live\.IsOneToOne : live\.IsPrivateGroupRoom/)
  assert.match(presence, /room\.IsPrivateGroupRoom && IsTeamFlagGame\(game\)/)
})

test('the room action rejects missing or invalid hub replies rather than claiming the ban succeeded', async () => {
  const hook = await readFile(new URL('../src/lib/useRoom.ts', import.meta.url), 'utf8')
  const hookTree = ts.createSourceFile('useRoom.ts', hook, ts.ScriptTarget.Latest, true)
  const action = find(hookTree, (node) => ts.isPropertyAssignment(node) && node.name.getText(hookTree) === 'banPublicMember')
  assert.ok(action)
  for (const reply of [undefined, null, 0, NaN, 'not-a-date']) {
    const invoke = async () => reply
    const run = vm.runInNewContext(compile(`(${action.initializer.getText(hookTree)})`), { invoke })
    await assert.rejects(run('other', 1, null, 'Test reason'), /uygulanamadı/)
  }
})
