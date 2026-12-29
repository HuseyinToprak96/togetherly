import { useRef, useState, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { GroupTournament } from './components/GroupTournament'
import { RoomSeats } from './components/RoomSeats'
import { CallPanel } from './components/CallPanel'
import { RoomChat, type RoomChatHandle } from './components/RoomChat'
import type { ChatMessage, Member, TournamentView } from './lib/types'
import './index.css'
import './App.css'
import './tournamentSeedPreview.css'

const players = ['Ada', 'Bora', 'Ceren', 'Deniz', 'Ece', 'Fırat', 'Güneş', 'Hazal'].map((displayName, index) => ({
  accountId: `seed-${index}`, displayName, avatarId: null,
}))
const observer = { accountId: 'seed-observer', displayName: 'İzleyici Sen', avatarId: null }
const members: Member[] = [...players, observer].map((player, index) => ({
  ...player, connectionId: player.accountId, mic: index % 2 === 0, cam: false, isHost: index === 0,
  isRoomOwner: index === 0, seatIndex: index,
}))
const view: TournamentView = {
  game: 'memory-match', mode: 'elimination', players, points: {}, forfeited: [], started: true, finished: false,
  champion: null, nextRoundAt: null, watchingMatch: 'semi-1', backgammon: null,
  memoryMatch: { players: ['seed-0', 'seed-2'], cards: Array.from({ length: 16 }, () => ({ value: null, matched: false })), scores: [0, 0], turn: 0, waiting: false, finished: false, winner: null },
  rounds: [
    { number: 1, phase: 'Çeyrek final', matches: [0, 2, 4, 6].map((index) => ({ id: `quarter-${index}`, first: players[index], second: players[index + 1], wins: [2, 1], winner: players[index].accountId, finished: true })) },
    { number: 2, phase: 'Yarı final', matches: [0, 4].map((index) => ({ id: index === 0 ? 'semi-1' : 'semi-2', first: players[index], second: players[index + 2], wins: [1, 0], winner: null, finished: false })) },
  ],
}
const noop = async () => undefined
export function Preview() {
  const [day, setDay] = useState(false)
  const [watching, setWatching] = useState('semi-1')
  const [mic, setMic] = useState(true)
  const [cam, setCam] = useState(false)
  const [listenersOpen, setListenersOpen] = useState(false)
  const chatRef = useRef<RoomChatHandle>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: 'seed-message', connectionId: 'seed-1', displayName: 'Bora', text: 'Herkese iyi oyunlar!', sentAt: 1760000000000, system: false }])
  const call = {
    mic, cam, micBusy: false, camBusy: false, previewOpen: false, localStream: null, streams: {},
    toggleMic: () => setMic((value) => !value), toggleCam: () => setCam((value) => !value),
  } as unknown as ComponentProps<typeof CallPanel>['call']
  return <main className="app-shell public-seat-room room-game-active room-group-two-player-game tournament-seed-room">
    <header className="topbar tournament-seed-header"><div><strong>Turnuva odası</strong><small>ÖNİZLEME · Yalnızca örnek veri, sunucu bağlantısı yok</small></div>
      <button type="button" className="secondary-button" onClick={() => { document.documentElement.dataset.appTheme = day ? 'night' : 'day'; setDay(!day) }}>Gün / gece</button></header>
    <div className="room-main-flow">
      <RoomSeats seatCount={members.length} members={members} me={observer.accountId} privateRoom connected />
      <div className="room-content">
        <CallPanel call={call} members={members} me={observer.accountId} allowCamera allowMicrophone embedVideos
          timeExtension={{ disabled: false, busy: false, title: 'Süreyi 500 saniye uzat (örnek)', onClick: () => undefined }}
          leaveSeat={{ disabled: false, onClick: noop }}
          communityControl={<button type="button" className="call-button room-community-toggle" aria-label="Dinleyiciler: 3 kişi" aria-expanded={listenersOpen}
            onClick={() => { if (!listenersOpen) chatRef.current?.closeForMinimize(); setListenersOpen((value) => !value) }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3" /><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M21 21v-2a6 6 0 0 0-3-5.2" /></svg><span className="room-chat-count" aria-hidden="true">3</span></button>}
          chatControl={<RoomChat messages={messages} me={observer.accountId} onSend={(text) => setMessages((items) => [...items, { id: `seed-${items.length}`, connectionId: observer.accountId, displayName: observer.displayName, text, sentAt: Date.now(), system: false }])}
            onReact={noop} onTyping={noop} typingNames={[]} portalContainer={document.getElementById('root')!} unreadCount={1} chatRef={chatRef} onOpenChange={(open) => { if (open) setListenersOpen(false) }} connected />}/>
        <GroupTournament game="memory-match" mode="elimination" tournament={{ ...view, watchingMatch: watching,
          memoryMatch: { ...view.memoryMatch!, players: watching === 'semi-1' ? ['seed-0', 'seed-2'] : ['seed-4', 'seed-6'] } }}
          members={members} myAccountId={observer.accountId} canManage connected serverOffset={0} onMode={noop} onJoin={noop} onPrepare={noop} onStart={noop}
          onWatch={async (id) => setWatching(id)} onRoll={noop} onMove={noop} onFlip={noop} />
      </div>
    </div>
    {listenersOpen && <aside className="tournament-seed-listeners" aria-label="Örnek dinleyiciler"><button type="button" onClick={() => setListenersOpen(false)} aria-label="Dinleyicileri kapat">×</button><strong>Örnek dinleyiciler</strong><p>Melis · Ozan · Selin</p></aside>}
  </main>
}

createRoot(document.getElementById('root')!).render(<Preview />)
