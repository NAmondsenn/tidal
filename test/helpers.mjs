// Starts the real server as a child process on a free port with its own data folder, and signs in as the admin.
import { spawn } from 'node:child_process'
import http from 'node:http'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { newPkce } from '../server/google.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/server.mjs')
export const PASSWORD = 'Test-password-1'
export const SYNC_KEY = 'k'.repeat(40)
export const NOTES_KEY = 'n'.repeat(40)
export const FLASHCARDS_KEY = 'f'.repeat(40)
export const BLANK_KEY = 'b'.repeat(40)
export const NOTES_URL = 'https://notes.example'
export const FLASHCARDS_URL = 'https://flashcards.example'
export const BLANK_URL = 'https://blank.example'
/** Each app's own key, by the app's id. */
export const APP_KEYS = { notes: NOTES_KEY, flashcards: FLASHCARDS_KEY, blank: BLANK_KEY }

// This machine's own environment, without any of Tidal's settings (every TIDAL_* and FLASHCARDS_* one): a server under test that
// inherited them would use them, such as a real ntfy address, which would send a phone notification for every sign-up, or another
// admin's username. A test that wants a setting passes it in `env`; for notifications, TIDAL_NTFY_URL pointing at startFakeNtfy().
const INHERITED_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(TIDAL|FLASHCARDS)_/.test(name)))

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

// The sign-in cookie a reply sets, as `tidal=...`, or null when it sets none.
const cookieFrom = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('tidal=')) ?? null

/**
 * `seed` is written to tidal.json before the server starts, so the first start imports it into the admin account;
 * `env` adds settings such as FLASHCARDS_PUBLIC_URL. A server that stops before it is running rejects with what it printed.
 */
