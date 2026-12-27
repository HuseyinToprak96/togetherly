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
const stubs = 'const RoomCardCounts=()=>null, RoomVoiceCount=()=>null, RoomActivityBadge=()=>null, RoomMembersCarousel=()=>null, Avatar=()=>null;\n'
const { VoicePreview } = await import(`data:text/javascript;base64,${Buffer.from(stubs + component).toString('base64')}`)

test('public card shows an accessible current title only when provided', () => {
  const preview = { voiceCount: 0, listenerCount: 0, voiceMembers: [] }
  const render = (currentTrackTitle) => renderToStaticMarkup(createElement(VoicePreview, {
    preview: { ...preview, currentTrackTitle }, compactCounts: true,
  }))
  assert.match(render('Şarkı & adı'), /aria-label="Şimdi çalıyor: Şarkı &amp; adı"/)
  assert.doesNotMatch(render(null), /Şimdi çalıyor/)
})
