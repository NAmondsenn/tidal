import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles/tokens.css'
import './styles/app.css'
import { App } from './App'
import { startPageZoom } from './lib/pageZoom'
import { applyAppearance, rememberedAppearance } from './lib/theme'

// The look from the last visit, before the first paint (the server's setting takes over once it has answered).
applyAppearance(rememberedAppearance() ?? 'auto')
// Big screens zoom the whole page up to fill them (lib/pageZoom).
startPageZoom()

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
