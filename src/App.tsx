import { useEffect, useState } from 'react'
import { boot, useApp } from './lib/store'
import { Brand } from './components/Brand'
import { Shell } from './components/Shell'
import { Toast } from './components/Toast'
import { clearConnectMark, connectMark } from './lib/connect'
import { usePath } from './lib/router'
import { ConnectPage } from './pages/Connect'
import { FrontPage } from './pages/FrontPage'
import { PreviewMapPage } from './pages/MapPage'

function Screen() {
  const { phase } = useApp()
  const path = usePath()
  // An app is signing in through Tidal (the address says so): its cards come before every other screen, so an approved account sees "Continue to <app>" and not the app's own pages.
  const [mark, setMark] = useState(connectMark)
  if (mark && phase !== 'loading') {
    return (
      <ConnectPage
        mark={mark}
        onDone={() => {
          clearConnectMark()
          setMark(null)
        }}
      />
    )
  }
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
