import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const compile = (source, jsx = false) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: jsx ? ts.JsxEmit.ReactJSX : undefined },
}).outputText
const dataModule = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const api = dataModule('export const API_BASE = ""; export async function getRoomThemes() {} export function invalidateRoomThemeCatalogCache() {} export async function getRoomThemePrice() {} export async function selectRoomTheme() {}')
const themeSource = await readFile(new URL('../src/lib/roomThemes.ts', import.meta.url), 'utf8')
const themeModule = dataModule(compile(themeSource)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from './api'", `from '${api}'`))
const { roomThemeStyle } = await import(themeModule)
const pickerSource = await readFile(new URL('../src/components/RoomThemePicker.tsx', import.meta.url), 'utf8')
const features = dataModule('export function useSocialFeatures() { return { features: { gold: true } } }')
const pickerModule = dataModule(compile(pickerSource, true)
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/api'", `from '${api}'`)
  .replace("from '../lib/roomThemes'", `from '${themeModule}'`)
  .replace("from '../lib/socialFeatures'", `from '${features}'`))
const { RoomThemePicker } = await import(pickerModule)
const avatar = dataModule(`import { jsx } from "${import.meta.resolve('react/jsx-runtime')}";
  export function Avatar({ avatarId }) { return jsx("span", { "data-avatar": avatarId }) }`)
const card = dataModule(`import { jsx } from "${import.meta.resolve('react/jsx-runtime')}";
  export function PrivateRoomCard({ room, style }) { return jsx("div", { style, "data-theme": room.themeId, children: room.name }) }`)
const previewSource = await readFile(new URL('../src/components/AvatarPackagePreview.tsx', import.meta.url), 'utf8')
const previewModule = dataModule(compile(previewSource, true)
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from '../lib/Avatar'", `from '${avatar}'`)
  .replace("from '../lib/roomThemes'", `from '${themeModule}'`)
  .replace("from './PrivateRoomCard'", `from '${card}'`))
const { AvatarPackagePreview } = await import(previewModule)

const ids = ['aurora', 'sunset', 'ocean', 'forest', 'cosmos', 'rose', 'golden', 'lavender', 'rain', 'ember', 'midnight', 'mountain', 'sakura', 'artdeco', 'waves', 'night-lounge', 'cloud-dawn', 'moonlit-lake', 'ocean-depths', 'lakeside-patio', 'moonlit-retreat']
const themes = ids.map((id) => ({ id, name: id, uploaded: false, price: 0, order: 0 }))

test('all twenty-one built-in themes have distinct backgrounds, including when selection is disabled', () => {
  const catalog = { enabled: false, themes }
  const backgrounds = ids.map((id) => roomThemeStyle(id, catalog)?.backgroundImage)
  assert.equal(new Set(backgrounds).size, 21)
  assert.ok(backgrounds.every(Boolean))
  assert.equal(roomThemeStyle('deleted', catalog), undefined)
})

test('new built-in themes resolve to their local artwork', async () => {
  for (const id of ['cloud-dawn', 'moonlit-lake', 'ocean-depths', 'lakeside-patio', 'moonlit-retreat']) {
    assert.match(roomThemeStyle(id, { enabled: true, themes }).backgroundImage, new RegExp(`/room-themes/${id}\\.png`))
    assert.ok((await readFile(new URL(`../public/room-themes/${id}.png`, import.meta.url))).length > 0)
  }
})

test('uploaded images use only validated local image paths', () => {
  const id = `upload-${'a'.repeat(32)}`
  const catalog = { enabled: true, themes: [{ id, uploaded: true }] }
  assert.match(roomThemeStyle(id, catalog).backgroundImage, new RegExp(`/api/room-themes/${id}/image`))
  assert.equal(roomThemeStyle('upload-invalid', { enabled: true, themes: [{ id: 'upload-invalid', uploaded: true }] }), undefined)
})

test('creation preview shows the selected package background and room card, but not removed or unmapped themes', () => {
  const props = { account: { displayName: 'Ada', avatarId: 'night-explorer' }, name: 'Sohbet', isOneToOne: false,
    roomIcon: 'friends', seatCount: 10, themeId: 'night-lounge',
    catalog: { enabled: true, themes: [{ id: 'night-lounge', name: 'Gece Salonu' }] } }
  const markup = renderToStaticMarkup(createElement(AvatarPackagePreview, props))
  assert.match(markup, /Gece Salonu/)
  assert.match(markup, /data-avatar="night-explorer"/)
  assert.match(markup, /data-theme="night-lounge"/)
  assert.match(markup, /Sohbet/)
  assert.equal((markup.match(/night-lounge\.png/g) ?? []).length, 2)
  assert.equal(renderToStaticMarkup(createElement(AvatarPackagePreview, { ...props, themeId: null })), '')
  assert.equal(renderToStaticMarkup(createElement(AvatarPackagePreview, { ...props, catalog: { themes: [] } })), '')
})

test('theme picker shows previews and hides selection when disabled', () => {
  const props = { currentId: 'aurora', initialId: 'aurora', catalog: { enabled: true, themes }, connected: true, onPreview() {}, onShowRoom() {}, async onApply() { return true } }
  const markup = renderToStaticMarkup(createElement(RoomThemePicker, props))
  assert.match(markup, /ÖN İZLEME/)
  assert.match(markup, /aria-pressed="true"/)
  assert.match(markup, /Temayı uygula/)
  assert.match(markup, /Odayı tam önizle/)
  const disabled = renderToStaticMarkup(createElement(RoomThemePicker, { ...props, catalog: { ...props.catalog, enabled: false } }))
  assert.match(disabled, /Mevcut tema korunur/)
  assert.doesNotMatch(disabled, /Temayı uygula/)
})

test('selecting and reopening a full-room preview does not save the theme', async () => {
  const hooks = dataModule(`
    let values = [], index = 0
    export function reset() { values = []; index = 0 }
    export function render() { index = 0 }
    export function useState(initial) {
      const current = index++
      if (!(current in values)) values[current] = initial
      return [values[current], value => { values[current] = value }]
    }
  `)
  const trackedApi = dataModule(`
    export let saves = 0
    export async function getRoomThemePrice() { return { price: 0 } }
    export async function selectRoomTheme() { saves++ }
  `)
  const interactivePicker = dataModule(compile(pickerSource, true)
    .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
    .replace("from 'react'", `from '${hooks}'`)
    .replace("from '../lib/api'", `from '${trackedApi}'`)
    .replace("from '../lib/roomThemes'", `from '${themeModule}'`)
    .replace("from '../lib/socialFeatures'", `from '${features}'`))
  const state = await import(hooks)
  const tracked = await import(trackedApi)
  const { RoomThemePicker: Picker } = await import(interactivePicker)
  const previews = []
  const applied = []
  let roomShown = false
  const props = { currentId: 'aurora', initialId: 'aurora', catalog: { enabled: true, themes }, connected: true,
    onPreview: (id) => previews.push(id), onShowRoom: () => { roomShown = true }, onApply: async (id) => { applied.push(id); return true } }
  const buttons = (node) => {
    if (!node || typeof node !== 'object') return []
    return [...(node.type === 'button' ? [node] : []), ...[node.props.children].flat(Infinity).flatMap(buttons)]
  }
  const render = () => { state.render(); return buttons(Picker(props)) }

  state.reset()
  render().find((button) => button.props.children[1]?.props?.children?.[0] === 'midnight').props.onClick()
  assert.deepEqual(previews, ['midnight'])
  const updated = render()
  assert.equal(updated.find((button) => button.props.children[1]?.props?.children?.[0] === 'midnight').props['aria-pressed'], true)
  updated.find((button) => button.props.children === 'Odayı tam önizle').props.onClick()
  assert.equal(roomShown, true)
  assert.deepEqual(previews, ['midnight', 'midnight'])
  assert.equal(tracked.saves, 0)
  await updated.find((button) => Array.isArray(button.props.children) && button.props.children.includes('Temayı uygula')).props.onClick()
  assert.deepEqual(applied, ['midnight'])

  state.reset()
  props.initialId = 'midnight'
  assert.equal(render().find((button) => button.props.children[1]?.props?.children?.[0] === 'midnight').props['aria-pressed'], true)
  render().find((button) => button.props.children[1]?.props?.children?.[0] === 'Varsayılan').props.onClick()
  assert.equal(previews.at(-1), null)
  assert.equal(tracked.saves, 0)
})
