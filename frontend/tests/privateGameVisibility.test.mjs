import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.visibilityHooks.useState(...args)
  export const useEffect = () => {}
`)
const api = moduleUrl(`
  export const setPrivateGameRoomVisibility = (...args) => globalThis.visibilityApi(...args)
  export const getGameVisibility=()=>{},getMemoryMatchSettings=()=>{},getOkey101Settings=()=>{},
    getPrivateGamesRoomVisibility=()=>{},getPrivateTeamGameTariffs=()=>{},setGameVisibility=()=>{},
    setMemoryMatchSettings=()=>{},setOkey101Settings=()=>{},setPrivateTeamGameTariffs=()=>{}
`)
const games = moduleUrl("export const GAMES=[{id:'backgammon',name:'Tavla'}], PRIVATE_TEAM_GAME_IDS=[]")
const components = moduleUrl('export const TransientError=()=>null, AdminTabooCards=()=>null, GameIcon=()=>null')
const source = await readFile(new URL('../src/components/AdminGames.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/api'", `from '${api}'`)
  .replace("from '../lib/games'", `from '${games}'`)
  .replace("from './TransientError'", `from '${components}'`)
  .replace("from './AdminTabooCards'", `from '${components}'`)
  .replace("from './GameIcon'", `from '${components}'`)
const { AdminGames } = await import(moduleUrl(compiled))

function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean)
  if (!node || typeof node !== 'object') return undefined
  return predicate(node) ? node : find(node.props?.children, predicate)
}

test('admin changes all room types or one category independently for each game', async () => {
  const all = { pair: true, publicGroup: true, privateGroup: true }
  const values = [{ backgammon: true }, { backgammon: { ...all }, 'truth-or-dare': { ...all } }, {}, {}, null, null, false]
  let index = 0
  globalThis.visibilityHooks = {
    useState() {
      const current = index++
      return [values[current], (next) => { values[current] = typeof next === 'function' ? next(values[current]) : next }]
    },
  }
  const calls = []
  globalThis.visibilityApi = async (id, value) => { calls.push([id, value]); return value }
  const render = () => { index = 0; return AdminGames() }
  const checkbox = (tree, game, label) => {
    const fieldset = find(tree, (node) => node.type === 'fieldset' && node.props.children[0].props.children === game)
    return find(fieldset, (node) => node.type === 'label' && node.props.children[1].trim() === label).props.children[0]
  }
  let tree = render()
  checkbox(tree, 'Doğruluk Cesaretlik', 'Tüm özel odalar').props.onChange({ target: { checked: false } })
  await new Promise(setImmediate)
  assert.deepEqual(calls.at(-1), ['truth-or-dare', { pair: false, publicGroup: false, privateGroup: false }])
  tree = render()
  checkbox(tree, 'Doğruluk Cesaretlik', 'İkili özel odalar').props.onChange({ target: { checked: true } })
  await new Promise(setImmediate)
  tree = render()
  assert.deepEqual(calls.at(-1), ['truth-or-dare', { pair: true, publicGroup: false, privateGroup: false }])
  assert.equal(checkbox(tree, 'Doğruluk Cesaretlik', 'Tüm özel odalar').props['aria-checked'], 'mixed')
  assert.equal(checkbox(tree, 'Tavla', 'Tüm özel odalar').props.checked, true)
  delete globalThis.visibilityHooks
  delete globalThis.visibilityApi
})
