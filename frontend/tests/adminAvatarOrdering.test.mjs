import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.avatarOrderHooks.useState(...args)
  export const useRef = (...args) => globalThis.avatarOrderHooks.useRef(...args)
`)
const api = moduleUrl(`
  export const setAvatarGroupOrder = (...args) => globalThis.avatarOrderApi(...args)
  export const removeAdminAvatar = () => {}
  export const renameAdminAvatar = (...args) => globalThis.avatarOrderRename(...args)
  export const saveAvatarGroup = () => {}
  export const setAvatarOptions = () => {}
  export const uploadAdminAvatar = () => {}
`)
const avatars = moduleUrl(`
  export const AVATAR_OPTIONS = []
  export const DEFAULT_AVATAR_ID = 'default-profile'
  export const Avatar = () => null
  export const useAvatarSettings = () => globalThis.avatarOrderSettings
`)
const themes = moduleUrl(`export const useRoomThemes = () => ({ catalog: { themes: [] }, error: null, refresh() {} })`)
const image = moduleUrl(`export const prepareAvatarImage = async (file) => file`)
const transient = moduleUrl(`export const TransientError = ({ children }) => children`)
const source = await readFile(new URL('../src/components/AdminAvatars.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from './TransientError'", `from '${transient}'`)
  .replace("from '../lib/api'", `from '${api}'`)
  .replace("from '../lib/Avatar'", `from '${avatars}'`)
  .replace("from '../lib/avatars'", `from '${avatars}'`)
  .replace("from '../lib/roomThemes'", `from '${themes}'`)
  .replace("from '../lib/prepareAvatarImage'", `from '${image}'`)
const { AdminAvatars } = await import(moduleUrl(compiled))

function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean)
  if (!node || typeof node !== 'object') return undefined
  return predicate(node) ? node : find(node.props?.children, predicate)
}

test('admin can move a category and is shown an error if saving fails', async () => {
  const values = []
  let index = 0
  globalThis.avatarOrderHooks = {
    useState(initial) {
      const current = index++
      if (!(current in values)) values[current] = initial
      return [values[current], (next) => { values[current] = next }]
    },
    useRef(initial) { const current = index++; return values[current] ??= { current: initial } },
  }
  let refreshed = 0
  globalThis.avatarOrderSettings = {
    removed: {}, customAvatars: [], options: {}, error: null,
    groups: [{ id: 'general', name: 'Genel' }, { id: 'special', name: 'Özel', hidden: true }],
    refresh: async () => { refreshed++ },
  }
  const calls = []
  globalThis.avatarOrderApi = async (ids) => { calls.push(ids); if (calls.length === 2) throw new Error('Kaydedilemedi') }
  const render = () => { index = 0; return AdminAvatars() }
  const button = (tree, label) => find(tree, (node) => node.type === 'button' && node.props['aria-label'] === label)
  try {
    let tree = render()
    assert.equal(button(tree, 'Genel grubunu yukarı taşı').props.disabled, true)
    assert.equal(button(tree, 'Özel grubunu aşağı taşı').props.disabled, true)
    button(tree, 'Özel grubunu yukarı taşı').props.onClick()
    await new Promise(setImmediate)
    assert.deepEqual(calls[0], ['special', 'general'])
    assert.equal(refreshed, 1)
    tree = render()
    assert.ok(find(tree, (node) => node.props?.role === 'status'))
    button(tree, 'Genel grubunu aşağı taşı').props.onClick()
    await new Promise(setImmediate)
    tree = render()
    assert.ok(find(tree, (node) => node.props?.role === 'alert'))
    assert.equal(refreshed, 2)
  } finally {
    delete globalThis.avatarOrderHooks
    delete globalThis.avatarOrderSettings
    delete globalThis.avatarOrderApi
  }
})

test('admin can rename an uploaded avatar', async () => {
  const values = []
  let index = 0
  globalThis.avatarOrderHooks = {
    useState(initial) {
      const current = index++
      if (!(current in values)) values[current] = initial
      return [values[current], (next) => { values[current] = typeof next === 'function' ? next(values[current]) : next }]
    },
    useRef(initial) { const current = index++; return values[current] ??= { current: initial } },
  }
  globalThis.avatarOrderSettings = {
    removed: {}, customAvatars: [{ id: 'upload-0123456789abcdef0123456789abcdef', name: 'Eski ad' }],
    options: {}, error: null, groups: [], refresh: async () => {},
  }
  globalThis.window = { dispatchEvent() {} }
  const calls = []
  globalThis.avatarOrderRename = async (...args) => { calls.push(args); return { id: args[0], name: args[1] } }
  const render = () => { index = 0; return AdminAvatars() }
  try {
    let tree = render()
    const input = find(tree, (node) => node.type === 'input' && node.props['aria-label'] === 'Eski ad yeni adı')
    input.props.onChange({ target: { value: 'Yeni avatar adı' } })
    tree = render()
    const save = find(tree, (node) => node.type === 'button' && node.props.children === 'Adı güncelle')
    assert.equal(save.props.disabled, false)
    save.props.onClick()
    await new Promise(setImmediate)
    assert.deepEqual(calls, [['upload-0123456789abcdef0123456789abcdef', 'Yeni avatar adı']])
  } finally {
    delete globalThis.avatarOrderHooks
    delete globalThis.avatarOrderSettings
    delete globalThis.avatarOrderRename
    delete globalThis.window
  }
})
