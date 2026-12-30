import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const roomSource = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const callPanel = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const overlay = await readFile(new URL('../src/components/ReportedOverlay.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const moderation = await readFile(new URL('../../backend/WatchTogether.Api/Controllers/ModerationController.cs', import.meta.url), 'utf8')
const presence = await readFile(new URL('../../backend/WatchTogether.Api/Realtime/RoomPresence.cs', import.meta.url), 'utf8')
const hub = await readFile(new URL('../../backend/WatchTogether.Api/Hubs/RoomHub.cs', import.meta.url), 'utf8')

test('community report restriction is public-room only and uses 5 or 60 percent threshold', () => {
  assert.match(moderation, /GetPublicRoomReportStats\(request\.RoomId\)/)
  assert.match(moderation, /var threshold = Math\.Max\(5, \(int\)Math\.Ceiling\(otherMemberCount \* 0\.60d\)\)/)
  assert.match(moderation, /30 \* 60 \* 1000L/)
  assert.match(presence, /room\.IsPublic/)
  assert.match(hub, /CommunityRestrictedUntil/)
  assert.match(hub, /Toplu rapor kısıtlaması nedeniyle mesaj gönderemezsin/)
  assert.match(hub, /Toplu rapor kısıtlaması nedeniyle.*koltuğa çıkamazsın/s)
  assert.match(hub, /restrictedUntil <= LiveRoom\.Now/)
})

test('restriction profile card is explicit while private rooms receive no restriction overlay', () => {
  assert.match(roomSource, /communityRestrictionsEnabled=\{state\.isPublic\}/)
  assert.match(callPanel, /communityRestrictionsEnabled && selectedMember\.communityRestrictedUntil/)
  assert.match(callPanel, /Raporlanmış/)
  assert.match(overlay, /profile-restricted-stamp/)
  assert.match(styles, /\.profile-restricted-stamp/)
  assert.match(callPanel, /room-person-sheet-header/)
  assert.match(callPanel, /room-person-actions/)
  assert.match(styles, /grid-template-columns: repeat\(5/)
})
