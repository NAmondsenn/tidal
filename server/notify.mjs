/**
 * The phone notification for each new sign-up, sent through ntfy.
 *
 * It is sent once the account exists and nothing waits for it: notifySignup() never throws, and gives up on ntfy after 5
 * seconds. A failure is logged as one line whose reason is in words that may be logged, never the topic address, the token
 * or anything about the person who signed up.
 */

const TIMEOUT_MS = 5000
const FAILED = 'Could not send the sign-up notification'
const HOW = { password: 'a password', google: 'Google' }

/**
 * Tells the admin's phone that someone has signed up and is waiting for approval, through the ntfy topic in `config.ntfy`
 * (nothing happens without one). Tapping the notification opens the admin panel when Tidal has a public address, and a
 * token, if ntfy asks for one, goes as a bearer token. Any failure is logged as `Could not send the sign-up notification:
 * <reason>`.
 * @param {import('./config.mjs').Config} config
 * @param {{ displayName: string, username: string, method: 'password' | 'google', from?: string | null }} signup
 *   `method` is how they signed up; `from` is the name of the app they were signing in to (Notes, GetFlashed or Blank), if any
 * @returns {Promise<void>}
 */
export async function notifySignup(config, { displayName, username, method, from = null }) {
  if (!config.ntfy) return
  const { url, token } = config.ntfy
  const headers = { Title: 'New Tidal sign-up', Tags: 'wave' }
  if (config.publicUrl) headers.Click = `${config.publicUrl}/#admin`
  if (token) headers.Authorization = `Bearer ${token}`
  try {
    // A redirect is not followed: fetch would send the POST on as a GET (as when http is sent on to https), which is answered
    // 200 and sends nothing. As it is, the redirect is the answer, and a failure.
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: `${displayName} (${username}) signed up with ${HOW[method]}${from ? ` from ${from}` : ''} and is waiting for approval.`,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    await res.body?.cancel()   // ntfy's answer is not read, but the connection is let go
    if (!res.ok) console.error(`${FAILED}: HTTP ${res.status}`)
  } catch (err) {
    console.error(`${FAILED}: ${reasonFor(err)}`)
  }
}

// Why a send could not be made, in words that quote nothing: fetch's own messages can hold the address (whose path is the
// topic) or the token.
function reasonFor(err) {
  if (err?.name === 'TimeoutError') return `no answer in ${TIMEOUT_MS / 1000} seconds`
  const code = err?.cause?.code ?? err?.code   // such as ECONNREFUSED or ENOTFOUND
  return typeof code === 'string' ? code : 'the request failed'
}
