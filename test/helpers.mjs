// Starts the real server as a child process on a free port with its own data folder, and signs in as the admin.
import { spawn } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/server.mjs')
export const PASSWORD = 'test-password-1'
export const SYNC_KEY = 'k'.repeat(40)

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
  let child

  // Starts the server on this folder and port, and waits until it is running.
  async function launch(settings) {
    child = spawn(process.execPath, [SERVER], {
      env: { ...process.env, TIDAL_DATA: dir, TIDAL_PASSWORD: PASSWORD, TIDAL_SYNC_KEY: SYNC_KEY, PORT: String(port), HOST: '127.0.0.1', ...settings },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stderr.on('data', (d) => (output += d))
    await new Promise((resolve, reject) => {
      child.on('exit', (code) => reject(new Error(`server exited early (${code}): ${output}`)))
      child.stdout.on('data', (d) => {
        output += d
        if (output.includes('Tidal is running')) resolve()
      })
    })
  }

  async function halt() {
    if (child.exitCode !== null || child.signalCode !== null) return
    const exited = new Promise((resolve) => child.once('exit', resolve))
    child.kill('SIGTERM')
    await exited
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

  /** A call to /api signed in with `cookie`; returns { status, body }. */
  async function apiAs(cookie, method, route, body) {
    const res = await fetch(`${base}/api${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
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

  const signedIn = await post('/api/login', { username: 'nathaniel', password: PASSWORD })
  if (!signedIn.cookie) {
    await stop()
    throw new Error(`signing in as the admin failed: ${signedIn.status} ${JSON.stringify(signedIn.body)}`)
  }
  const { cookie } = signedIn

  /** Signed-in call to /api as the admin; returns { status, body }. */
  const api = (method, route, body) => apiAs(cookie, method, route, body)

  /** Signs up, has the admin approve the account, and returns { id, cookie } for it. */
  async function approved(name, password = 'sam-password-1') {
    const signedUp = await signup(name, password)
    if (signedUp.status !== 200) throw new Error(`signing up ${name} failed: ${signedUp.status} ${JSON.stringify(signedUp.body)}`)
    const { id } = signedUp.body.user
    const approval = await api('POST', `/admin/accounts/${id}/approve`, {})
    if (approval.status !== 200) throw new Error(`approving ${name} failed: ${approval.status} ${JSON.stringify(approval.body)}`)
    return { id, cookie: signedUp.cookie }
  }

  return { base, dir, cookie, post, signup, approved, api, apiAs, internal, exams, readState, readStateText, restart, stop }
}
