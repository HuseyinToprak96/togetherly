import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { iconsModule } from './helpers/icons.mjs'
import { reportedOverlayModule } from './helpers/reportedOverlay.mjs'

const source = await readFile(new URL('../src/components/CinemaSeats.tsx', import.meta.url), 'utf8')
const avatar = 'data:text/javascript,export function Avatar(){return null}'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
  .replace("from '../lib/Avatar'", `from '${avatar}'`)
  .replace("from './CallPanel'", "from 'data:text/javascript,export function MediaElement(props){globalThis.cinemaVideos?.push(props);return null};export function RoomGiftEffects(){return null}'")
  .replace("from './Icons'", `from '${iconsModule}'`)
  .replace("from './ReportedOverlay'", `from '${reportedOverlayModule}'`)
  .replace("from './PairCameraExpand'", "from 'data:text/javascript,export function PairCameraExpand(){return null}'")
const { CinemaSeats } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const members = [
  { connectionId: 'owner', displayName: 'Deniz' },
  { connectionId: 'guest', displayName: 'Ege' },
]
const props = {
  members, seats: { owner: 2 }, me: 'owner', seatCount: 20, currentTime: 0, disabled: false,
  onSelectSeat: async () => {}, onSelectMember: () => {},
}

test('cinema renders selectable numbered seats independently of voice seats', () => {
  const markup = renderToStaticMarkup(createElement(CinemaSeats, props))
  assert.equal((markup.match(/class="cinema-seat(?: occupied mine)?"/g) ?? []).length, 20)
  assert.match(markup, /Sinema koltukları <span>1\/20/)
  assert.match(markup, /A3: Deniz, profili aç/)
  assert.match(markup, /D5 koltuğa otur/)
  assert.match(markup, /Koltuktan kalk/)
  assert.doesNotMatch(markup, /Koltuklara rastgele dağıt/)
})

test('cinema places microphone state at the end of the occupant name badge', () => {
  const markup = renderToStaticMarkup(createElement(CinemaSeats, props))
  assert.match(markup, /class="cinema-seat-name"><span>A3 · Deniz<\/span><span class="cinema-seat-mic" role="img" aria-label="Mikrofon kapalı"/)
  const unmuted = renderToStaticMarkup(createElement(CinemaSeats, { ...props, members: [{ ...members[0], mic: true }] }))
  assert.match(unmuted, /class="cinema-seat-mic is-open" role="img" aria-label="Mikrofon açık"/)
})

test('cinema controls are disabled when disconnected and random seating is absent', () => {
  const markup = renderToStaticMarkup(createElement(CinemaSeats, { ...props, disabled: true }))
  assert.doesNotMatch(markup, /Koltuklara rastgele dağıt/)
  assert.match(markup, /aria-label="A1 koltuğa otur"[^>]*disabled|disabled[^>]*aria-label="A1 koltuğa otur"/)
  assert.match(markup, /disabled="">Koltuktan kalk/)
})

test('cinema seats keep the participant camera visible when the other card is hidden', () => {
  const stream = { getVideoTracks: () => [{ getSettings: () => ({ facingMode: 'user' }) }] }
  globalThis.cinemaVideos = []
  const markup = renderToStaticMarkup(createElement(CinemaSeats, {
    ...props, members: [{ ...members[0], cam: true, mic: true }], localStream: stream,
  }))
  assert.equal(globalThis.cinemaVideos[0].stream, stream)
  assert.match(markup, /cinema-seat-video self/)
  delete globalThis.cinemaVideos
})

test('cinema seats display local report and mute indicators for the matching account only', () => {
  const markup = renderToStaticMarkup(createElement(CinemaSeats, {
    ...props, members: [{ ...members[0], accountId: 'owner-account' }, { ...members[1], accountId: 'guest-account' }],
    seats: { owner: 2, guest: 3 }, reportedAccountIds: new Set(['owner-account']),
    locallyMutedAccountIds: new Set(['owner-account']),
  }))
  assert.equal((markup.match(/reported-profile-overlay/g) ?? []).length, 1)
  assert.match(markup, /aria-label="Raporlanan kişi, Susturdun"/)
})

test('cinema seats show the participant remaining time', () => {
  const markup = renderToStaticMarkup(createElement(CinemaSeats, {
    ...props, members: [{ ...members[0], expiresAt: 120000 }],
  }))
  assert.match(markup, /cinema-seat-expiry[^]*Koltuk süresi 120 saniye[^]*2:00/)
})

test('pair cinema hides seated participant cards and does not offer unsupported seat management', async () => {
  const roomSource = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  assert.match(roomSource, /cinemaSeats=\{canUseYouTube && \(state\.cinemaMode \|\| state\.karaokeMode\) \? state\.cinemaSeats : undefined\}/)
  assert.match(roomSource, /onAddSeat=\{canManageSeats && state\.ownerAccountId && !state\.isOneToOne \? room\.addCinemaSeat : undefined\}/)
  assert.match(roomSource, /onRemoveSeat=\{canManageSeats && state\.ownerAccountId && !state\.isOneToOne \? room\.removeCinemaSeat : undefined\}/)
  assert.match(roomSource, /state\.isPublic && \(state\.ownerAccountId \|\| state\.cardKind === 0\) && state\.cinemaMode && !state\.karaokeMode && state\.canUseYouTube \? 'cinema'/)
})
