import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.roleTestState(...args)
  export const useEffect = (effect) => effect()
`)
const api = moduleUrl(`
  export const createCustomRole = (...args) => globalThis.roleTestApi.create(...args)
  export const getCustomRoles = (...args) => globalThis.roleTestApi.list(...args)
  export const setCustomRoleMenus = (...args) => globalThis.roleTestApi.setMenus(...args)
  export const setAccountCustomRoles = (...args) => globalThis.roleTestApi.set(...args)
`)
const permissions = moduleUrl(`export const ADMIN_SECTIONS = [['members', 'Üyeler'], ['social', 'Sosyal özellikler']]`)
const error = moduleUrl('export const TransientError = ({ children }) => children')
const badgeSource = await readFile(new URL('../src/components/RoleBadge.tsx', import.meta.url), 'utf8')
const badge = moduleUrl(ts.transpileModule(badgeSource, { compilerOptions: {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} }).outputText.replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`))
async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText
    .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
    .replace("from 'react'", `from '${react}'`)
    .replace("from '../lib/api'", `from '${api}'`)
    .replace("from '../lib/adminPermissions'", `from '${permissions}'`)
    .replace("from './TransientError'", `from '${error}'`)
    .replace("from './RoleBadge'", `from '${badge}'`)
  return import(moduleUrl(compiled))
}
const { AdminCustomRoles } = await load('../src/components/AdminCustomRoles.tsx')
const { AdminMemberRoles } = await load('../src/components/AdminMemberRoles.tsx')
const { RoleBadge } = await import(badge)

function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean)
  if (!node || typeof node !== 'object') return undefined
  return predicate(node) ? node : find(node.props?.children, predicate)
}

function states(initialValues) {
  const values = [...initialValues]
  let index = 0
  globalThis.roleTestState = (initialValue) => {
    const position = index++
    if (values[position] === undefined) values[position] = typeof initialValue === 'function' ? initialValue() : initialValue
    return [values[position], (next) => {
      values[position] = typeof next === 'function' ? next(values[position]) : next
    }]
  }
  return () => { index = 0 }
}

test('creating a role sends the trimmed name', async () => {
  const calls = []
  globalThis.roleTestApi = {
    create: async (name, color) => { calls.push(['create', name, color]); return { id: 'a', name, color } },
    list: async () => [],
  }
  states([[], '  Destek  ', '#64748b', false, false, 0, null])
  const tree = AdminCustomRoles()
  await tree.props.children[2].props.onSubmit({ preventDefault() {} })
  assert.deepEqual(calls, [['create', 'Destek', '#64748b']])
})

test('role menu editor saves the selected menus for the role', async () => {
  const role = { id: 'a', name: 'Destek', color: '#123456', menus: ['members'] }
  const calls = []
  globalThis.roleTestApi = {
    list: async () => [role],
    setMenus: async (id, menus) => { calls.push([id, menus]); return { ...role, menus } },
  }
  const rerender = states([[role], '', '#64748b', false, false, 0, null])
  let tree = AdminCustomRoles()
  find(tree, (node) => node.type === 'button' && node.props.children === 'Menüleri düzenle').props.onClick()
  rerender()
  tree = AdminCustomRoles()
  find(tree, (node) => node.type === 'input' && node.props.type === 'checkbox' && !node.props.checked).props.onChange({ target: { checked: true } })
  rerender()
  tree = AdminCustomRoles()
  find(tree, (node) => node.type === 'button' && node.props.children === 'Yetkileri kaydet').props.onClick()
  await new Promise(setImmediate)
  assert.deepEqual(calls, [['a', ['members', 'social']]])
})

test('saving user roles sends selected IDs and closes only after success', async () => {
  const calls = []
  const roles = [
    { id: 'a', name: 'Destek', color: '#123456' },
    { id: 'b', name: 'Moderatör', color: '#654321' },
  ]
  globalThis.roleTestApi = { set: async (...args) => { calls.push(args) } }
  const rerender = states([['a'], false, null])
  let closed = false
  const props = { member: { id: 'user', displayName: 'Ada', roles: [roles[0]] }, roles, open: true, onOpen: () => {}, onClose: () => {}, onSaved: () => { closed = true } }
  let tree = AdminMemberRoles(props)
  const option = find(tree, (node) => node.type === 'input' && node.props.checked === false)
  option.props.onChange({ target: { checked: true } })
  rerender()
  tree = AdminMemberRoles(props)
  await find(tree, (node) => node.type === 'button' && node.props.children === 'Kaydet').props.onClick()
  assert.deepEqual(calls, [['user', ['a', 'b']]])
  assert.equal(closed, true)
})

test('a failed role assignment leaves the editor open', async () => {
  globalThis.roleTestApi = { set: async () => { throw new Error('Kayıt başarısız') } }
  const roles = [{ id: 'a', name: 'Destek', color: '#123456' }]
  const rerender = states([['a'], false, null])
  let closed = false
  const props = { member: { id: 'user', displayName: 'Ada', roles }, roles, open: true, onOpen: () => {}, onClose: () => {}, onSaved: () => { closed = true } }
  let tree = AdminMemberRoles(props)
  await find(tree, (node) => node.type === 'button' && node.props.children === 'Kaydet').props.onClick()
  rerender()
  tree = AdminMemberRoles(props)
  assert.equal(closed, false)
  assert.equal(find(tree, (node) => node.type === 'button' && node.props.children === 'Yetki ver').props['aria-expanded'], true)
  assert.equal(find(tree, (node) => node.type === 'button' && node.props.children === 'Kaydet').props.disabled, false)
})

test('cancelling discards unsaved role changes', () => {
  const roles = [{ id: 'a', name: 'Destek', color: '#123456' }, { id: 'b', name: 'Ekip', color: '#eeeeee' }]
  const rerender = states([['a'], false, null])
  let closed = false
  const props = { member: { id: 'user', displayName: 'Ada', roles: [roles[0]] }, roles, open: true,
    onOpen: () => {}, onClose: () => { closed = true }, onSaved: () => {} }
  let tree = AdminMemberRoles(props)
  find(tree, (node) => node.type === 'input' && !node.props.checked).props.onChange({ target: { checked: true } })
  rerender()
  tree = AdminMemberRoles(props)
  find(tree, (node) => node.type === 'button' && node.props.children === 'Vazgeç').props.onClick()
  rerender()
  tree = AdminMemberRoles(props)
  assert.equal(closed, true)
  assert.ok(find(tree, (node) => node.type === 'input' && !node.props.checked))
})

test('role badge uses readable text on light and dark colors', () => {
  assert.equal(RoleBadge({ role: { name: 'A', color: '#ffffff' } }).props.style['--role-text'], '#000')
  assert.equal(RoleBadge({ role: { name: 'B', color: '#000000' } }).props.style['--role-text'], '#fff')
})
