import { useEffect, useState } from 'react'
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

  useEffect(() => {
    const onPop = () => {
      setSession(null)
      setInviteCode(codeFromUrl())
      setAdminPage(location.pathname === '/admin')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const enterRoom = (code: string, name: string) => {
    if (codeFromUrl() !== code) history.pushState(null, '', `/?oda=${code}`)
    setAdminPage(false)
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
      ) : !session ? (
        <Lobby
          key={inviteCode ?? 'new'}
          initialCode={inviteCode}
          onEnter={enterRoom}
          unreadMessageCount={unreadMessageCount}
        />
      ) : (
        <Room
          code={session.code}
          name={session.name}
          onLeave={() => {
            history.pushState(null, '', '/')
            setInviteCode(null)
            setSession(null)
          }}
        />
      )}
    </>
  )
}

export default App
