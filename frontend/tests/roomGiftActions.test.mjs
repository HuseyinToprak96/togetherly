import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { iconsModule } from './helpers/icons.mjs'
import { reportedOverlayModule } from './helpers/reportedOverlay.mjs'

const source = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const roomSource = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const useRoomSource = await readFile(new URL('../src/lib/useRoom.ts', import.meta.url), 'utf8')
const roomHubSource = await readFile(new URL('../../backend/WatchTogether.Api/Hubs/RoomHub.cs', import.meta.url), 'utf8')
const stylesSource = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const avatarStub = 'data:text/javascript,export const DEFAULT_AVATAR_ID="default";export function Avatar(){return null};export function isPhotoAvatarId(){return false};export function avatarIdForDisplay(id){return id};export function useAvatarSettings(){return {removed:{},options:{}}}'
const themeStub = 'data:text/javascript,export function roomThemeStyle(){return undefined};export function useRoomThemes(){return {catalog:null}}'
const memberSource = await readFile(new URL('../src/lib/roomMembers.ts', import.meta.url), 'utf8')
const memberCompiled = ts.transpileModule(memberSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const memberModule = `data:text/javascript;base64,${Buffer.from(memberCompiled).toString('base64')}`
const errorSource = await readFile(new URL('../src/lib/errorPresentation.ts', import.meta.url), 'utf8')
const errorCompiled = ts.transpileModule(errorSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const errorModule = `data:text/javascript;base64,${Buffer.from(errorCompiled).toString('base64')}`
const { listenerAccountId, privateMemberName, privateMemberRole } = await import(memberModule)
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from './TransientError'", "from 'data:text/javascript,export function TransientError({children}){return children}'")
  .replace("from '../lib/errorPresentation'", `from '${errorModule}'`)
  .replace("from '../lib/Avatar'", `from '${avatarStub}'`)
  .replace("from '../lib/avatars'", `from '${avatarStub}'`)
  .replace("from '../lib/roomMembers'", `from '${memberModule}'`)
  .replace("from '../lib/roomThemes'", `from '${themeStub}'`)
  .replace("from './RoomLikeReaction'", "from 'data:text/javascript,export function RoomLikeButton(){return null};export function RoomLikeCount(){return null};export function RoomLikeEffects(){return null}'")
  .replace("from './Icons'", `from '${iconsModule}'`)
  .replace("from './ReportedOverlay'", `from '${reportedOverlayModule}'`)
  .replace("from './PairCameraExpand'", "from 'data:text/javascript,export function PairCameraExpand(){return null}'")
const { CallPanel, RoomPeopleGrid, RoomGiftEffects } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const giftsSource = await readFile(new URL('../src/lib/roomGifts.ts', import.meta.url), 'utf8')
const giftsCompiled = ts.transpileModule(giftsSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { applyRoomGift } = await import(`data:text/javascript;base64,${Buffer.from(giftsCompiled).toString('base64')}`)
const reactionsSource = await readFile(new URL('../src/components/RoomLikeReaction.tsx', import.meta.url), 'utf8')
const reactionsCompiled = ts.transpileModule(reactionsSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
const reactionsModule = `data:text/javascript;base64,${Buffer.from(reactionsCompiled).toString('base64')}`
const reactionsStub = "from 'data:text/javascript,export function RoomLikeButton(){return null};export function RoomLikeCount(){return null};export function RoomLikeEffects(){return null}'"
const { RoomPeopleGrid: RoomPeopleGridWithLikes } = await import(`data:text/javascript;base64,${Buffer.from(compiled.replace(reactionsStub, `from '${reactionsModule}'`)).toString('base64')}`)
const seatsSource = await readFile(new URL('../src/components/RoomSeats.tsx', import.meta.url), 'utf8')
const seatAvatarStub = 'data:text/javascript,export function Avatar(props){globalThis.seatAvatars?.push(props);return null};export function isPhotoAvatarId(){return false}'
const seatsCompiled = ts.transpileModule(seatsSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/Avatar'", `from '${seatAvatarStub}'`)
  .replace("from '../lib/avatars'", `from '${seatAvatarStub}'`)
  .replace("from '../lib/roomMembers'", `from '${memberModule}'`)
  .replace("from './CallPanel'", "from 'data:text/javascript,export function MediaElement(){return null};export function RoomGiftEffects(){return null}'")
  .replace("from './RoomLikeReaction'", "from 'data:text/javascript,export function RoomLikeButton(){return null};export function RoomLikeCount(){return null};export function RoomLikeEffects(){return null}'")
  .replace("from './Icons'", `from '${iconsModule}'`)
  .replace("from './ReportedOverlay'", `from '${reportedOverlayModule}'`)
const { RoomSeats } = await import(`data:text/javascript;base64,${Buffer.from(seatsCompiled).toString('base64')}`)

test('reported and locally muted public seat profiles show independent status indicators', () => {
  const member = { connectionId: 'other', accountId: 'account', displayName: 'Deniz', seatIndex: 0 }
  const render = (reported, muted) => renderToStaticMarkup(createElement(RoomSeats, {
    seatCount: 1, members: [member], me: 'self',
    reportedAccountIds: new Set(reported ? ['account'] : []),
    locallyMutedAccountIds: new Set(muted ? ['account'] : []),
  }))
  assert.doesNotMatch(render(false, false), /reported-profile-overlay/)
  assert.match(render(true, false), /aria-label="Raporlanan kişi"/)
  assert.match(render(false, true), /aria-label="Susturdun"/)
  assert.match(render(true, true), /aria-label="Raporlanan kişi, Susturdun"/)
})

test('private rooms show guest, moderator, and founder roles', () => {
  assert.equal(privateMemberName({ displayName: 'Kurucu', isRoomOwner: true, canKick: true }), 'Kurucu (Kurucu)')
  assert.equal(privateMemberName({ displayName: 'Elif', isRoomOwner: false, canKick: true }), 'Elif (Moderatör)')
  assert.equal(privateMemberName({ displayName: 'Deniz' }), 'Deniz (Misafir)')
  assert.equal(privateMemberRole({ isRoomOwner: true }), 'Kurucu')
  assert.equal(privateMemberRole({ canInvite: true }), 'Moderatör')
  assert.equal(privateMemberRole({}), 'Misafir')
})

test('profile gold tip is one gold, reuses an operation on retry, and confirms without hiding the profile', () => {
  assert.match(source, /canSendGoldTip = canSendGifts[\s\S]*members\.some/)
  assert.match(source, /await onSendGoldTip\(connectionId\)[\s\S]*1500[\s\S]*500/)
  assert.match(source, /1 altın gönderildi/)
  assert.match(roomSource, /togetherly:gold-tip:[\s\S]*sessionStorage\.getItem\(operationKey\) \?\? crypto\.randomUUID\(\)/)
  assert.match(roomHubSource, /SendGoldTip\(string targetConnectionId, Guid operationId\)[\s\S]*SendGiftAsync\(senderId, target\.AccountId!\.Value, 1, 0/)
  assert.match(roomSource, /catch \(error\) \{\s*setSocialError\(errorMessage\(error\)\)/)
  assert.match(useRoomSource, /if \(method !== 'SendGoldTip' && method !== 'PlaceGoldWheelBet'\) setError\(errorMessage\(e\)\)/)
})

test('gift stays on the hair and is broadcast for the recipient', () => {
  const giftTypes = ['rocket', 'galaxy', 'trophy', 'crown', 'castle', 'planet', 'diamond', 'butterfly', 'rainbow', 'star', 'moon', 'heart', 'clover', 'cupcake', 'flower', 'coffee', 'music', 'cherry', 'sun', 'sparkle', 'gold']
  assert.match(source, /room-gift-effect/)
  for (const giftType of giftTypes) {
    assert.match(source, new RegExp(`room-gift-effect--\\$\\{effect\\.giftId\\}`))
    assert.ok(stylesSource.includes(`.room-gift-effect--${giftType} { --gift-glow:`))
    const animationName = giftType === 'rocket' ? 'rocket-spin' : giftType
    const keyframeName = giftType === 'rocket' ? 'rocket-flight' : giftType
    assert.ok(stylesSource.includes(`.room-gift-effect--${giftType} > .room-gift-${giftType === 'gold' ? 'effect-gold' : 'art'} { animation: room-gift-${animationName} `))
    assert.ok(stylesSource.includes(`@keyframes room-gift-${keyframeName} {`))
  }
  const rocketStyle = stylesSource.match(/\.room-gift-effect--rocket \{([^}]*)\}/)?.[1]
  assert.ok(rocketStyle)
  assert.doesNotMatch(rocketStyle, /\btop\s*:/)
  assert.match(rocketStyle, /animation: room-gift-rocket-flight 1\.6s/)
  assert.match(stylesSource, /@keyframes room-gift-rocket-flight \{[\s\S]*translate\(calc\(-50% - 105px\), calc\(-50% \+ 58px\)\)[\s\S]*translate\(-50%, -50%\)/)
  assert.match(stylesSource, /\.room-gift-effect--rocket::after \{[^}]*repeating-conic-gradient/)
  assert.match(stylesSource, /@keyframes room-gift-rocket-impact \{[\s\S]*opacity: 1; transform: scale\(1\.2\)/)
  assert.match(stylesSource, /@keyframes room-gift-echo-burst \{[\s\S]*100% \{ opacity: 0;/)
  assert.match(stylesSource, /\.room-gift-effect \{[^}]*top:\s*15%;\s*left:\s*50%;\s*width:\s*min\(36px,\s*26%\)/)
  assert.match(stylesSource, /\.room-gift-effect \{[^}]*animation:\s*room-gift-settle/)
  assert.match(stylesSource, /\.room-gift-effect \{[^}]*animation:\s*room-gift-settle 1\.1s/)
  assert.match(stylesSource, /@keyframes room-gift-settle \{[\s\S]*scale\(3\.05\)[\s\S]*scale\(2\.2\)[\s\S]*scale\(2\.5\)[\s\S]*scale\(1\)/)
  assert.match(stylesSource, /@keyframes room-gift-halo/)
  assert.match(roomHubSource, /SetMemberGift\(targetConnectionId, target\.AccountId!\.Value, gift\.Id\)/)
  assert.match(roomSource, /roomGiftEffects/)
})

test('a newer gift replaces only the recipient’s gift, including delayed join events', () => {
  const first = { id: '1', targetConnectionId: 'other', giftId: 'heart', revision: 1 }
  const second = { id: '2', targetConnectionId: 'other', giftId: 'crown', revision: 3 }
  const another = { id: '3', targetConnectionId: 'third', giftId: 'star', revision: 2 }
  const latest = [first, another, second, first].reduce(applyRoomGift, [])
  assert.deepEqual(latest, [another, second])
  const markup = renderToStaticMarkup(createElement(RoomGiftEffects, { effects: latest, targetConnectionId: 'other' }))
  assert.equal((markup.match(/class="room-gift-effect(?: |")/g) ?? []).length, 1)
  assert.doesNotMatch(markup, /class="room-gift-echo"/)
  assert.match(markup, /room-gift-effect--crown/)
  assert.match(markup, /M8 20 18 29 32 12/)
})

test('only stars multiply; other gifts use themed particles while the rocket uses its impact', () => {
  const giftMarkup = (giftId) => renderToStaticMarkup(createElement(RoomGiftEffects, {
    effects: [{ id: 'gift', targetConnectionId: 'target', giftId, revision: 1 }],
    targetConnectionId: 'target',
  }))
  const star = giftMarkup('star')
  assert.equal((star.match(/class="room-gift-echo"/g) ?? []).length, 6)
  assert.doesNotMatch(star, /room-gift-particle/)
  const rocket = giftMarkup('rocket')
  assert.doesNotMatch(rocket, /room-gift-echo|room-gift-particle/)
  for (const [giftId, motion, symbol] of [
    ['coffee', 'rise', '〰'], ['music', 'rise', '♪'], ['flower', 'fall', '❀'],
    ['planet', 'orbit', '✧'], ['trophy', 'fall', '🎊'], ['heart', 'rise', '♥'],
  ]) {
    const markup = giftMarkup(giftId)
    assert.doesNotMatch(markup, /room-gift-echo/)
    assert.match(markup, new RegExp(`room-gift-particle--${motion}`))
    assert.ok(markup.includes(symbol))
  }
})
const me = { connectionId: 'me', displayName: 'Ben', accountId: 'one', mic: false, cam: false, isHost: true }
const other = { connectionId: 'other', displayName: 'Diğer', accountId: 'two', mic: false, cam: false, isHost: false }
const noop = () => {}

test('private room shows a disabled heart for the current account and an active heart for the other member', () => {
  const markup = renderToStaticMarkup(createElement(RoomPeopleGridWithLikes, {
    members: [me, other, { ...me, connectionId: 'other-connection' }],
    me: 'me', myAccountId: 'one', selectedMemberId: null, onSelectMember: noop,
    videoStreams: {}, connected: true, onLikeMember: noop, likeCounts: { me: 2, other: 1 },
  }))
  const hearts = [...markup.matchAll(/<button[^>]*class="room-like-button[^"]*"[^>]*>/g)].map((match) => match[0])
  assert.equal(hearts.length, 3)
  assert.match(hearts[0], /2 beğeni\. Kendini beğenemezsin\./)
  assert.match(hearts[0], /disabled=""/)
  assert.match(hearts[1], /1 beğeni\. Kalbe tıklayarak beğen/)
  assert.doesNotMatch(hearts[1], /disabled/)
  assert.match(hearts[2], /disabled=""/)
  assert.equal((markup.match(/class="room-like-button(?: liked)? has-count"/g) ?? []).length, 3)
})

test('public listener cards show a heart and count without offering a like action', () => {
  const markup = renderToStaticMarkup(createElement(RoomPeopleGridWithLikes, {
    members: [other], me: 'me', myAccountId: 'one', selectedMemberId: null, onSelectMember: noop,
    listenerMemberIds: ['other'], connected: true, onLikeMember: noop, likeCounts: { other: 23 },
  }))
  assert.doesNotMatch(markup, /class="room-like-button/)
  assert.match(markup, /class="room-like-count" aria-label="23 beğeni"><svg[^>]*>[\s\S]*<\/svg>23<\/span>/)
})

test('public account moderation appears only for other real account members when the admin callback is supplied', () => {
  const renderProfile = (overrides = {}) => render({ additionalGuests: [{ id: 'bot', displayName: 'Bot', avatarId: 'fox' }], ...overrides })
  assert.doesNotMatch(renderProfile(), /Public oda engeli/)
  const banMarkup = renderProfile({ onPublicBan: noop })
  assert.match(banMarkup, /class="member-action icon-only action-remove" aria-label="Public oda engeli" title="Public oda engeli"[^>]*><svg/)
  assert.doesNotMatch(banMarkup, />Public oda engeli<\/button>/)
  for (const selectedMemberId of ['me', 'bot'])
    assert.doesNotMatch(renderProfile({ onPublicBan: noop, selectedMemberId }), /Public oda engeli/)
  assert.doesNotMatch(renderProfile({ onPublicBan: noop, members: [me, { ...other, accountId: null }] }), /Public oda engeli/)
})

test('friend add icon is placed beside the profile like count, not in the action row', () => {
  const markup = render()
  const likeCount = markup.indexOf('room-person-sheet-like-count')
  const friendAction = markup.indexOf('room-person-sheet-friend')
  const actionRow = markup.indexOf('class="room-person-actions"')
  assert.ok(likeCount >= 0 && friendAction > likeCount && actionRow > friendAction)
  assert.match(markup, /room-person-sheet-like-line[^]*room-person-sheet-friend[^]*aria-label="Arkadaş ekle"/)
  assert.doesNotMatch(markup.slice(actionRow), /aria-label="Arkadaş ekle"/)
})

test('room card action shows no ticket until the available card options are opened', () => {
  const markup = render({
    roomCards: [{ day: 'today', expiresAt: null }, { day: 'tomorrow', expiresAt: 123 }],
    onSendRoomCard: noop,
  })
  assert.match(markup, /class="member-action icon-only action-room-card" aria-label="Oda kartı gönder"[^]*class="room-card-send-icon room-card-send-icon--action" aria-hidden="true"><svg/)
  assert.doesNotMatch(markup, /🎫|🎟️|room-card-gift-picker/)
  assert.match(source, /permanent !== undefined && <span>\{permanent \? '🎫' : '🎟️'\}<\/span>/)
  assert.match(source, /aria-label=\{card\.expiresAt === null \? 'Kalıcı kartı gönder' : '24 saatlik kartı gönder'\}/)
  assert.match(source, /<RoomCardSendIcon permanent=\{card\.expiresAt === null\} \/>/)
  assert.match(source, /\{canSendRoomCard && roomCardMemberId !== selectedMember\.connectionId && \(/)
  assert.match(source, /setRoomCardMemberId\(null\)\s+onSendRoomCard\?\.\(selectedMember\.connectionId, selectedMember\.displayName, card\.day\)/)
  assert.doesNotMatch(source, /<strong>Oda kartını gönder<\/strong>/)
  assert.match(stylesSource, /\.room-card-gift-options button \{ display: grid; width: 38px; height: 38px;/)
  assert.match(source, /room-card-send-icon--action/)
  assert.doesNotMatch(markup, />Gönder<\/span>/)
})

test('leave-seat control appears at the end of the dock only when available', () => {
  const props = {
    call: { cam: false, mic: true, streams: {}, previewOpen: false },
    members: [{ ...me, mic: true }], me: 'me', allowCamera: false, allowMicrophone: true,
  }
  assert.doesNotMatch(renderToStaticMarkup(createElement(CallPanel, props)), /leave-seat-button/)
  const markup = renderToStaticMarkup(createElement(CallPanel, { ...props, leaveSeat: { disabled: true, onClick: noop } }))
  assert.match(markup, /call-hint[^]*leave-seat-button[^>]*disabled=""[^>]*aria-label="Dinleyiciye geç"[^>]*><svg/)
  assert.doesNotMatch(markup, /<span>Dinleyiciye geç<\/span>/)
  assert.doesNotMatch(markup, />Kalk</)
})

test('camera dock control uses matching icons for both camera states', () => {
  for (const cam of [false, true]) {
    const markup = renderToStaticMarkup(createElement(CallPanel, {
      call: { cam, mic: false, streams: {}, previewOpen: false },
      members: [me], me: 'me', allowCamera: true, allowMicrophone: true,
    }))
    const label = cam ? 'Kamerayı kapat' : 'Kamerayı aç'
    assert.match(markup, new RegExp(`aria-pressed="${cam}" aria-label="${label}"[^>]*><svg class="app-icon"`))
    assert.doesNotMatch(markup, /📹|📷/)
    if (!cam) assert.match(markup, /M2 2l20 20/)
  }
})

test('time extension dock control uses the shared icon and preserves accessible state', () => {
  const props = {
    call: { cam: false, mic: true, streams: {}, previewOpen: false },
    members: [me], me: 'me', allowCamera: false, allowMicrophone: true,
    timeExtension: { title: 'Süreyi uzat', busy: false, disabled: false, onClick: noop },
  }
  const markup = renderToStaticMarkup(createElement(CallPanel, props))
  assert.match(markup, /class="call-button icon-call-button time-extension-button"[^>]*aria-label="Süreyi uzat"[^>]*><svg[^>]*>.*<circle cx="10" cy="14" r="7"/)
  const busy = renderToStaticMarkup(createElement(CallPanel, {
    ...props, timeExtension: { ...props.timeExtension, busy: true, disabled: true },
  }))
  assert.match(busy, /class="call-button icon-call-button time-extension-button"[^>]*disabled=""[^>]*aria-label="Süre uzatılıyor"/)
})

test('leave-seat control is limited to public multiplayer seat rooms', () => {
  assert.match(roomSource, /leaveSeat=\{state\.isPublic && !state\.isOneToOne && state\.seatsRequired/)
})

test('only the selected remote audio elements are muted and can be unmuted again', () => {
  const props = {
    call: { cam: false, mic: false, streams: { opponent: {}, partner: {} }, previewOpen: false },
    members: [me], me: 'me', allowCamera: false, allowMicrophone: false,
  }
  const muted = renderToStaticMarkup(createElement(CallPanel, { ...props, mutedPeerIds: ['opponent'] }))
  assert.match(muted, /<audio autoplay="" muted=""><\/audio><audio autoplay=""><\/audio>/i)
  const unmuted = renderToStaticMarkup(createElement(CallPanel, { ...props, mutedPeerIds: [] }))
  assert.equal((unmuted.match(/<audio autoplay=""><\/audio>/gi) ?? []).length, 2)
})

test('the community control precedes chat without changing the existing media or leave-seat controls', () => {
  const markup = renderToStaticMarkup(createElement(CallPanel, {
    call: { cam: false, mic: true, streams: {}, previewOpen: false },
    members: [me], me: 'me', allowCamera: false, allowMicrophone: true,
    communityControl: createElement('button', { 'aria-label': 'Katılımcılar: 3 kişi' }, '3'),
    chatControl: createElement('button', { 'aria-label': 'Mesajlar' }, 'Sohbet'),
    leaveSeat: { disabled: false, onClick: noop },
  }))
  assert.match(markup, /Mikrofonu kapat[^]*Katılımcılar: 3 kişi[^]*Mesajlar[^]*aria-label="Dinleyiciye geç"/)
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

test('public seat layouts omit the heading and use the requested column and row counts at every capacity', () => {
  for (const [seatCount, columns, rows] of [[2, 1, 2], [4, 2, 2], [6, 2, 3], [8, 2, 4], [10, 2, 5], [12, 4, 3], [16, 4, 4], [20, 4, 5]]) {
    const markup = renderToStaticMarkup(createElement(RoomSeats, { seatCount, members: [], onTakeSeat: noop }))
    assert.doesNotMatch(markup, /<h2|Koltuklar <span>/)
    assert.match(markup, new RegExp(`--seat-columns:${columns};--seat-rows:${rows}`))
    assert.equal((markup.match(/class="room-seat-item"/g) ?? []).length, seatCount)
    assert.equal((markup.match(/aria-label="\d+\. koltuğa otur"/g) ?? []).length, seatCount)
  }
})

test('public seats retain occupied profiles, timers, cooldown feedback and disabled sit actions', () => {
  const markup = renderToStaticMarkup(createElement(RoomSeats, {
    seatCount: 20, currentTime: 0, me: 'me', onTakeSeat: noop,
    members: [{ ...me, seatCooldownUntil: 10000 }, { ...other, seatIndex: 19, expiresAt: 60000 }],
  }))
  assert.match(markup, /Diğer, mikrofon kapalı, profilini aç/)
  assert.match(markup, /1:00/)
  assert.match(markup, /10 saniye bekle/)
  assert.equal((markup.match(/disabled=""/g) ?? []).length, 19)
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

test('public and private seat name badges show microphone state at the end', () => {
  for (const privateRoom of [false, true]) {
    const muted = renderToStaticMarkup(createElement(RoomSeats, {
      seatCount: 2, members: [{ ...me, seatIndex: 0 }, { ...other, mic: true, seatIndex: 1 }],
      me: 'me', privateRoom,
    }))
    assert.match(muted, /class="room-seat-name"><strong>[^<]+<\/strong><span class="room-seat-mic-indicator" role="img" aria-label="Mikrofon kapalı"><svg/)
    const unmuted = renderToStaticMarkup(createElement(RoomSeats, {
      seatCount: 2, members: [{ ...me, mic: true, seatIndex: 0 }], me: 'me', privateRoom,
    }))
    assert.match(unmuted, /class="room-seat-mic-indicator is-open" role="img" aria-label="Mikrofon açık"><svg/)
  }
})

test('open group room seats use the same responsive grid as public seats', () => {
  for (const [seatCount, columns, rows] of [[2, 1, 2], [4, 2, 2], [6, 2, 3], [8, 2, 4], [10, 2, 5], [20, 4, 5]]) {
    const markup = renderToStaticMarkup(createElement(RoomSeats, {
      seatCount, members: [], privateRoom: true,
    }))
    assert.match(markup, /class="room-seats public-room-seats group-room-seats"/)
    assert.match(markup, new RegExp(`--seat-columns:${columns};--seat-rows:${rows}`))
    assert.equal((markup.match(/class="room-seat-item"/g) ?? []).length, seatCount)
    assert.doesNotMatch(markup, /room-seat-controls|seat-manage-add/)
    assert.doesNotMatch(markup, /Koltuklar <span>|\d+\/\d+/)
  }
})

test('cinema-seated members do not appear in voice cards but keep their occupied voice seat', () => {
  const props = {
    seatCount: 2, members: [{ ...me, seatIndex: 0 }, { ...other, seatIndex: 1 }],
    me: 'me', privateRoom: true, onTakeSeat: noop,
  }
  const markup = renderToStaticMarkup(createElement(RoomSeats, { ...props, cinemaSeats: { me: 0 } }))
  assert.doesNotMatch(markup, /Koltuklar <span>2\/2/)
  assert.match(markup, /Film koltuğunda/)
  assert.doesNotMatch(markup, /Ben, mikrofon kapalı/)
  assert.match(markup, /Diğer \(Misafir\), mikrofon kapalı/)
  assert.doesNotMatch(markup, /Otur<\/button>/)
  assert.match(renderToStaticMarkup(createElement(RoomSeats, props)), /Ben \(Misafir\), mikrofon kapalı/)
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

test('time extension and listener controls are clear labeled action cards with cost details', () => {
  const markup = render({
    isOwner: true,
    members: [me, { ...other, seatIndex: 0, expiresAt: 60000 }],
    walletBalance: 100,
    memberTimeExtensionPrice: 10,
    onMoveToListener: noop,
  })

  assert.match(markup, /<button type="button" class="member-action icon-only action-time-extension" aria-label="Süreyi uzat"[^>]*title="500 saniye için 10 altın kullanılır\."[^>]*><svg/)
  assert.match(markup, /<button type="button" class="member-action icon-only action-listener" aria-label="Dinleyiciye indir" title="Dinleyiciye indir"[^>]*><svg/)
  assert.match(markup, /Süre uzat<\/span>/)
  assert.match(markup, /Dinleyiciye indir<\/span>/)
})

test('the participant popup includes both seated members and additional listeners in its count and profile list', () => {
  const markup = render({
    guestsOpen: true, guests: [{ ...me, seatIndex: 0 }, other],
    additionalGuests: [{ id: 'guest-account', displayName: 'Ek dinleyici', avatarId: 'fox' }],
  })
  assert.match(markup, /Katılımcılar <span>3<\/span>/)
  assert.match(markup, /id="room-participants-dialog"/)
  assert.match(markup, /Ben, sen,[^"]*profilini aç/)
  assert.match(markup, /Diğer,[^"]*profilini aç/)
  assert.match(markup, /Ek dinleyici,[^"]*profilini aç/)
})

test('public group participant control opens a responsive listener-only list with the same public profile cards', () => {
  const markup = render({
    guestsOpen: true,
    guests: [{ ...other, seatIndex: null }],
    additionalGuests: [{ id: 'guest-account', displayName: 'Ek dinleyici', avatarId: 'fox' }],
    publicListenerGuests: true,
    videoStreams: {},
  })
  assert.match(markup, /Dinleyiciler <span>2<\/span>/)
  assert.match(markup, /class="room-people-grid public-listener-grid"/)
  assert.match(markup, /Diğer/)
  assert.match(markup, /Ek dinleyici/)
  assert.doesNotMatch(markup, /Katılımcılar <span>/)
  const popupStart = markup.indexOf('id="room-participants-dialog"')
  const popupEnd = markup.indexOf('</section>', popupStart)
  assert.ok(popupStart >= 0 && popupEnd > popupStart)
  assert.doesNotMatch(markup.slice(popupStart, popupEnd), /room-person-visual/)
})

test('pair participants show the existing moderator role and cannot revoke each other’s permissions', () => {
  const markup = render({
    isOwner: true, isOneToOne: true, canKick: true, canModerate: true, microphoneLocked: true,
    members: [me, { ...other, canKick: true, canUseCamera: true }],
    onToggleCameraPermission: noop, onToggleMicrophonePermission: noop, onSetMuted: noop,
  })
  assert.match(markup, /Moderatör/)
  assert.doesNotMatch(markup, /Oda yöneticisi/)
  assert.doesNotMatch(markup, /Moderatör yetkisini kaldır|Kamera iznini kaldır|Mikrofon kilit izni|Sustur/)
})

test('gift action stays visible while gifts and balance are loading or unavailable', () => {
  assert.match(render(), /class="member-action icon-only action-gift" aria-label="Hediye gönder"/)
  assert.match(render(), /<svg class="app-icon" aria-hidden="true"[^>]*><path/)
  assert.doesNotMatch(render(), />Hediye gönder<\/span>/)
  assert.match(render({ giftError: 'Hata', walletError: 'Hata' }), /aria-label="Hediye gönder"/)
})

test('room participant cards remain visible without the heading and guidance', () => {
  const markup = render()
  assert.match(markup, /Ben, sen, mikrofon kapalı/)
  assert.match(markup, /Diğer, mikrofon kapalı/)
  assert.doesNotMatch(markup, /<h2>Odada olanlar|Diğer seçenekleri görmek için bir kişiye tıkla/)
  assert.doesNotMatch(render({ visibleMembers: [other] }), /<h2>Konuşanlar/)
})

test('private-room cards visibly identify guest, moderator, and founder roles', () => {
  const markup = render({
    videoStreams: {},
    members: [
      { ...me, displayName: 'Ece', isRoomOwner: true },
      { ...other, canKick: true },
      { connectionId: 'guest', accountId: 'guest', displayName: 'Deniz', mic: false, cam: false, isHost: false },
    ],
  })
  assert.match(markup, /Ece \(Kurucu\)/)
  assert.match(markup, /Diğer \(Moderatör\)/)
  assert.match(markup, /Deniz \(Misafir\)/)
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
  assert.match(markup, /Katılımcılar <span>1<\/span>/)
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

test('two-person room card name badges show microphone status', () => {
  const markup = render({ showMicrophoneStatus: true, videoStreams: {}, speakingMembers: ['other'], members: [me, { ...other, mic: true }] })
  assert.match(markup, /class="room-person-copy"><strong>[^<]+<\/strong><span class="room-seat-mic-indicator" role="img" aria-label="Mikrofon kapalı"><svg class="app-icon"/)
  assert.match(markup, /class="room-person-copy"><strong>[^<]+<\/strong><span class="room-seat-mic-indicator is-open" role="img" aria-label="Mikrofon açık"/)
  const publicMarkup = render({ showMicrophoneStatus: true, videoStreams: undefined, members: [me, { ...other, mic: true }] })
  assert.match(publicMarkup, /class="room-person-status" aria-label="Mikrofon açık"><i class="room-person-mic is-open" title="Mikrofon açık"><svg/)
  assert.match(markup, /class="room-person-card speaking(?: [^"]*)?"/)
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
