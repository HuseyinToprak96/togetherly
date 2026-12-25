import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

test('table selection and coffee display follow the live room state', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { meetingPointTableAction, activeMeetingPointCoffees } = await server.ssrLoadModule('/src/lib/meetingPoint.ts')
    assert.deepEqual(meetingPointTableAction(0, null, [0]), { type: 'sit', seat: 1 })
    assert.deepEqual(meetingPointTableAction(3, 0, [0, 6, 8, 9]), { type: 'sit', seat: 7 })
    assert.deepEqual(meetingPointTableAction(1, 0, [0, 2, 3]), { type: 'full' })
    assert.deepEqual(meetingPointTableAction(0, 0, [0, 1]), { type: 'inspect' })
    assert.deepEqual(meetingPointTableAction(4, null, []), { type: 'invalid' })
    const coffees = [{ accountId: 'DENIZ', coffeeId: 'latte', expiresAt: 300_000 }]
    assert.equal(activeMeetingPointCoffees(coffees, 299_999).get('deniz')?.coffeeId, 'latte')
    assert.equal(activeMeetingPointCoffees(coffees, 300_000).has('deniz'), false)
  } finally {
    await server.close()
  }
})