export async function startServer({ seed, env } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-test-'))
  if (seed) fs.writeFileSync(path.join(dir, 'tidal.json'), JSON.stringify(seed))
  const port = await freePort()
  // The server, and everything it has printed since it last started.
  let child, output = ''

  // Starts the server on this folder and port, and waits until it is running. 'close' comes once the server has exited and
  // all that it printed has been read, so an early exit's error holds the whole of it.
  async function launch(settings) {
    output = ''
    child = spawn(process.execPath, [SERVER], {
      env: { ...INHERITED_ENV, TIDAL_DATA: dir, TIDAL_PASSWORD: PASSWORD, TIDAL_SYNC_KEY: SYNC_KEY,
        TIDAL_NOTES_URL: NOTES_URL, TIDAL_NOTES_KEY: NOTES_KEY, TIDAL_FLASHCARDS_URL: FLASHCARDS_URL, TIDAL_FLASHCARDS_KEY: FLASHCARDS_KEY,
        TIDAL_BLANK_URL: BLANK_URL, TIDAL_BLANK_KEY: BLANK_KEY, PORT: String(port), HOST: '127.0.0.1', ...settings },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stderr.on('data', (d) => (output += d))
    await new Promise((resolve, reject) => {
      child.on('close', (code) => reject(new Error(`server exited early (${code}): ${output}`)))
      child.stdout.on('data', (d) => {
        output += d
        if (output.includes('Tidal is running')) resolve()
      })
    })
  }

  /** Stops the server and keeps its data folder, as stopping Tidal on a server does. */
  async function halt() {
    if (child.exitCode !== null || child.signalCode !== null) return
    const closed = new Promise((resolve) => child.once('close', resolve))
    child.kill('SIGTERM')
    await closed
  }

  try {
    await launch(env)
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true })
    throw err
  }
  const base = `http://127.0.0.1:${port}`

  /** A POST with no sign-in cookie, to a full path such as /api/login; returns { status, body, cookie }. */
  async function post(route, body) {
    const res = await fetch(`${base}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json(), cookie: cookieFrom(res) }
  }

  /** Signs up through /api/signup; `extra` adds fields such as displayName. Returns { status, body, cookie }. */
  const signup = (username, password, extra = {}) => post('/api/signup', { username, password, ...extra })

  /** A call to /api signed in with `cookie`; returns { status, body, cookie }, where `cookie` is the sign-in cookie the reply sets. */
  async function apiAs(cookie, method, route, body) {
    const res = await fetch(`${base}/api${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: await res.json(), cookie: cookieFrom(res) }
  }

  /** Call to /internal with the sync key (or another, to test refusal). */
  async function internal(route, body, key = SYNC_KEY) {
    const res = await fetch(`${base}/internal${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
  }

  /** One sync round for the flashcards app; returns the actions. */
  async function exams(items = [], deleted = []) {
    const res = await internal('/exams/flashcards', { items, deleted })
    if (res.status !== 200) throw new Error(`sync round failed: ${res.status} ${JSON.stringify(res.body)}`)
    return res.body.actions
  }

  /** The admin's study state as tidal.db holds it, as JSON text. */
  function readStateText() {
    const db = new DatabaseSync(path.join(dir, 'tidal.db'), { readOnly: true })
    try {
      return db.prepare("SELECT json FROM user_state WHERE user_id = (SELECT id FROM users WHERE role = 'admin')").get().json
    } finally {
      db.close()
    }
  }
  const readState = () => JSON.parse(readStateText())

  /** Stops the server and starts it again on the same data and port, with `more` added to the settings it had. Sign-ins are kept. */
  async function restart(more = {}) {
    await halt()
    await launch({ ...env, ...more })
  }

  async function stop() {
    await halt()
    fs.rmSync(dir, { recursive: true, force: true })
  }

  /** Everything the server has printed, to standard output and standard error, since it last started. */
  const logs = () => output

  // The admin's password is the one the server was started with, which `env` may set.
  const signedIn = await post('/api/login', { username: 'nathaniel', password: env?.TIDAL_PASSWORD ?? PASSWORD })
  if (!signedIn.cookie) {
    await stop()
    throw new Error(`signing in as the admin failed: ${signedIn.status} ${JSON.stringify(signedIn.body)}`)
  }
  const { cookie } = signedIn

  /** Signed-in call to /api as the admin; returns { status, body }. */
  const api = (method, route, body) => apiAs(cookie, method, route, body)

  /** Signs up, has the admin approve the account, and returns { id, cookie } for it. */
  async function approved(name, password = 'Sam-password-1') {
    const signedUp = await signup(name, password)
    if (signedUp.status !== 200) throw new Error(`signing up ${name} failed: ${signedUp.status} ${JSON.stringify(signedUp.body)}`)
    const { id } = signedUp.body.user
    const approval = await api('POST', `/admin/accounts/${id}/approve`, {})
    if (approval.status !== 200) throw new Error(`approving ${name} failed: ${approval.status} ${JSON.stringify(approval.body)}`)
    return { id, cookie: signedUp.cookie }
  }

  /**
   * What an app's browser sends Tidal to start a sign-in: GET /connect with a PKCE pair (made here unless `challenge` is given)
   * and a random `state`, not followed. `query` replaces the whole query string, for bad input. Returns the status, the
   * Location, the `tidal_connect=...` cookie it sets (null for none), and the state, verifier and challenge it used.
   */
  async function startConnect({ app = 'notes', via = 'password', state = crypto.randomBytes(32).toString('base64url'), challenge, query, headers } = {}) {
    const pair = challenge === undefined ? newPkce() : { verifier: undefined, challenge }
    const search = query ?? new URLSearchParams({ app, state, code_challenge: pair.challenge, via }).toString()
    const res = await fetch(`${base}/connect?${search}`, { redirect: 'manual', headers })
    const connectCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('tidal_connect=')) ?? null
    return { status: res.status, location: res.headers.get('location'), connectCookie, state, verifier: pair.verifier, challenge: pair.challenge }
  }

  /**
   * A call to /internal with an app's key (Notes' unless `key` says otherwise; `key: null` sends none) and, when `grant` is given, X-Tidal-Grant; `headers`
   * adds or overrides any header. Returns { status, body }.
   */
  async function internalCall(method, route, { key = NOTES_KEY, grant, body, headers } = {}) {
    const res = await fetch(`${base}/internal${route}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(key === null ? {} : { Authorization: `Bearer ${key}` }),
        ...(grant === undefined ? {} : { 'X-Tidal-Grant': grant }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
  }

  /** The first two steps of an app's sign-in: the person at `cookie` approves `app`. Returns the one-time code and the verifier to swap it with. */
  async function codeFor(cookie, app = 'notes') {
    const sent = await startConnect({ app })
    const approved = await apiAs(`${cookie}; ${sent.connectCookie}`, 'POST', '/connect/approve', {})
    if (approved.status !== 200) throw new Error(`approving ${app} failed: ${approved.status} ${JSON.stringify(approved.body)}`)
    return { code: new URL(approved.body.redirect).searchParams.get('code'), verifier: sent.verifier }
  }

  /** A whole sign-in to `app` for the person at `cookie`: returns { account, grant }, and throws unless Tidal says 200. */
  async function signInApp(cookie, app = 'notes') {
    const { code, verifier } = await codeFor(cookie, app)
    const swapped = await internalCall('POST', '/connect/token', { key: APP_KEYS[app], body: { code, codeVerifier: verifier } })
    if (swapped.status !== 200) throw new Error(`swapping the code failed: ${swapped.status} ${JSON.stringify(swapped.body)}`)
    return swapped.body
  }

  return { base, dir, cookie, post, signup, approved, api, apiAs, internal, internalCall, codeFor, signInApp, exams, readState, readStateText, restart, halt, stop, logs, startConnect }
}

/* ---------- A stand-in for ntfy ---------- */

const NTFY_TOPIC = 'tidal-signups-7qzk'

/**
 * A fake ntfy server on a free port, so that no notification ever leaves the machine. `url` is its topic address (and
 * `topic` the last part of it). Each request it gets is kept as { method, path, headers, body }, with the header names in
 * lower case as Node gives them: `requests` lists them all, and next() takes the oldest one not taken yet, waiting for it if
 * it has to and rejecting when none comes within `ms`. It answers 200 until answer(status, headers) says otherwise, and
 * hold() makes it keep its answers back until the function that hold() gives is called.
 */
export async function startFakeNtfy() {
  const requests = [], untaken = [], waiting = []
  let status = 200, headers = {}, gate = null
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', async () => {
      const request = { method: req.method, path: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') }
      requests.push(request)
      const taker = waiting.shift()
      if (taker) taker(request)
      else untaken.push(request)
      await gate
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
      res.end('{}')
    })
  })
  server.unref()   // one that is forgotten can't hold the test run open
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    topic: NTFY_TOPIC,
    url: `http://127.0.0.1:${server.address().port}/${NTFY_TOPIC}`,
    requests,
    next(ms = 5000) {
      if (untaken.length) return Promise.resolve(untaken.shift())
      return new Promise((resolve, reject) => {
        const taker = (request) => { clearTimeout(timer); resolve(request) }
        const timer = setTimeout(() => {
          waiting.splice(waiting.indexOf(taker), 1)
          reject(new Error(`no notification came within ${ms} ms`))
        }, ms)
        waiting.push(taker)
      })
    },
    answer(newStatus, newHeaders = {}) {
      status = newStatus
      headers = newHeaders
    },
    hold() {
      let release
      gate = new Promise((resolve) => { release = resolve })
      return () => {
        gate = null
        release()
      }
    },
    close: () => new Promise((resolve) => {
      server.closeAllConnections()
      server.close(resolve)
    }),
  }
}

