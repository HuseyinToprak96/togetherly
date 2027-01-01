import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/adminPermissions.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { ADMIN_SECTIONS, ADMIN_NAVIGATION_GROUPS, canAccessAdminSection, canAccessGameRooms } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const delegated = { isAdmin: true, isPrimaryAdmin: false, menus: ['members', 'avatars'], canBan: false, maximumBanMinutes: 0 }

test('navigation groups contain each admin section exactly once', () => {
  const grouped = ADMIN_NAVIGATION_GROUPS.flatMap((group) => group.sections)
  assert.equal(new Set(grouped).size, grouped.length)
  assert.deepEqual(grouped.toSorted(), ADMIN_SECTIONS.map(([key]) => key).toSorted())
})

test('root sees all menus while delegated administrators see only assigned menus', () => {
  for (const [section] of ADMIN_SECTIONS) {
    assert.equal(canAccessAdminSection({ ...delegated, isPrimaryAdmin: true }, section), true)
    assert.equal(canAccessAdminSection(delegated, section), delegated.menus.includes(section))
  }
  assert.equal(canAccessAdminSection({ ...delegated, menus: ['administrators'] }, 'administrators'), false)
  assert.equal(canAccessAdminSection({ ...delegated, menus: [] }, 'members'), false)
})

test('role menus work without admin identity and missing menus grant no panel access', () => {
  for (const [section] of ADMIN_SECTIONS) {
    assert.equal(canAccessAdminSection({ ...delegated, isAdmin: false }, section), delegated.menus.includes(section))
    assert.equal(canAccessAdminSection(null, section), false)
    assert.equal(canAccessAdminSection({ ...delegated, isAdmin: false, menus: [], canBan: true }, section), false)
  }
})

test('bot settings use the existing public rooms permission', () => {
  assert.equal(canAccessAdminSection({ ...delegated, menus: ['public-rooms'] }, 'bot-settings'), true)
  assert.equal(canAccessAdminSection({ ...delegated, menus: ['bot-settings'] }, 'bot-settings'), false)
  assert.equal(canAccessAdminSection({ ...delegated, menus: [] }, 'bot-settings'), false)
})

test('daily games have a separate menu using the existing social permission', () => {
  assert.ok(ADMIN_SECTIONS.some(([key, label]) => key === 'daily-games' && label === 'Günlük oyunlar'))
  assert.equal(canAccessAdminSection({ ...delegated, menus: ['social'] }, 'daily-games'), true)
  assert.equal(canAccessAdminSection({ ...delegated, menus: [] }, 'daily-games'), false)
})

test('daily tasks have a separate menu using the existing social permission', () => {
  assert.ok(ADMIN_SECTIONS.some(([key, label]) => key === 'daily-tasks' && label === 'Günlük görevler'))
  assert.equal(canAccessAdminSection({ ...delegated, menus: ['social'] }, 'daily-tasks'), true)
  assert.equal(canAccessAdminSection({ ...delegated, menus: ['daily-tasks'] }, 'daily-tasks'), false)
  assert.equal(canAccessAdminSection({ ...delegated, menus: [] }, 'daily-tasks'), false)
})

test('game room visibility requires its dedicated grant, not general game settings access', () => {
  assert.equal(canAccessGameRooms({ ...delegated, menus: ['game-rooms'] }), true)
  assert.equal(canAccessGameRooms({ ...delegated, menus: ['games'] }), false)
  assert.equal(canAccessGameRooms({ ...delegated, isPrimaryAdmin: true, menus: [] }), true)
  assert.equal(canAccessGameRooms({ ...delegated, isAdmin: false, menus: ['game-rooms'] }), false)
  assert.equal(canAccessGameRooms(null), false)
})

test('a member-level room grant exposes the game strip without making the member an admin', () => {
  assert.equal(canAccessGameRooms({
    isAdmin: false, isPrimaryAdmin: false, menus: [], canBan: false, maximumBanMinutes: 0,
    canViewGameRooms: true,
  }), true)
  assert.equal(canAccessGameRooms({
    isAdmin: false, isPrimaryAdmin: false, menus: [], canBan: false, maximumBanMinutes: 0,
    canViewGameRooms: false,
  }), false)
})
