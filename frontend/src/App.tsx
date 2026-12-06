import { useEffect, useState } from 'react'
import { Lobby } from './components/Lobby'
import { Room } from './components/Room'
import { AdminPanel } from './components/AdminPanel'
import './App.css'

type Session = { code: string; name: string }

const codeFromUrl = () => new URLSearchParams(location.search).get('oda')

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [inviteCode, setInviteCode] = useState(codeFromUrl)
  const [adminPage, setAdminPage] = useState(() => location.pathname === '/admin')

  useEffect(() => {
    const onPop = () => {
      setSession(null)
      setInviteCode(codeFromUrl())
      setAdminPage(location.pathname === '/admin')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  if (adminPage) {
    return (
      <AdminPanel
        onClose={() => {
          history.pushState(null, '', '/')
          setAdminPage(false)
          setInviteCode(null)
        }}
      />
    )
  }

  if (!session) {
    return (
      <Lobby
        key={inviteCode ?? 'new'}
        initialCode={inviteCode}
        onEnter={(code, name) => {
          if (codeFromUrl() !== code) history.pushState(null, '', `/?oda=${code}`)
          setSession({ code, name })
        }}
      />
    )
  }

  return (
    <Room
      code={session.code}
      name={session.name}
      onLeave={() => {
        history.pushState(null, '', '/')
        setInviteCode(null)
        setSession(null)
      }}
    />
  )
}

export default App
