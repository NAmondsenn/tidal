import { test, expect } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { App } from './App'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test('the page shows the brand', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<App />))
  expect(host.textContent).toContain('Tidal')
  await act(async () => root.unmount())
  host.remove()
})
