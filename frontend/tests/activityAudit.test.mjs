import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/activityAudit.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("import { API_BASE, AUTH_TOKEN_KEY, getDeviceId } from './api';", "const API_BASE = ''; const AUTH_TOKEN_KEY = 'token'; const getDeviceId = () => 'test';")
const { activityAction } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

function control({ tag = 'BUTTON', annotation = null, label = null, matches = [], container = null } = {}) {
  return {
    tagName: tag,
    textContent: label,
    getAttribute(name) { return name === 'data-audit-action' ? annotation : name === 'aria-label' ? label : null },
    closest(selector) { return selector === 'button, a, select, input, textarea' ? this : selector === container ? this : null },
    matches(selector) { return matches.includes(selector) },
  }
}

test('only allowlisted interaction names are recorded', () => {
  assert.equal(activityAction(control({ annotation: 'game-okey101' })), 'game-okey101')
  assert.equal(activityAction(control({ annotation: 'section-service-requests' })), 'section-service-requests')
  assert.equal(activityAction(control({ annotation: 'game-truth-or-dare' })), 'game-truth-or-dare')
  assert.equal(activityAction(control({ annotation: 'profile-gold-history' })), 'profile-gold-history')
  assert.equal(activityAction(control({ annotation: 'daily-game-zip' })), 'daily-game-zip')
  assert.equal(activityAction(control({ annotation: 'message-open-conversation' })), 'message-open-conversation')
  assert.equal(activityAction(control({ tag: 'SELECT', annotation: 'singer-select', matches: ['select'] })), 'singer-select')
  assert.equal(activityAction(control({ annotation: 'mic-off' })), 'mic-off')
  assert.equal(activityAction(control({ label: 'Oyunlar' })), 'open-games')
  assert.equal(activityAction(control({ annotation: 'private text', label: 'private text' })), 'button')
})

test('form changes are classified before their containing settings panel and password fields are ignored', () => {
  assert.equal(activityAction(control({ tag: 'SELECT', matches: ['select'], container: '.room-settings' })), 'select')
  assert.equal(activityAction(control({ tag: 'INPUT', matches: ['input[type="checkbox"]'], container: '.room-settings' })), 'checkbox')
  assert.equal(activityAction(control({ tag: 'INPUT', matches: ['input'] })), null)
})
