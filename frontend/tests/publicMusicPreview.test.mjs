import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const start = source.indexOf('function VoicePreview(')
const end = source.indexOf('\nfunction ', start + 1)
assert.ok(start >= 0 && end > start)
const component = ts.transpileModule(`export ${source.slice(start, end)}`, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
const stubs = 'const RoomCardCounts=({voiceCapacity})=>String(voiceCapacity), RoomVoiceCount=()=>null, RoomActivityBadge=()=>null, RoomMembersCarousel=({members})=>members.length ? `Sesteki kişiler ${members.map((member)=>member.displayName).join(",")}` : "SEATS", Avatar=()=>null;\n'
const { VoicePreview } = await import(`data:text/javascript;base64,${Buffer.from(stubs + component).toString('base64')}`)

test('public card shows an accessible current title only when provided', () => {
  const preview = { voiceCount: 0, listenerCount: 0, voiceMembers: [] }
  const render = (currentTrackTitle) => renderToStaticMarkup(createElement(VoicePreview, {
    preview: { ...preview, currentTrackTitle }, compactCounts: true,
  }))
  assert.match(render('Şarkı & adı'), /aria-label="Şimdi çalıyor: Şarkı &amp; adı"/)
  assert.doesNotMatch(render(null), /Şimdi çalıyor/)
})

test('public cards hide empty seats but keep speaking members and capacity counts', () => {
  const render = (voiceMembers) => renderToStaticMarkup(createElement(VoicePreview, {
    preview: { voiceCount: voiceMembers.length, voiceCapacity: 4, listenerCount: 0, voiceMembers },
    compactCounts: true, showEmptySeats: false,
  }))
  assert.doesNotMatch(render([]), /Sesteki kişiler|SEATS/)
  assert.match(render([]), />4</)
  const occupied = render([{ displayName: 'Deniz' }, { displayName: 'Ece' }])
  assert.match(occupied, /Sesteki kişiler Deniz,Ece/)
  assert.doesNotMatch(occupied, /SEATS/)
})
