import { useEffect } from 'react'
import { boot, useApp } from './lib/store'
import { Brand } from './components/Brand'
import { Shell } from './components/Shell'
import { Toast } from './components/Toast'
import { usePath } from './lib/router'
import { FrontPage } from './pages/FrontPage'
import { PreviewMapPage } from './pages/MapPage'

function Screen() {
  const { phase } = useApp()
  const path = usePath()
  // Without a session, /map is the read-only map from the preview (reached from "View the map"); every other path is the front page.
  if (phase === 'signedOut' || phase === 'offline' || phase === 'pending' || phase === 'declined') return path === '/map' ? <PreviewMapPage /> : <FrontPage />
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
