import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Chat } from '../../src/components/Chat'
import { RoomSeats } from '../../src/components/RoomSeats'
import { ReportDialog } from '../../src/components/ReportDialog'
import { Avatar } from '../../src/lib/Avatar'
import { Icon as MemberActionIcon } from '../../src/components/Icons'
import type { ChatMessage, Member } from '../../src/lib/types'

const now = Date.now()
const members: Member[] = [
  { connectionId: 'deniz', accountId: 'deniz', displayName: 'Deniz', mic: true, cam: false, isHost: false, seatIndex: 0, communityRestrictedUntil: Date.now() + 30 * 60 * 1000 },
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
  const [selected, setSelected] = useState(false)
  const ids = new Set(reported ? ['deniz'] : [])
  return <main className="app-shell" style={{ maxWidth: 430, minHeight: '100dvh', margin: 'auto', padding: '22px 16px', background: '#121a30' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#fff' }}>
      <div><small style={{ color: '#9daec9' }}>ÖRNEK VERİ · ÖNİZLEME</small><h2>Biraz Dertleşelim</h2></div>
      <button className="secondary-button" onClick={() => reported ? setReported(false) : setDialog(true)}>{reported ? 'Raporu kaldır' : 'Raporla'}</button>
    </header>
    <RoomSeats seatCount={4} members={members} me="sen" reportedAccountIds={ids} locallyMutedAccountIds={new Set(['ege'])}
      communityRestrictionsEnabled onSelectMember={() => setSelected(true)} />
    <section className="conversation-room-panel" style={{ position: 'relative', margin: '18px auto', width: '100%', height: 330 }}>
      <div className="side-panel-heading"><h2>Mesajlar</h2><button className="ghost-button" onClick={() => setReported(!reported)}>{reported ? 'Raporu kaldır' : 'Tekrar raporla'}</button></div>
      <Chat messages={messages} me="sen" onSend={() => {}} onReact={async () => {}} onTyping={async () => {}} typingNames={[]} reportedAccountIds={ids} />
    </section>
    {dialog && <ReportDialog name="Deniz" busy={false} error={null}
      onCancel={() => setDialog(false)} onSubmit={() => { setReported(true); setDialog(false) }} />}
    {selected && <div className="room-person-sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(false) }}>
      <section className="room-person-sheet" role="dialog" aria-label="Kişi profili">
        <header className="room-person-sheet-header">
          <Avatar avatarId="fox" name="Deniz" className="room-person-sheet-avatar" />
          <div className="room-person-sheet-identity">
            <p className="eyebrow">KULLANICI PROFİLİ</p>
            <h2>Deniz</h2>
            <div className="room-person-restricted-status">
              <strong>Raporlanmış</strong><span>30 dk içinde mesaj gönderemez veya koltuğa çıkamaz.</span>
            </div>
          </div>
          <button type="button" className="ghost-button room-person-sheet-close" aria-label="Profili kapat" onClick={() => setSelected(false)}>×</button>
        </header>
        <div className="room-person-sheet-content">
          <section className="room-person-about"><h3>Hakkında</h3><p>Deniz · seed veri profili</p></section>
          <div className="room-person-actions" aria-label="Deniz işlemleri">
            <button type="button" className="member-action icon-only action-gift" aria-label="Hediye gönder"><MemberActionIcon name="gift" /><small>Hediye</small></button>
            <button type="button" className="member-action icon-only action-gold-tip" aria-label="Altın gönder"><MemberActionIcon name="gold" /><small>Altın</small></button>
            <button type="button" className="member-action icon-only action-time-extension" aria-label="Süre uzat"><MemberActionIcon name="time-extension" /><small>Süre</small></button>
            <button type="button" className="member-action icon-only action-mute" aria-label="Sesini sustur"><MemberActionIcon name="mute" /><small>Sustur</small></button>
            <button type="button" className="member-action icon-only action-report" aria-label="Raporu kaldır"><MemberActionIcon name="unblock" /><small>Raporu kaldır</small></button>
          </div>
        </div>
      </section>
    </div>}
  </main>
}
createRoot(document.getElementById('root')!).render(<Preview />)
