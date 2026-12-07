import { useEffect, useRef, useState } from 'react'
import { Lobby } from './components/Lobby'
import { Room } from './components/Room'
import { AdminPanel } from './components/AdminPanel'
import { Notifications } from './components/Notifications'
import './App.css'

type Session = { code: string; name: string }

const codeFromUrl = () => new URLSearchParams(location.search).get('oda')

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [inviteCode, setInviteCode] = useState(codeFromUrl)
  const [adminPage, setAdminPage] = useState(() => location.pathname === '/admin')
  const [unreadMessageCount, setUnreadMessageCount] = useState(0)
  const [roomMinimized, setRoomMinimized] = useState(false)
  const [minimizedRoomName, setMinimizedRoomName] = useState('')
  const restoreRoomButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onPop = () => {
      setSession(null)
      setRoomMinimized(false)
      setMinimizedRoomName('')
      setInviteCode(codeFromUrl())
      setAdminPage(location.pathname === '/admin')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (roomMinimized) restoreRoomButtonRef.current?.focus()
  }, [roomMinimized])

  const enterRoom = (code: string, name: string) => {
    if (codeFromUrl() !== code) history.pushState(null, '', `/?oda=${code}`)
    setAdminPage(false)
    setRoomMinimized(false)
    setMinimizedRoomName('')
    setInviteCode(code)
    setSession({ code, name })
  }

  return (
    <>
      <Notifications onEnterRoom={enterRoom} onUnreadCountChanged={setUnreadMessageCount} />
      {adminPage ? (
        <AdminPanel
          onClose={() => {
            history.pushState(null, '', '/')
            setAdminPage(false)
            setInviteCode(null)
          }}
        />
      ) : (
        <>
          {session && (
            <div className={`room-stage${roomMinimized ? ' room-stage-minimized' : ''}`} aria-hidden={roomMinimized}>
              <Room
                key={session.code}
                code={session.code}
                name={session.name}
                onMinimize={(roomName) => {
                  setMinimizedRoomName(roomName)
                  setRoomMinimized(true)
                }}
                onLeave={() => {
                  history.pushState(null, '', '/')
                  setInviteCode(null)
                  setRoomMinimized(false)
                  setMinimizedRoomName('')
                  setSession(null)
                }}
              />
            </div>
          )}
          {(!session || roomMinimized) && (
            <Lobby
              key={inviteCode ?? 'new'}
              initialCode={roomMinimized ? null : inviteCode}
              onEnter={enterRoom}
              unreadMessageCount={unreadMessageCount}
            />
          )}
          {session && roomMinimized && (
            <aside className="minimized-room-bar" aria-label="Küçültülmüş oda">
              <span className="live-dot" aria-hidden="true" />
              <div className="minimized-room-info">
                <strong>{minimizedRoomName}</strong>
                <small>Oda açık ve bağlantı devam ediyor</small>
              </div>
              <button
                ref={restoreRoomButtonRef}
                className="secondary-button"
                onClick={() => setRoomMinimized(false)}
              >
                Odaya dön
              </button>
            </aside>
          )}
        </>
      )}
    </>
  )
}

export default App
