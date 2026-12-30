import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const seats = await readFile(new URL('../src/components/RoomSeats.tsx', import.meta.url), 'utf8')
const chat = await readFile(new URL('../src/components/Chat.tsx', import.meta.url), 'utf8')
const groupMessages = await readFile(new URL('../src/components/GroupMessages.tsx', import.meta.url), 'utf8')
const notifications = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const localVoiceMutes = await readFile(new URL('../src/lib/useLocalVoiceMutes.ts', import.meta.url), 'utf8')
const callPanel = await readFile(new URL('../src/components/CallPanel.tsx', import.meta.url), 'utf8')
const roomComponent = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const call = await readFile(new URL('../src/lib/useCall.ts', import.meta.url), 'utf8')

test('reported account state refreshes after reporting and can be withdrawn by the reporter', () => {
  assert.match(api, /getMyReportedAccounts[\s\S]*?\/api\/moderation\/reports\/mine/)
  assert.match(api, /withdrawMemberReport[\s\S]*?method: 'DELETE'[\s\S]*?member-report-changed/)
  assert.match(api, /reportMember[\s\S]*?member-report-changed/)
  assert.match(room, /reportedAccountIds=\{reportedAccountIds\}/)
  assert.match(room, /onWithdrawReport=\{\(accountId\) => void withdrawReport\(accountId\)\}/)
  assert.match(room, /setOptimisticReportedAccountIds\(\(current\) => new Set\(\[\.\.\.current, reportTarget\.accountId\]\)\)/)
  assert.match(room, /reportedAccountsForAudio\.has\(member\.accountId\)/)
  assert.match(seats, /reportedAccountIds\.has\(occupant\.accountId\)/)
  assert.match(callPanel, /isReportedMember \? 'unblock' : 'blocked'/)
  assert.match(callPanel, /if \(isReportedMember\) onWithdrawReport\?\.\(selectedMember\.accountId\)/)
})

test('only messages from an account reported by the current user receive the report marker', () => {
  assert.match(chat, /reportedAccountIds\?\.has\(m\.accountId\)/)
  assert.match(groupMessages, /reportedAccountIds\.has\(message\.fromAccountId\)/)
  assert.match(notifications, /reportedAccountIds\.has\(message\.fromAccountId\)/)
  assert.match(notifications, /reportedAccountIds\.has\(messageToast\.fromAccountId\)/)
  assert.match(notifications, /reportedAccountIds\.has\(conversation\.friendId\)/)
  assert.match(styles, /\.reported-message-mark/)
})

test('voice mutes persist per account, mute matching audio streams, and can be lifted', () => {
  assert.match(localVoiceMutes, /togetherly:voice-mutes:\$\{accountId \?\? 'guest'\}/)
  assert.match(localVoiceMutes, /localStorage\.setItem\(key, JSON\.stringify\(\[\.\.\.accountIds\]\)\)/)
  assert.match(callPanel, /locallyMutedAccountIds\?\.has\(selectedMember\.accountId\)/)
  assert.match(callPanel, /aria-label=\{isMutedLocally \? 'Bu kişinin sesini aç' : 'Bu kişinin sesini sustur'\}/)
  assert.match(callPanel, /muted=\{mutedPeerIds\?\.includes\(id\)\}/)
  assert.match(roomComponent, /onSetLocalMute=\{state\.isPublic \? setLocalVoiceMute : undefined\}/)
  assert.match(roomComponent, /const mutedPeerIds = reportedAccountsReady &&/)
  assert.match(roomComponent, /reportedAccountsForAudio\.has\(member\.accountId\)/)
  assert.match(roomComponent, /reportedAccountsForAudio\.has\(peer\.accountId\)/)
  assert.match(roomComponent, /const mutedPeerIds = reportedAccountsReady &&/)
  assert.doesNotMatch(roomComponent, /const mutedPeerIds = !state\?\.isPublic/)
})

test('reported listeners are anonymized in listener cards and owner reports can be removed per room', () => {
  assert.match(callPanel, /isRoomReportedByOwner \|\| member\.accountId && reportedAccountIds\?\.has\(member\.accountId\)/)
  assert.match(callPanel, /reportedListener \? 'Raporlu kişi' : privateRoom \? member\.displayName/)
  assert.match(callPanel, /onWithdrawOwnerReport\?\.\(selectedMember\.accountId\)/)
  assert.match(api, /withdrawOwnerRoomReport[\s\S]*?reports\/rooms\/\$\{encodeURIComponent\(roomId\)\}\/members/)
  assert.match(roomComponent, /onWithdrawOwnerReport=\{\(accountId\) => void withdrawOwnerReport\(accountId\)\}/)
})

test('voice peers receive audio even before the local microphone is enabled', () => {
  assert.match(call, /pc\.addTransceiver\('audio', \{ direction: 'recvonly' \}\)/)
  assert.match(call, /for \(const id of peerIds\) if \(id !== me\) getPeer\(id\)/)
  assert.doesNotMatch(call, /if \(local\.current\.getTracks\(\)\.length > 0\) for \(const id of peerIds\)/)
})
