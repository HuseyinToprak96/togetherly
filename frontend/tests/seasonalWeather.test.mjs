import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
const adminPanel = await readFile(new URL('../src/components/AdminPanel.tsx', import.meta.url), 'utf8')

test('seasonal weather can be switched globally from theme settings', () => {
  assert.match(app, /features\?\.\['seasonal-weather'\] !== false/)
  assert.match(app, /seasonWeatherEnabled && \(displayedSeason === 'winter' \|\| displayedSeason === 'autumn'\)/)
  assert.match(adminPanel, /setSocialFeature\('seasonal-weather', enabled\)/)
  assert.match(adminPanel, /Mevsimsel kar ve yağmur efektlerini tüm kullanıcılara aç/)
})
