// Starts the real server as a child process on a free port with its own data folder.
import { spawn } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

/** `seed` is written to tidal.json before the server starts; `env` adds settings such as FLASHCARDS_PUBLIC_URL. */
export async function startServer({ seed, env } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-test-'))
  if (seed) fs.writeFileSync(path.join(dir, 'tidal.json'), JSON.stringify(seed))
  const port = await freePort()
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, TIDAL_DATA: dir, TIDAL_PASSWORD: PASSWORD, TIDAL_SYNC_KEY: SYNC_KEY, PORT: String(port), HOST: '127.0.0.1', ...env },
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
  const base = `http://127.0.0.1:${port}`
  const stateFile = path.join(dir, 'tidal.json')

  async function login() {
    const res = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
    return res.headers.get('set-cookie').split(';')[0]
  }
  const cookie = await login()

  /** Signed-in call to /api; returns { status, body }. */
  async function api(method, route, body) {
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

  const readState = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'))

  async function stop() {
    child.kill('SIGTERM')
    await new Promise((resolve) => child.on('exit', resolve))
    fs.rmSync(dir, { recursive: true, force: true })
  }

  return { base, dir, stateFile, api, internal, exams, readState, stop }
}
