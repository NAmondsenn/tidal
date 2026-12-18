/** Signing in to Notes, GetFlashed or Blank through Tidal: what the page asks the server about the request in progress, and where it sends the browser. */
import { ApiError, SOMETHING_WRONG, api } from './api'

/** The apps that sign in through Tidal, in the order they are listed. */
const CONNECT_APPS = ['notes', 'flashcards', 'blank'] as const
export type ConnectAppId = (typeof CONNECT_APPS)[number]
const isApp = (id: unknown): id is ConnectAppId => CONNECT_APPS.some((app) => app === id)

/** What each app is called wherever the page names one. A fourth app is no id above until it has its name here, or this does not compile. */
export const APP_NAMES: Record<ConnectAppId, string> = { notes: 'Notes', flashcards: 'GetFlashed', blank: 'Blank' }

export interface ConnectRequest {
  app: { id: ConnectAppId; name: string }
  via: 'password' | 'google' | 'signup'
  /** The server's word that a sign-in made for this request has just started the session: only then is the code handed over without a tap. */
  auto: boolean
}

/** What the address says about a connect request: just arrived (`pending`), back from Google (`resume`), or the server turned the link down (`invalid`). */
export type ConnectMark = 'pending' | 'resume' | 'invalid'

const MARKS: Record<string, ConnectMark> = { '1': 'pending', resume: 'resume', invalid: 'invalid' }

export function connectMark(): ConnectMark | null {
  const value = new URLSearchParams(window.location.search).get('connect')
  return value !== null && Object.hasOwn(MARKS, value) ? MARKS[value] : null
}

/** Takes ?connect= out of the address, keeping anything else in it. */
export function clearConnectMark(): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('connect')) return
  url.searchParams.delete('connect')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

/** The one way out of the page. Tests replace `to`, because jsdom cannot stub location.assign. */
export const leave = { to: (url: string): void => window.location.assign(url) }

/** The request this browser has in progress, or null when there is none (the server answers 404). Any other failure throws. */
export async function readConnect(): Promise<ConnectRequest | null> {
  try {
    const reply = await api<Partial<ConnectRequest>>('GET', '/connect')
    if (!reply.app || !isApp(reply.app.id) || typeof reply.app.name !== 'string') return null
    return { app: { id: reply.app.id, name: reply.app.name }, via: reply.via ?? 'password', auto: reply.auto === true }
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null
    throw err
  }
}

async function finish(path: string): Promise<void> {
  const reply = await api<{ redirect?: unknown }>('POST', path)
  if (typeof reply.redirect !== 'string') throw new ApiError(SOMETHING_WRONG, 500)
  leave.to(reply.redirect)
}

/** The signed-in person lets the app have them: the browser goes to the app with a one-use code. */
export const approveConnect = (): Promise<void> => finish('/connect/approve')

/** The person turns the app down: the browser goes back to it, saying so. */
export const cancelConnect = (): Promise<void> => finish('/connect/cancel')
