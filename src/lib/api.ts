/** The page's one way to talk to the server: JSON under /api, signed in by the cookie. */

/** The words for a failure that brings none of its own. */
export const SOMETHING_WRONG = 'Something went wrong.'

/** The server answered with an error. `accountStatus` is set when it says the account is waiting or was declined. */
export class ApiError extends Error {
  status: number
  accountStatus?: 'pending' | 'declined'

  constructor(message: string, status: number, accountStatus?: 'pending' | 'declined') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.accountStatus = accountStatus
  }
}

/** A 401 from anywhere but the sign-in and sign-up forms: the person is no longer signed in. */
export class SignedOutError extends ApiError {
  constructor(message: string) {
    super(message, 401)
    this.name = 'SignedOutError'
  }
}

/** The server could not be reached at all. */
export class OfflineError extends Error {
  constructor() {
    super('Can’t reach Tidal right now.')
    this.name = 'OfflineError'
  }
}

// What a proxy or tunnel answers when the server behind it is not there: bad gateway, unavailable, timed out, and Cloudflare's 520-530.
const PROXY_DOWN = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 528, 529, 530])

/** How long a request may take, body and all, before it counts as the server being unreachable. */
const TIMEOUT_MS = 15_000

// A 401 here means "wrong details", not "signed out".
const FORMS = new Set(['/login', '/signup'])

/** `path` starts with a slash and may hold a query ('/state?rev=3'). A non-GET sends `body`, or {} when there is none. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin' }
  if (method !== 'GET') {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body ?? {})
  }
  // A request with no answer gives up after a while, as one that failed to connect: otherwise a hung poll would stop the polling.
  // (A plain timer rather than AbortSignal.timeout, which test clocks cannot move.)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
  init.signal = controller.signal
  let response: Response
  let data: object = {}
  let isJson = false
  try {
    try {
      response = await fetch(`/api${path}`, init)
    } catch {
      throw new OfflineError()
    }
    try {
      const parsed: unknown = await response.json()
      if (parsed && typeof parsed === 'object') {
        data = parsed
        isJson = true
      }
    } catch {
      // A body that never finished is no answer; one that is not JSON counts as an empty one.
      if (controller.signal.aborted) throw new OfflineError()
    }
  } finally {
    clearTimeout(timeout)
  }
  const reply = data as { error?: unknown; status?: unknown }
  if (!response.ok) {
    // Behind the tunnel or a proxy, a server that is down still answers, with the proxy's own page: that is "can't reach it".
    if (PROXY_DOWN.has(response.status) || (response.status >= 500 && !isJson)) throw new OfflineError()
    const message = typeof reply.error === 'string' && reply.error ? reply.error : SOMETHING_WRONG
    if (response.status === 401 && !FORMS.has(path.split('?')[0])) throw new SignedOutError(message)
    const accountStatus = reply.status === 'pending' || reply.status === 'declined' ? reply.status : undefined
    throw new ApiError(message, response.status, accountStatus)
  }
  return data as T
}
