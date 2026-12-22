import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('daily tasks show completed, active and locked progress in order', async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { DailyTaskList } = await server.ssrLoadModule('/src/components/DailyTasks.tsx')
    const definitions = [
      { type: 'public-room', target: 3600, reward: 'friend', rewardAmount: 1 },
      { type: 'music-room', target: 900, reward: 'voice', rewardAmount: 3 },
      { type: 'friend-call', target: 3, reward: 'extension', rewardAmount: 4, callMinutes: 5 },
      { type: 'pair-okey101', target: 1, reward: 'pair-match', rewardAmount: 1 },
    ]
    const html = renderToStaticMarkup(React.createElement(DailyTaskList, {
      overview: { definitions, progress: { completed: 1, current: 450, pairMatchRights: 2 } },
    }))
    assert.match(html, /is-complete[\s\S]*?✅[\s\S]*?aria-valuenow="100"/)
    assert.match(html, /is-active[\s\S]*?aria-valuenow="50"/)
    assert.match(html, /is-locked[\s\S]*?aria-valuenow="0"/)
    assert.match(html, /Her biriyle en az 5 dakika görüş/)
    assert.match(html, /Ücretsiz eşleştirme hakkın: 2/)
  } finally {
    await server.close()
  }
})

test('task tab is icon-only, toggles closed and displays a new badge only for unseen tasks', async () => {
  const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const tab = source.match(/id="tasks-tab"[\s\S]*?<\/button>/)?.[0]
  assert.ok(tab)
  assert.match(tab, /<ActionIcon name="tasks" \/>/)
  assert.match(tab, /visibleTaskStatus\.isNew && <span className="lobby-task-new"[^>]*>Yeni<\/span>/)
  assert.match(tab, /current === 'tasks' \? 'rooms' : 'tasks'/)
  assert.doesNotMatch(tab, />Görevler</)
})
