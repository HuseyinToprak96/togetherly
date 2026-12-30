import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('member entry notifications are gated by primary-admin access, not display-name text', async () => {
  const panel = await readFile(new URL('../src/components/AdminPanel.tsx', import.meta.url), 'utf8')
  const members = await readFile(new URL('../src/components/AdminMembers.tsx', import.meta.url), 'utf8')
  const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
  const backend = await readFile(new URL('../../backend/WatchTogether.Api/Controllers/AdminAnalyticsController.cs', import.meta.url), 'utf8')
  assert.match(panel, /const isPrimaryAdminAccount = access\?\.isPrimaryAdmin === true/)
  assert.doesNotMatch(panel, /toLocaleLowerCase\(.*admin/)
  assert.match(members, /\{isPrimaryAdmin && <section className="admin-chart">[\s\S]*12:00/)
  assert.match(api, /isPrimaryAdmin: boolean/)
  assert.match(backend, /members\/daily-logins[\s\S]*!await IsPrimaryAdmin/)
  assert.match(backend, /members\/new-members[\s\S]*!await IsPrimaryAdmin/)
})