/* ---------- A stand-in for Anthropic ---------- */

/**
 * A fake Anthropic API on a free port. `url` is its address. Each request is kept in `seen` as { method, path, headers, body }.
 * On /v1/models it accepts a key containing "good" (200) and refuses any other (401); set `handler.status` to a number to
 * answer that for every request instead (500 to make it look broken), except POST /v1/messages, which ignores it. POST /v1/messages answers `handler.reply` when it is set:
 * { status, body, delayMs }, with `body` an object (or text) sent as it is; otherwise a 200 with the text "Hello." and stop reason end_turn.
 */
export async function startFakeAnthropic() {
  const seen = []
  const handler = { status: null, reply: null }
  const dropped = { messages: 0 }   // POST /v1/messages requests whose caller closed the connection before the answer
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/messages') res.on('close', () => { if (!res.writableFinished) dropped.messages++ })
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', async () => {
      seen.push({ method: req.method, path: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') })
      if (req.method === 'POST' && req.url === '/v1/messages') {
        const reply = handler.reply ?? {}
        if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs))
        const body = reply.body ?? { content: [{ type: 'text', text: 'Hello.' }], stop_reason: 'end_turn' }
        res.writeHead(reply.status ?? 200, { 'Content-Type': 'application/json' })
        return res.end(typeof body === 'string' ? body : JSON.stringify(body))
      }
      const key = String(req.headers['x-api-key'] ?? '')
      const status = handler.status ?? (req.url === '/v1/models' && key.includes('good') ? 200 : 401)
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end('{}')
    })
  })
  server.unref()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    seen,
    handler,
    dropped,
    close: () => new Promise((resolve) => {
      server.closeAllConnections()
      server.close(resolve)
    }),
  }
}
