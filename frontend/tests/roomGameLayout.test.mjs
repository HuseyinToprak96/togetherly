import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const roomSource = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
const cssSource = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const lobbySource = await readFile(new URL('../src/components/PrivateTeamGameLobby.tsx', import.meta.url), 'utf8')
const pistiSource = await readFile(new URL('../src/components/TeamPistiTable.tsx', import.meta.url), 'utf8')

test('active games apply the full room game layout for every supported game mode', () => {
  assert.match(roomSource, /const roomGameActive = Boolean/)
  assert.match(roomSource, /roomGameActive \? ' room-game-active' : ''/)
  assert.match(roomSource, /tabooActive/)
  assert.match(roomSource, /privateTeamGame && Boolean\(state\.teamGame\)/)
  assert.match(roomSource, /state\.activeGame === 'element-parkour'/)
  assert.match(roomSource, /state\.activeGame === 'backgammon'/)
  assert.match(roomSource, /state\.activeGame === 'memory-match'/)
  assert.match(roomSource, /state\.activeGame === 'okey101'/)
  assert.match(roomSource, /pairTableActive/)
})

test('two-person games are offered in pair and public rooms', () => {
  assert.match(roomSource, /game\.id === 'taboo' \|\| game\.id === 'backgammon' \|\| game\.id === 'memory-match'/)
  assert.match(roomSource, /state\.activeGame === 'backgammon' && \(state\.isOneToOne \|\| state\.isPublic\)/)
  assert.match(roomSource, /state\.activeGame === 'memory-match' && \(state\.isOneToOne \|\| state\.isPublic\)/)
  assert.match(roomSource, /game\.id === 'pisti' \|\| game\.id === 'draw-guess' \|\| game\.id === 'team-quiz'/)
  assert.match(lobbySource, /directPairMode/)
  assert.match(pistiSource, /twoPlayer \? '2 OYUNCU · İKİLİ PİŞTİ'/)
})

test('game layout gives the table area full available room width and height', () => {
  assert.match(cssSource, /\.app-shell\.room-game-active/)
  assert.match(cssSource, /\.room-game-active \.room-content/)
  assert.match(cssSource, /height: 100%;/)
  assert.match(cssSource, /\.room-game-active \.room-content > \.private-team-game-room/)
})

test('Taboo game content remains vertically scrollable inside the fixed game layout', () => {
  assert.match(cssSource, /\.room-game-active \.room-content > \.taboo-game \{ overflow-y: auto; overscroll-behavior: contain;/)
})

test('all active games expose the fullscreen control without extra public-room bottom padding', () => {
  assert.match(roomSource, /<GameFullscreenButton active=\{Boolean\(gamesEnabled && \(state\.activeGame \|\| pairTableActive\)\)\}/)
  assert.match(cssSource, /\.public-seat-room:not\(\.room-game-active\) \.room-content:has/)
})

test('backgammon live screen uses the neon wood-table layout and removes pass control', async () => {
  const backgammon = await readFile(new URL('../src/components/Backgammon.tsx', import.meta.url), 'utf8')
  assert.match(backgammon, /backgammon-live/)
  assert.doesNotMatch(backgammon, /Pas Geç/)
  assert.match(cssSource, /\.backgammon\.backgammon-live/)
  assert.match(cssSource, /\.backgammon-live \.backgammon-board/)
})

test('game microphone availability preserves room moderation and seat rules', () => {
  const microphoneRule = roomSource.slice(roomSource.indexOf('const allowMicrophone ='), roomSource.indexOf('const voicePosition ='))
  assert.match(microphoneRule, /!state\.microphoneLocked \|\| me\?\.isRoomOwner \|\| pairManager \|\| me\?\.canUseMicrophone/)
  assert.match(microphoneRule, /!me\?\.isMuted && !me\?\.seatBlocked/)
  assert.match(microphoneRule, /!state\.isPublic \|\| !state\.seatsRequired/)
  assert.doesNotMatch(microphoneRule, /crossRoomGameMicAvailable/)
})

test('pair lobby return control is placed below the game choices', async () => {
  const lobby = await readFile(new URL('../src/components/PairGameLobby.tsx', import.meta.url), 'utf8')
  const css = await readFile(new URL('../src/components/PairGameLobby.css', import.meta.url), 'utf8')
  assert.match(lobby, /<footer className="pair-lobby-footer">/)
  assert.doesNotMatch(lobby.slice(0, lobby.indexOf('<main className="pair-lobby-main">')), /pair-lobby-back/)
  assert.match(css, /\.pair-lobby-footer/)
})

test('memory-match duration is admin-configurable and its clock is server-deadline based', async () => {
  const admin = await readFile(new URL('../src/components/AdminGames.tsx', import.meta.url), 'utf8')
  const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8')
  const service = await readFile(new URL('../../backend/WatchTogether.Api/Realtime/MemoryMatchSettingsService.cs', import.meta.url), 'utf8')
  const memory = await readFile(new URL('../src/components/MemoryMatch.tsx', import.meta.url), 'utf8')
  assert.match(admin, /MemoryMatchSettingsEditor/)
  assert.match(api, /api\/admin\/games\/memory-match\/settings/)
  assert.match(service, /RoundDurationSeconds: >= 30 and <= 600/)
  assert.match(memory, /game\?\.roundEndsAt/)
  assert.match(memory, /onExpireRef\.current\(\)/)
})

test('paired games offer local play and expose two-win series state', async () => {
  const lobby = await readFile(new URL('../src/components/PairGameLobby.tsx', import.meta.url), 'utf8')
  const teamLobby = await readFile(new URL('../src/components/PrivateTeamGameLobby.tsx', import.meta.url), 'utf8')
  assert.match(lobby, /Odadaki iki kişiyle oyna/)
  assert.match(lobby, /table\.roundWins/)
  assert.match(teamLobby, /pairTable\.matchFinished/)
  assert.match(teamLobby, /roundWins/)
})
