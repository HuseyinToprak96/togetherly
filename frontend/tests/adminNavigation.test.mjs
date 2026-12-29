import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
const permissions = ts.transpileModule(await readFile(new URL('../src/lib/adminPermissions.ts', import.meta.url), 'utf8'),
  { compilerOptions: options }).outputText
const react = moduleUrl(`export const useState = (...args) => globalThis.adminNavigationUseState(...args)`)
const source = await readFile(new URL('../src/components/AdminNavigation.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: options }).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/adminPermissions'", `from '${moduleUrl(permissions)}'`)
const { AdminNavigation } = await import(moduleUrl(compiled))

function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean)
  if (!node || typeof node !== 'object') return undefined
  return predicate(node) ? node : find(node.props?.children, predicate)
}

test('grouped navigation honors permissions, supports toggling and follows the selected section', () => {
  let state = null
  globalThis.adminNavigationUseState = () => [state, (value) => { state = value }]
  const allowedSections = [['members', 'Üyeler'], ['avatars', 'Avatarlar']]
  const selected = []
  const render = (section = 'members', busy = false) =>
    AdminNavigation({ allowedSections, section, busy, onNavigate: (next) => selected.push(next) })
  const toggle = (tree, label) => find(tree, (node) => node.props?.className?.startsWith('admin-navigation-group-toggle') &&
    node.props.children[0].props.children === label)
  try {
    let tree = render()
    assert.equal(toggle(tree, 'Üyeler ve hesaplar').props['aria-expanded'], true)
    assert.equal(toggle(tree, 'Görünüm').props['aria-expanded'], false)
    assert.equal(toggle(tree, 'Moderasyon'), undefined)
    toggle(tree, 'Görünüm').props.onClick()
    tree = render()
    assert.equal(toggle(tree, 'Görünüm').props['aria-expanded'], true)
    assert.equal(toggle(tree, 'Üyeler ve hesaplar').props['aria-expanded'], false)
    find(tree, (node) => node.props?.['data-audit-action'] === 'section-avatars').props.onClick()
    assert.deepEqual(selected, ['avatars'])
    tree = render('avatars')
    assert.equal(toggle(tree, 'Görünüm').props['aria-expanded'], true)
    assert.equal(find(tree, (node) => node.props?.['data-audit-action'] === 'section-avatars').props['aria-current'], 'page')
    const select = find(render('avatars', true), (node) => node.type === 'select')
    assert.equal(select.props.disabled, true)
    find(render(), (node) => node.type === 'select').props.onChange({ target: { value: 'avatars' } })
    assert.deepEqual(selected, ['avatars', 'avatars'])
    toggle(tree, 'Görünüm').props.onClick()
    assert.equal(toggle(render('avatars'), 'Görünüm').props['aria-expanded'], false)
  } finally {
    delete globalThis.adminNavigationUseState
  }
})

test('daily tasks are a separately selectable feature menu', () => {
  globalThis.adminNavigationUseState = () => [null, () => {}]
  const selected = []
  try {
    const tree = AdminNavigation({
      allowedSections: [['social', 'Sosyal özellikler'], ['daily-tasks', 'Günlük görevler']],
      section: 'social', busy: false, onNavigate: (next) => selected.push(next),
    })
    const item = find(tree, (node) => node.props?.['data-audit-action'] === 'section-daily-tasks')
    assert.ok(item)
    item.props.onClick()
    assert.deepEqual(selected, ['daily-tasks'])
  } finally {
    delete globalThis.adminNavigationUseState
  }
})

test('new member badge count is shown in the members navigation entry', () => {
  globalThis.adminNavigationUseState = () => [null, () => {}]
  try {
    const tree = AdminNavigation({
      allowedSections: [['members', 'Üyeler']],
      section: 'overview',
      busy: false,
      membersBadgeCount: 2,
      onNavigate: () => {},
    })
    const members = find(tree, (node) => node.props?.['data-audit-action'] === 'section-members')
    assert.equal(members.props.children, 'Üyeler 2')
  } finally {
    delete globalThis.adminNavigationUseState
  }
})
