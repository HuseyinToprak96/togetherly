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
