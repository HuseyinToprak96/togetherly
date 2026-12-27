import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createServer } from 'vite'

test('public-room swipes navigate in both directions and ignore short or vertical gestures', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { publicRoomSwipeDirection, nextPublicRoom, canStartPublicRoomSwipe } = await server.ssrLoadModule('/src/lib/publicRoomSwipe.ts')
    assert.equal(publicRoomSwipeDirection(250, 40, 100, 55), 1)
    assert.equal(publicRoomSwipeDirection(100, 40, 250, 55), -1)
    assert.equal(publicRoomSwipeDirection(100, 40, 180, 40), null)
    assert.equal(publicRoomSwipeDirection(100, 40, 250, 140), null)

    const rooms = [
      { id: 'a', name: 'Alfa', voiceCount: 2, listenerCount: 0 },
      { id: 'b', name: 'Beta', voiceCount: 4, listenerCount: 0 },
      { id: 'c', name: 'Ceviz', voiceCount: 3, listenerCount: 0 },
    ]
    assert.equal(nextPublicRoom(rooms, 'b', 1)?.id, 'c')
    assert.equal(nextPublicRoom(rooms, 'b', -1)?.id, 'a')
    assert.equal(nextPublicRoom(rooms, 'c', 1)?.id, 'a')
    assert.equal(nextPublicRoom(rooms, 'a', -1)?.id, 'c')
    const changedCounts = rooms.map((room) => ({ ...room, voiceCount: 10 - room.voiceCount }))
    assert.equal(nextPublicRoom(changedCounts, 'c', -1)?.id, 'b')
    assert.equal(nextPublicRoom([rooms[0]], 'a', 1), null)
    assert.equal(nextPublicRoom(rooms, 'missing', 1), null)

    const originalElement = globalThis.Element
    const originalStyle = globalThis.getComputedStyle
    try {
      globalThis.Element = class {
        constructor(parentElement = null, interactive = false, scrollWidth = 100, clientWidth = 100) {
          Object.assign(this, { parentElement, interactive, scrollWidth, clientWidth })
        }
        closest() { return this.interactive ? this : null }
      }
      globalThis.getComputedStyle = () => ({ overflowX: 'auto' })
      const root = new Element()
      assert.equal(canStartPublicRoomSwipe(new Element(root), root), true)
      assert.equal(canStartPublicRoomSwipe(new Element(root, true), root), false)
      assert.equal(canStartPublicRoomSwipe(new Element(root, false, 200, 100), root), false)
    } finally {
      if (originalElement === undefined) delete globalThis.Element
      else globalThis.Element = originalElement
      if (originalStyle === undefined) delete globalThis.getComputedStyle
      else globalThis.getComputedStyle = originalStyle
    }
  } finally { await server.close() }
})

test('swiping is limited to connected admins in public rooms and uses the existing room transition', async () => {
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const swipe = await readFile(new URL('../src/lib/publicRoomSwipe.ts', import.meta.url), 'utf8')
  assert.match(room, /publicAdminRoom && !state\?\.isAdminControlRoom && adminAccess\?\.isAdmin && !backgrounded && status === 'online'/)
  assert.match(room, /onTouchCancel=\{\(\) => \{ swipeStart\.current = null \}\}/)
  assert.match(room, /swipeContext\.current\.roomId !== roomId/)
  assert.match(app, /onSwipePublicRoom=\{\(code\) => enterRoom\(code, session\.name, undefined, session\.code, undefined, false, true\)\}/)
  assert.match(app, /await leaveRoomForCallRef\.current\(\)/)
  assert.match(swipe, /room-game-active \.room-content/)
  assert.match(swipe, /element\.scrollWidth > element\.clientWidth/)
})
