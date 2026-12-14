import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const avatarStub = 'data:text/javascript,export function Avatar(){return null};export function isPhotoAvatarId(){return false}'
const memberSource = await readFile(new URL('../src/lib/roomMembers.ts', import.meta.url), 'utf8')
const memberCompiled = ts.transpileModule(memberSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const memberModule = `data:text/javascript;base64,${Buffer.from(memberCompiled).toString('base64')}`
const { listenerAccountId } = await import(memberModule)
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/avatars'", `from '${avatarStub}'`)
  .replace("from '../lib/roomMembers'", `from '${memberModule}'`)
const { CallPanel, RoomPeopleGrid } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const seatsSource = await readFile(new URL('../src/components/RoomSeats.tsx', import.meta.url), 'utf8')
const seatAvatarStub = 'data:text/javascript,export function Avatar(props){globalThis.seatAvatars?.push(props);return null};export function isPhotoAvatarId(){return false}'
const seatsCompiled = ts.transpileModule(seatsSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/avatars'", `from '${seatAvatarStub}'`)
  .replace("from '../lib/roomMembers'", `from '${memberModule}'`)
  .replace("from './CallPanel'", "from 'data:text/javascript,export function MediaElement(){return null}'")
const { RoomSeats } = await import(`data:text/javascript;base64,${Buffer.from(seatsCompiled).toString('base64')}`)

const me = { connectionId: 'me', displayName: 'Ben', accountId: 'one', mic: false, cam: false, isHost: true }
const other = { connectionId: 'other', displayName: 'Diğer', accountId: 'two', mic: false, cam: false, isHost: false }
const noop = () => {}

test('leave-seat control appears at the end of the dock only when available', () => {
  const props = {
    call: { cam: false, mic: true, streams: {}, previewOpen: false },
    members: [{ ...me, mic: true }], me: 'me', allowCamera: false, allowMicrophone: true,
  }
  assert.doesNotMatch(renderToStaticMarkup(createElement(CallPanel, props)), /leave-seat-button/)
  const markup = renderToStaticMarkup(createElement(CallPanel, { ...props, leaveSeat: { disabled: true, onClick: noop } }))
  assert.match(markup, /call-hint[^]*leave-seat-button[^>]*disabled=""[^>]*aria-label="Ses alanından ayrıl"[^>]*><svg/)
  assert.doesNotMatch(markup, />Kalk</)
})

test('private seats show the timer inside the occupied card and no leave button', () => {
  const markup = renderToStaticMarkup(createElement(RoomSeats, {
    seatCount: 2, members: [{ ...me, seatIndex: 0, expiresAt: 120000 }], me: 'me', privateRoom: true, onTakeSeat: noop, currentTime: 0,
  }))
  assert.equal((markup.match(/class="room-seat-item"/g) ?? []).length, 2)
  assert.match(markup, /room-seat occupied[^]*room-seat-details[^]*2:00[^]*room-seat-empty-content/)
  assert.match(markup, /room-seat-empty-content/)
  assert.doesNotMatch(markup, />Kalk</)
  assert.doesNotMatch(markup, /İlk uygun boş koltuğa oturursun/)
})

test('public and private seats render DJ avatars in the same card frame', () => {
  for (const privateRoom of [false, true]) {
    globalThis.seatAvatars = []
    const markup = renderToStaticMarkup(createElement(RoomSeats, {
      seatCount: 2,
      members: [{ ...me, seatIndex: 0, avatarId: 'dj-woman' }, { ...other, seatIndex: 1, avatarId: 'dj-man' }],
      me: 'me', privateRoom,
    }))
    assert.equal((markup.match(/class="room-seat-item"/g) ?? []).length, 2)
    assert.deepEqual(globalThis.seatAvatars.map(({ avatarId, fillFrame }) => ({ avatarId, fillFrame })), [
      { avatarId: 'dj-woman', fillFrame: true }, { avatarId: 'dj-man', fillFrame: true },
    ])
    delete globalThis.seatAvatars
  }
})

test('cinema-seated members do not appear in voice cards but keep their occupied voice seat', () => {
  const props = {
    seatCount: 2, members: [{ ...me, seatIndex: 0 }, { ...other, seatIndex: 1 }],
    me: 'me', privateRoom: true, onTakeSeat: noop,
  }
  const markup = renderToStaticMarkup(createElement(RoomSeats, { ...props, cinemaSeats: { me: 0 } }))
  assert.match(markup, /Koltuklar <span>2\/2/)
  assert.match(markup, /Film koltuğunda/)
  assert.doesNotMatch(markup, /Ben, mikrofon kapalı/)
  assert.match(markup, /Diğer, mikrofon kapalı/)
  assert.doesNotMatch(markup, /Otur<\/button>/)
  assert.match(renderToStaticMarkup(createElement(RoomSeats, props)), /Ben, mikrofon kapalı/)
})

function render(overrides = {}) {
  return renderToStaticMarkup(createElement(RoomPeopleGrid, {
    members: [me, other], me: 'me', selectedMemberId: 'other', onSelectMember: noop,
    canKick: false, isOwner: false, onKick: noop, onToggleModerator: noop, onAddFriend: noop,
    friendRequestsEnabled: true, friendIds: [], outgoingFriendIds: [], friendRequestBusy: null, friendsLoaded: true, canReport: false, onReport: noop,
    currentTime: 0, walletBalance: null, memberTimeExtensionPrice: null, myAccountId: 'one',
    onExtendTime: noop, extendingMemberId: null, canSendGifts: true, gifts: null, giftError: null,
    walletError: null, onRetryGifts: noop, onRetryWallet: noop, onSendGift: noop, sendingGiftTo: null,
    ...overrides,
  }))
}

test('pair participants cannot revoke each other’s media or management permissions', () => {
  const markup = render({
    isOwner: true, isOneToOne: true, canKick: true, canModerate: true, microphoneLocked: true,
    members: [me, { ...other, canKick: true, canUseCamera: true }],
    onToggleCameraPermission: noop, onToggleMicrophonePermission: noop, onSetMuted: noop,
  })
  assert.match(markup, /Oda yöneticisi/)
  assert.doesNotMatch(markup, /Moderatör yetkisini kaldır|Kamera iznini kaldır|Mikrofon kilit izni|Sustur/)
})

test('gift action stays visible while gifts and balance are loading or unavailable', () => {
  assert.match(render(), /aria-label="Hediye gönder"/)
  assert.match(render(), />Hediye gönder<\/span>/)
  assert.match(render({ giftError: 'Hata', walletError: 'Hata' }), /aria-label="Hediye gönder"/)
})

test('room participant cards remain visible without the heading and guidance', () => {
  const markup = render()
  assert.match(markup, /Ben, sen, mikrofon kapalı/)
  assert.match(markup, /Diğer, mikrofon kapalı/)
  assert.doesNotMatch(markup, /<h2>Odada olanlar|Diğer seçenekleri görmek için bir kişiye tıkla/)
  assert.doesNotMatch(render({ visibleMembers: [other] }), /<h2>Konuşanlar/)
})

test('listeners do not show a closed microphone status', () => {
  const markup = render({
    listenerMemberIds: ['other'],
    members: [me, { ...other, cam: true }],
  })
  assert.match(markup, /Ben, sen, mikrofon kapalı/)
  assert.doesNotMatch(markup, /Diğer, mikrofon kapalı/)
  assert.match(markup, /Diğer[^]*kamera açık/)
})

test('cinema-seated members are hidden only from the ordinary participant cards', () => {
  const markup = render({ cinemaSeats: { me: 0 }, selectedMemberId: null })
  assert.doesNotMatch(markup, /Ben, sen, mikrofon kapalı/)
  assert.match(markup, /Diğer, mikrofon kapalı/)
  assert.match(render({ selectedMemberId: null }), /Ben, sen, mikrofon kapalı/)
})

test('listener bots use ordinary participant cards and profile actions', () => {
  const markup = render({ guestsOpen: true, guests: [], additionalGuests: [{ id: 'listener-1', displayName: 'Luna123', avatarId: 'cat' }] })
  assert.match(markup, /Dinleyiciler <span>1<\/span>/)
  assert.match(markup, /Luna123/)
  assert.doesNotMatch(markup, /\bbot\b/i)
  assert.match(markup, /Luna123[^"]*profilini aç/)
  assert.match(render({ selectedMemberId: 'listener-1', additionalGuests: [{ id: 'listener-1', displayName: 'Luna123', avatarId: 'cat' }] }), /Arkadaş ekle/)
})

test('listener account IDs are formatted for friend requests and match the friends list', () => {
  const compact = 'aabbccdd11223344556677889900aabb'
  const canonical = 'aabbccdd-1122-3344-5566-77889900aabb'
  assert.equal(listenerAccountId(compact), canonical)
  assert.equal(listenerAccountId(canonical), canonical)
  const listener = { selectedMemberId: compact, additionalGuests: [{ id: compact, displayName: 'Ayşe', avatarId: 'cat' }] }
  assert.match(render(listener), /aria-label="Arkadaş ekle"/)
  assert.match(render({ ...listener, outgoingFriendIds: [canonical] }), /aria-label="Arkadaşlık isteği gönderildi"[^>]*disabled/)
  assert.match(render({ ...listener, friendIds: [canonical] }), /aria-label="Arkadaşsınız"[^>]*disabled/)
})

test('gift action is hidden for disabled gold, own profile and guest recipients', () => {
  assert.doesNotMatch(render({ canSendGifts: false }), /aria-label="Hediye gönder"/)
  assert.doesNotMatch(render({ selectedMemberId: 'me' }), /aria-label="Hediye gönder"/)
  assert.doesNotMatch(render({ myAccountId: 'two' }), /aria-label="Hediye gönder"/)
  assert.doesNotMatch(render({ members: [me, { ...other, isGuest: true }] }), /aria-label="Hediye gönder"/)
})

test('two-person room cards show only the closed microphone icon', () => {
  const markup = render({ showMicrophoneStatus: true, videoStreams: {}, speakingMembers: ['other'], members: [me, { ...other, mic: true }] })
  assert.match(markup, /class="room-seat-mic-indicator" role="img" aria-label="Mikrofon kapalı">🔇/)
  assert.match(markup, /class="room-person-card speaking"/)
  assert.doesNotMatch(markup, />🎙️/)
})

test('Taboo moderation actions are shown only for eligible profiles and managers', () => {
  const actions = { tabooPlayerIds: ['other'], onRemoveTabooPlayer: noop, onAllowTabooPlayer: noop }
  assert.match(render({ ...actions, canKick: true }), />Oyundan çıkar</)
  assert.doesNotMatch(render(actions), />Oyundan çıkar</)
  assert.doesNotMatch(render({ ...actions, canKick: true, members: [me, { ...other, isRoomOwner: true }] }), />Oyundan çıkar</)
  assert.match(render({ ...actions, isOwner: true, tabooPlayerIds: [], tabooBlockedAccounts: ['two'] }), /Tabu&#x27;ya katılmasına izin ver/)
  assert.doesNotMatch(render({ ...actions, canKick: true, tabooPlayerIds: [], tabooBlockedAccounts: ['two'] }), /katılmasına izin ver/)
})

test('mute action respects the manager and target roles', () => {
  const action = { canModerate: true, onSetMuted: noop }
  assert.match(render({ ...action, isOwner: true, members: [me, { ...other, canKick: true }] }), /aria-label="Mikrofonu sustur"/)
  assert.match(render({ ...action, members: [me, { ...other, isMuted: true }] }), /aria-label="Susturmayı kaldır"/)
  assert.doesNotMatch(render({ ...action, members: [me, { ...other, canInvite: true }] }), /aria-label="Mikrofonu sustur"/)
  assert.doesNotMatch(render({ ...action, isOwner: true, members: [me, { ...other, isRoomOwner: true }] }), /aria-label="Mikrofonu sustur"/)
  assert.doesNotMatch(render({ ...action, selectedMemberId: 'me' }), /aria-label="Mikrofonu sustur"/)
  assert.doesNotMatch(render({ ...action, canModerate: false }), /aria-label="Mikrofonu sustur"/)
})
