import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Chat } from '../../src/components/Chat'
import { RoomSeats } from '../../src/components/RoomSeats'
import { ReportDialog } from '../../src/components/ReportDialog'
import type { ChatMessage, Member } from '../../src/lib/types'

const now = Date.now()
const members: Member[] = [
  { connectionId: 'deniz', accountId: 'deniz', displayName: 'Deniz', mic: true, cam: false, isHost: false, seatIndex: 0 },
  { connectionId: 'sen', accountId: 'sen', displayName: 'Sen', mic: true, cam: false, isHost: true, seatIndex: 1 },
  { connectionId: 'ege', accountId: 'ege', displayName: 'Ege', mic: true, cam: false, isHost: false, seatIndex: 2 },
]
const messages: ChatMessage[] = [
  { id: 'm1', connectionId: 'deniz', accountId: 'deniz', displayName: 'Deniz', text: 'Örnek gizli mesaj', sentAt: now, system: false },
  { id: 'm2', connectionId: 'sen', accountId: 'sen', displayName: 'Sen', text: 'Merhaba, hoş geldiniz!', sentAt: now, system: false },
]
function Preview() {
  const [reported, setReported] = useState(true)
  const [dialog, setDialog] = useState(false)
  const ids = new Set(reported ? ['deniz'] : [])
  return <main className="app-shell" style={{ maxWidth: 430, minHeight: '100dvh', margin: 'auto', padding: '22px 16px', background: '#121a30' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#fff' }}>
      <div><small style={{ color: '#9daec9' }}>ÖRNEK VERİ · ÖNİZLEME</small><h2>Biraz Dertleşelim</h2></div>
      <button className="secondary-button" onClick={() => reported ? setReported(false) : setDialog(true)}>{reported ? 'Raporu kaldır' : 'Raporla'}</button>
    </header>
    <RoomSeats seatCount={4} members={members} me="sen" reportedAccountIds={ids} locallyMutedAccountIds={new Set(['ege'])}
      onSelectMember={() => setReported(!reported)} />
    <section className="conversation-room-panel" style={{ position: 'relative', margin: '18px auto', width: '100%', height: 330 }}>
      <div className="side-panel-heading"><h2>Mesajlar</h2><button className="ghost-button" onClick={() => setReported(!reported)}>{reported ? 'Raporu kaldır' : 'Tekrar raporla'}</button></div>
      <Chat messages={messages} me="sen" onSend={() => {}} onReact={async () => {}} onTyping={async () => {}} typingNames={[]} reportedAccountIds={ids} />
    </section>
    {dialog && <ReportDialog name="Deniz" busy={false} error={null}
      onCancel={() => setDialog(false)} onSubmit={() => { setReported(true); setDialog(false) }} />}
  </main>
}
createRoot(document.getElementById('root')!).render(<Preview />)
