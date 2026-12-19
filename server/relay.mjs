/**
 * Tidal's calls to Notes and GetFlashed, made for Blank: Blank never calls the other apps itself, it asks Tidal, and Tidal asks
 * the app on this server at `<internal address>/internal/tidal/...`.
 *
 * Each call carries that app's own key to Tidal as a bearer key (the app checks it against its TIDAL_APP_KEY) and the account
 * it is for in X-Tidal-Account. Nothing that Blank sent is passed on: not its key, not its grant, not any header. A redirect is
 * not followed, so the key never goes anywhere but the address in the settings.
 *
 * What Blank is told:
 *   the relay is not set up (no address or no key)   503 '<App> is not linked to Tidal on this server.'
 *   no answer in time, or no connection at all        502 '<App> could not be reached.'
 *   404 from the app                                   404, with the app's words when it gave any
 *   any other failure (a redirect, a wrong key, an answer that is not JSON or too big)
 *                                                      502 '<App> could not be reached.', with the status logged
 * A failure is logged as one line that quotes no address and no key.
 */
import { APP_NAMES } from './config.mjs'
import { fail, HttpError } from './errors.mjs'

// A note can carry up to 12 MB of pictures, which base64 makes 16 MB; the rest of the answer is small beside that.
const MAX_ANSWER = 32 * 1024 * 1024

/** Blank's words for an app that could not be reached. */
export const unreachable = (app) => `${APP_NAMES[app]} could not be reached.`

/** Whether Tidal can call `app` for Blank: both the internal address and the app's own key are set. */
export const canRelay = (config, app) => Boolean(config.relay[app] && config.apps[app].key)

/**
 * Calls `app` (notes or flashcards) at `/internal/tidal${path}` for `account` and gives back its answer, parsed. Throws an
 * HttpError for Blank (see above) when there is no answer to give.
 * @param {import('./config.mjs').Config} config
 * @param {'notes' | 'flashcards'} app
 * @param {{ method?: 'GET' | 'POST', path: string, account: string, body?: object }} call
 * @returns {Promise<any>}
 */
export async function callApp(config, app, { method = 'GET', path, account, body }) {
  const name = APP_NAMES[app]
  if (!canRelay(config, app)) fail(503, `${name} is not linked to Tidal on this server.`)
  const headers = { Accept: 'application/json', Authorization: `Bearer ${config.apps[app].key}`, 'X-Tidal-Account': account }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  try {
    // The timeout covers the whole answer, its body included.
    const res = await fetch(`${config.relay[app]}/internal/tidal${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(config.relay.timeoutMs),
    })
    if (res.status === 404) {
      const answer = await readAnswer(res).catch(() => null)
      const words = typeof answer?.error === 'string' && answer.error ? answer.error.slice(0, 200) : 'Not found.'
      fail(404, words)
    }
    if (!res.ok) {
      await res.body?.cancel()
      console.error(`${name} answered Tidal's relay with HTTP ${res.status}`)
      fail(502, unreachable(app))
    }
    return await readAnswer(res)
  } catch (err) {
    if (err instanceof HttpError) throw err
    console.error(`Tidal's relay could not reach ${name}: ${reasonFor(err, config.relay.timeoutMs)}`)
    fail(502, unreachable(app))
  }
}

/** Says that `app` gave an answer of the wrong shape, and fails as for one that could not be reached. */
export function badAnswer(app) {
  console.error(`${APP_NAMES[app]} gave Tidal's relay an answer it could not use`)
  fail(502, unreachable(app))
}

// The answer's body as JSON, read up to MAX_ANSWER bytes. Too big or not JSON throws.
async function readAnswer(res) {
  const chunks = []
  let size = 0
  for await (const chunk of res.body ?? []) {
    size += chunk.length
    if (size > MAX_ANSWER) {
      await res.body.cancel().catch(() => {})
      throw Object.assign(new Error('answer too big'), { code: 'answer too big' })
    }
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Object.assign(new Error('answer not JSON'), { code: 'answer not JSON' })
  }
}

// Why a call failed, in words that quote nothing: fetch's own messages can hold the address.
function reasonFor(err, ms) {
  if (err?.name === 'TimeoutError') return `no answer in ${ms / 1000} seconds`
  const code = err?.cause?.code ?? err?.code   // such as ECONNREFUSED
  return typeof code === 'string' ? code : 'the request failed'
}
