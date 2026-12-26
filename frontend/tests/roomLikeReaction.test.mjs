import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/RoomLikeReaction.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const callPanel = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const roomSeats = await readFile(new URL('../src/components/RoomSeats.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
const { RoomLikeButton, RoomLikeCount, RoomLikeEffects } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('like control stays outside the profile card and has a two-second rising effect', () => {
  const button = renderToStaticMarkup(createElement(RoomLikeButton, {
    targetConnectionId: 'target', likeCount: 2, disabled: false, onLike() {},
  }))
  const effect = renderToStaticMarkup(createElement(RoomLikeEffects, {
    effects: [{ id: 'like-1', targetConnectionId: 'target' }], targetConnectionId: 'target',
  }))
  const count = renderToStaticMarkup(createElement(RoomLikeCount, { count: 1975 }))
  assert.match(button, /Kalbe tıklayarak beğen/)
  assert.match(button, /room-like-button/)
  assert.match(button, /2 beğeni/)
  assert.match(count, />1\.975</)
  assert.match(effect, /class="room-like-effect"/)
  assert.match(styles, /animation: room-like-rise 2s ease-out forwards/)
  assert.match(styles, /bottom: 8px/)
  assert.match(styles, /\.room-seat\.occupied \{[^}]*--seat-unit: min\(1cqi, 1cqb\);[^}]*container-type: size/)
  assert.match(styles, /\.room-seat-reactions \{[^}]*right: var\(--seat-inset, 8px\); bottom: calc\(var\(--seat-inset, 8px\) \+ var\(--seat-name-height, 0px\)\);[^}]*background: rgba\(15,13,17,\.75\)/)
  assert.match(styles, /\.room-seat-reactions \.room-like-button \{ position: static;[^}]*background: transparent/)
  assert.match(styles, /\.room-seat-reactions \.room-like-button\.has-count \{[^}]*display: flex/)
  assert.match(styles, /\.room-seats \.room-seat-person strong \{[^}]*right: var\(--seat-inset\); bottom: var\(--seat-inset\); left: var\(--seat-inset\);[^}]*text-align: center/)
  assert.match(styles, /\.room-person-card > \.room-like-effect \{[^}]*width: 80%; height: 80%;[^}]*animation: room-like-card-rise 2s/)
  assert.match(styles, /\.room-seat\.occupied > \.room-like-effect \{[^}]*width: 80%; height: 80%;[^}]*animation: room-like-card-rise 2s/)
  assert.match(styles, /@keyframes room-like-card-rise \{[\s\S]*100% \{ opacity: 0;/)
  assert.match(styles, /\.room-like-button \{[^}]*place-items: center/)
  assert.match(styles, /\.room-like-button\.liked svg/)
  assert.match(callPanel, /const isListener = \(connectionId: string\) => listenerMemberIds\?\.includes\(connectionId\) \?\? false/)
  assert.match(callPanel, /const canShowLikeButton = Boolean\(onLikeMember\) && !isListener\(member\.connectionId\)/)
  assert.match(callPanel, /const canLikeMember = canShowLikeButton && !isMe/)
  assert.match(callPanel, /\{canLikeMember && onLikeMember && <RoomLikeButton/)
  assert.match(callPanel, /disabled=\{!connected\} showCount onLike=\{onLikeMember\}/)
  assert.match(callPanel, /disabled=\{!connected\}/)
  assert.match(callPanel, /!isListener\(selectedMember\.connectionId\) && !isSelectedMemberMe && !isSelectedMemberSameAccount && onLikeMember && \([\s\S]*room-person-sheet-like-actions[\s\S]*RoomLikeButton/)
  assert.match(styles, /\.private-room-people \.room-person-copy \{ position: absolute; right: 8px; bottom: 8px; left: 8px; justify-content: center; max-width: none;/)
  assert.match(styles, /\.private-room-people \.room-seat-reactions \{ right: 8px; bottom: 46px;/)
  assert.match(callPanel, /showMemberMicrophoneStatus && <span className=\{`room-seat-mic-indicator\$\{member\.mic \? ' is-open' : ''\}`\} role="img" aria-label=\{member\.mic \? 'Mikrofon açık' : 'Mikrofon kapalı'\}><MemberActionIcon name=\{member\.mic \? 'microphone' : 'microphone-off'\} \/><\/span>/)
  assert.match(callPanel, /privateRoom \? \([\s\S]*className="room-seat-reactions"[\s\S]*RoomLikeButton[\s\S]*RoomLikeCount/)
  assert.match(roomSeats, /\{onLikeMember && <RoomLikeButton/)
  assert.match(roomSeats, /disabled=\{!connected \|\| !canLikeOccupant\}/)
  assert.match(callPanel, /<RoomLikeCount count=\{likeCounts\[member\.connectionId\] \?\? 0\} showHeart/)
  assert.match(callPanel, /className="room-person-sheet-like-count">❤️ \{likeCounts\[selectedMember\.connectionId\] \?\? 0\} beğeni/)
})

test('a liked member cannot be liked again', () => {
  const button = renderToStaticMarkup(createElement(RoomLikeButton, {
    targetConnectionId: 'target', likeCount: 2, liked: true, onLike() {},
  }))
  assert.match(button, /disabled=""/)
  assert.match(button, /Beğendin/)
  assert.doesNotMatch(button, /geri al/)
})

test('room cards combine heart and localized count in an accessible like button', () => {
  let likedTarget
  let stopped = false
  const props = { targetConnectionId: 'target', likeCount: 1975, disabled: false, showCount: true, onLike: (id) => { likedTarget = id } }
  const button = renderToStaticMarkup(createElement(RoomLikeButton, props))
  assert.match(button, /class="room-like-button has-count"/)
  assert.match(button, /<svg[^>]*>[\s\S]*<\/svg><span aria-hidden="true">1\.975<\/span>/)
  RoomLikeButton(props).props.onClick({ stopPropagation: () => { stopped = true } })
  assert.equal(likedTarget, 'target')
  assert.equal(stopped, true)
  const staticCount = renderToStaticMarkup(createElement(RoomLikeCount, { count: 23, showHeart: true }))
  assert.match(staticCount, /aria-label="23 beğeni"/)
  assert.match(staticCount, /<svg[^>]*>[\s\S]*<\/svg>23/)
})

test('seat hearts are outlined white, turn pink when liked, and remain visible when disabled', () => {
  const outlined = renderToStaticMarkup(createElement(RoomLikeButton, {
    targetConnectionId: 'target', likeCount: 2, disabled: true, onLike() {},
  }))
  const liked = renderToStaticMarkup(createElement(RoomLikeButton, {
    targetConnectionId: 'target', likeCount: 2, disabled: false, liked: true, onLike() {},
  }))
  assert.match(outlined, /class="room-like-button"/)
  assert.match(liked, /class="room-like-button liked"/)
  assert.match(styles, /\.room-like-button svg \{[^}]*fill: transparent; stroke: currentColor;/)
  assert.match(styles, /\.room-like-button\.liked svg \{ fill: currentColor; stroke: currentColor; \}/)
  assert.match(styles, /\.room-seat-reactions \.room-like-button \{[^}]*color: #fff;/)
  assert.match(styles, /\.room-seat-reactions \.room-like-button\.liked \{ color: #ff4384; \}/)
  assert.match(styles, /\.room-seat-reactions \.room-like-button:disabled \{ opacity: 1; \}/)
})
