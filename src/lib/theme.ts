/** Light, dark or automatic: which one is set on <html data-theme> (the CSS in tokens.css does the rest), and remembered for the next visit. */
import type { Settings } from './types'

type Appearance = Settings['appearance']

const KEY = 'tidal_appearance'
const COLOURS = { dark: '#0e1014', light: '#f5f5f7' }

let current: Appearance = 'auto'
let watching = false

const prefersDark = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : true)

/** Sets the theme on the page, the colour of the browser's address bar and the remembered choice. */
export function applyAppearance(a: Appearance): void {
  if (a !== 'light' && a !== 'dark' && a !== 'auto') return
  current = a
  document.documentElement.dataset.theme = a
  const dark = a === 'dark' || (a === 'auto' && prefersDark())
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? COLOURS.dark : COLOURS.light)
  try {
    localStorage.setItem(KEY, a)
  } catch {
    // Storage can be blocked: the setting still comes from the server.
  }
  // On "automatic" the address bar follows the device when it switches.
  if (!watching && typeof matchMedia === 'function') {
    watching = true
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (current === 'auto') applyAppearance('auto')
    })
  }
}

/** What was remembered on the last visit, so the first paint is right before the server has answered. Null when nothing was. */
export function rememberedAppearance(): Appearance | null {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'dark' || value === 'auto' ? value : null
  } catch {
    return null
  }
}
