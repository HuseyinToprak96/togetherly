import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const css = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const usernameValidation = await readFile(new URL('../src/lib/usernameValidation.ts', import.meta.url), 'utf8')
const rule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`${escaped} \\{([^}]+)\\}`))?.[1] ?? ''
}
const rgb = (hex) => hex.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16))
const luminance = (color) => color.map((value) => {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0)
const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

test('friend count is visible on inactive and active profile tabs in every season', () => {
  assert.match(lobby, /<ActionIcon name="friends" \/>\s*<span>\{friends\.length\}<\/span>/)
  const inactive = rule('.profile-section-tabs button span')
  const active = rule('.profile-section-tabs button.active span')
  const inactiveText = rgb(inactive.match(/color:\s*(#[0-9a-f]{6})/i)[1])
  const inactiveBackground = rgb(inactive.match(/background:\s*(#[0-9a-f]{6})/i)[1])
  const activeText = rgb(active.match(/color:\s*(#[0-9a-f]{6})/i)[1])
  const opacity = Number(active.match(/background:\s*rgba\(0,0,0,([\d.]+)\)/)[1])
  assert.ok(contrast(inactiveText, inactiveBackground) >= 4.5)
  for (const selector of [':root', ':root[data-season="summer"]', ':root[data-season="autumn"]', ':root[data-season="winter"]']) {
    const accent = rgb(rule(selector).match(/--lime:\s*(#[0-9a-f]{6})/i)[1])
    assert.ok(contrast(activeText, accent.map((value) => value * (1 - opacity))) >= 4.5, selector)
  }
})

test('admin panel is an icon-only profile action and the profile heading reflows on mobile', () => {
  assert.match(lobby, /<a className="profile-icon-button profile-admin-button" href="\/admin"\s+aria-label="Yönetim paneli" title="Yönetim paneli"><ActionIcon name="admin" \/><\/a>/)
  assert.doesNotMatch(lobby, /<a className="secondary-button" href="\/admin">Yönetim paneli<\/a>/)
  assert.match(css, /\.profile-section-tabs button \{[^}]*flex: 1 1 0;/)
  assert.match(css, /@media \(max-width: 480px\) \{[\s\S]*?\.account-heading \{ display: grid; grid-template-columns: auto minmax\(0, 1fr\);/)
  assert.match(css, /\.account-heading\.is-editing \.profile-username-form \{ width: 100%; flex-wrap: wrap; \}/)
})

test('registration and profile username fields enforce the 15-character alphanumeric rule', () => {
  assert.equal((lobby.match(/maxLength=\{15\} minLength=\{2\} pattern=\{USERNAME_PATTERN\}/g) ?? []).length, 2)
  assert.match(lobby, /if \(accountMode === 'register' && !isValidUsername\(accountName\)\)/)
  assert.match(lobby, /if \(!isValidUsername\(newUsername\)\)/)
  assert.match(usernameValidation, /\\p\{L\}\\p\{Nd\}\]\{2,15\}/)
})
