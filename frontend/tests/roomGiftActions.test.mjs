import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const avatarStub = 'data:text/javascript,export function Avatar(){return null}'
const nameStub = 'data:text/javascript,export function privateMemberName(member){return member.displayName}'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/avatars'", `from '${avatarStub}'`)
  .replace("from '../lib/roomMembers'", `from '${nameStub}'`)
const { RoomPeopleGrid } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const me = { connectionId: 'me', displayName: 'Ben', accountId: 'one', mic: false, cam: false, isHost: true }
const other = { connectionId: 'other', displayName: 'Diğer', accountId: 'two', mic: false, cam: false, isHost: false }
const noop = () => {}
function render(overrides = {}) {
  return renderToStaticMarkup(createElement(RoomPeopleGrid, {
    members: [me, other], me: 'me', selectedMemberId: 'other', onSelectMember: noop,
    canKick: false, isOwner: false, onKick: noop, onToggleModerator: noop, onAddFriend: noop,
    friendRequestsEnabled: true, friendIds: [], friendsLoaded: true, canReport: false, onReport: noop,
    currentTime: 0, walletBalance: null, memberTimeExtensionPrice: null, myAccountId: 'one',
    onExtendTime: noop, extendingMemberId: null, canSendGifts: true, gifts: null, giftError: null,
    walletError: null, onRetryGifts: noop, onRetryWallet: noop, onSendGift: noop, sendingGiftTo: null,
    ...overrides,
  }))
}

test('gift action stays visible while gifts and balance are loading or unavailable', () => {
  assert.match(render(), /aria-label="Hediye gönder"/)
  assert.match(render(), />Hediye gönder<\/span>/)
  assert.match(render({ giftError: 'Hata', walletError: 'Hata' }), /aria-label="Hediye gönder"/)
})

test('gift action is hidden for disabled gold, own profile and guest recipients', () => {
  assert.doesNotMatch(render({ canSendGifts: false }), /aria-label="Hediye gönder"/)
  assert.doesNotMatch(render({ selectedMemberId: 'me' }), /aria-label="Hediye gönder"/)
  assert.doesNotMatch(render({ myAccountId: 'two' }), /aria-label="Hediye gönder"/)
  assert.doesNotMatch(render({ members: [me, { ...other, isGuest: true }] }), /aria-label="Hediye gönder"/)
})
