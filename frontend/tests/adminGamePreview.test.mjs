import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('every game renders its real screen with offline sample data', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const [{ AdminGamePreview }, { GAMES }] = await Promise.all([
      server.ssrLoadModule('/src/components/AdminGamePreview.tsx'),
      server.ssrLoadModule('/src/lib/games.ts'),
    ])
    for (const game of GAMES) {
      const html = renderToStaticMarkup(React.createElement(AdminGamePreview, { game: game.id }))
      assert.ok(html.includes(game.id === 'okey101' ? 'class="okey101-table"' : '<section'),
        `${game.name} should render an actual game screen`)
      if (game.id !== 'element-parkour')
        assert.ok(html.includes('Deniz'), `${game.name} should display sample players`)
    }
  } finally {
    await server.close()
  }
})

test('the control room displays public room and game sections without a redundant join button', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { AdminControlRoom } = await server.ssrLoadModule('/src/components/AdminControlRoom.tsx')
    const props = { isPrimaryAdmin: true, canViewReports: true, onEnterRoom: async () => true }
    const inside = renderToStaticMarkup(React.createElement(AdminControlRoom, { ...props, controlRoomCode: 'ADMIN' }))
    assert.match(inside, /Public odalar/)
    assert.match(inside, /Oyun önizlemeleri/)
    assert.match(inside, /101 Okey/)
    assert.doesNotMatch(inside, /Yönetim odasına gir/)
    const panel = renderToStaticMarkup(React.createElement(AdminControlRoom, props))
    assert.match(panel, /Yönetim odasına gir/)
  } finally {
    await server.close()
  }
})
