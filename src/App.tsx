import { useEffect } from 'react'
import { boot, useApp } from './lib/store'
import { Brand } from './components/Brand'
import { FrontPage } from './pages/FrontPage'

export function App() {
  const { phase } = useApp()
  useEffect(() => {
    void boot()
  }, [])

  if (phase === 'loading') {
    return (
      <header className="topbar">
        <Brand />
      </header>
    )
  }
  if (phase === 'signedOut' || phase === 'offline' || phase === 'pending' || phase === 'declined') return <FrontPage />
  // The signed-in screens come in the next tasks.
  return (
    <header className="topbar">
      <Brand />
    </header>
  )
}
