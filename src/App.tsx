import { useEffect } from 'react'
import { boot, useApp } from './lib/store'
import { Brand } from './components/Brand'
import { Shell } from './components/Shell'
import { Toast } from './components/Toast'
import { FrontPage } from './pages/FrontPage'

function Screen() {
  const { phase } = useApp()
  if (phase === 'signedOut' || phase === 'offline' || phase === 'pending' || phase === 'declined') return <FrontPage />
  if (phase === 'ready') return <Shell />
  return (
    <header className="topbar">
      <Brand />
    </header>
  )
}

export function App() {
  useEffect(() => {
    void boot()
  }, [])
  // The toast host is here, not in a screen, so a message shows on every phase (the front page included).
  return (
    <>
      <Screen />
      <Toast />
    </>
  )
}
