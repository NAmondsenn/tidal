#!/usr/bin/env node
/**
 * Helper for deploy/rehearse-switch.sh (step A5 of docs/superpowers/plans/2026-12-17-accounts-switch-over.md).
 * Small commands that drive the three study apps over HTTP and read their data, so the shell script can stay a script.
 * Every command prints one line of JSON and exits 0, or prints an error and exits 1. It never prints a password, key,
 * cookie or token value. Cookie jars are files under the rehearsal folder (mode 600), keyed by host:port because a browser
 * would share cookies between ports on one host and the rehearsal must not.
 *
 *   node rehearse-helper.mjs <command> [args]       (commands are in the table at the bottom of this file)
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const [cmd, ...args] = process.argv.slice(2)
const out = (value) => { console.log(JSON.stringify(value)); }
const die = (message) => { console.error(message); process.exit(1) }
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex')

/* ---------- Cookie jars and requests ---------- */

function loadJar(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return { cookies: {}, tokens: {} } }
}
function saveJar(file, jar) {
  fs.writeFileSync(file, JSON.stringify(jar), { mode: 0o600 })
}

/** One request with this jar. Redirects are never followed (the flows below follow them by hand). */
async function request(jarFile, method, url, { json, headers = {}, body, raw } = {}) {
  const jar = loadJar(jarFile)
  const u = new URL(url)
  const key = u.host
  const cookies = jar.cookies[key] ?? {}
  const h = { ...headers }
  const cookieHeader = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ')
  if (cookieHeader) h.Cookie = cookieHeader
  if (jar.tokens[key]) h.Authorization = `Bearer ${jar.tokens[key]}`
  let payload = body
  if (json !== undefined) { payload = JSON.stringify(json); h['Content-Type'] = 'application/json' }
  const res = await fetch(url, { method, headers: h, body: payload, redirect: 'manual', signal: AbortSignal.timeout(60_000) })
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(';')
    const eq = pair.indexOf('=')
    const name = pair.slice(0, eq).trim(), value = pair.slice(eq + 1).trim()
    const gone = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === ''
    if (gone) delete cookies[name]
    else cookies[name] = value
  }
  jar.cookies[key] = cookies
  saveJar(jarFile, jar)
  const text = raw ? '' : await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { /* not JSON */ }
  return { status: res.status, location: res.headers.get('location'), data, text }
}

/* ---------- Sign-in through Tidal (the flow of spec section 13.2), driven by hand ---------- */

/**
 * Signs in to an app as the account the Tidal jar is signed in as: the app's /auth/start, Tidal's /connect, Tidal's approve,
 * the app's /auth/callback. Gives the app's /api/me.
 */
async function signInThroughTidal(tidalJar, tidalUrl, appJar, appUrl, via = 'password') {
  const start = await request(appJar, 'GET', `${appUrl}/auth/start?via=${via}`, { raw: true })
  if (start.status !== 302 || !start.location) throw new Error(`/auth/start answered ${start.status}`)
  const connect = await request(tidalJar, 'GET', start.location, { raw: true })
  if (connect.status !== 302 || !String(connect.location).includes('connect=1')) throw new Error(`Tidal /connect answered ${connect.status} ${connect.location}`)
  const approve = await request(tidalJar, 'POST', `${tidalUrl}/api/connect/approve`, { json: {}, headers: { Origin: tidalUrl } })
  if (approve.status !== 200 || !approve.data?.redirect) throw new Error(`Tidal approve answered ${approve.status} ${JSON.stringify(approve.data)}`)
  const back = await request(appJar, 'GET', approve.data.redirect, { raw: true })
  if (back.status !== 302) throw new Error(`The app's callback answered ${back.status}`)
  if (String(back.location).includes('signin=failed')) throw new Error('The app said the sign-in failed')
  const me = await request(appJar, 'GET', `${appUrl}/api/me`)
  return { status: me.status, account: me.data?.account ?? null }
}

/* ---------- Reading data: Notes store, GetFlashed database ---------- */

function walk(dir, base = dir, found = new Map()) {
  if (!fs.existsSync(dir)) return found
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, base, found)
    else if (entry.isFile()) found.set(path.relative(base, full), sha(fs.readFileSync(full)))
  }
  return found
}

/** Every file of a Notes store's records, assets and summaries, each with its hash, and one hash over all of them. */
function notesSnapshot(dir) {
  const files = {}
  for (const part of ['records', 'assets', 'summaries']) {
    for (const [rel, hash] of [...walk(path.join(dir, part), dir)].sort()) files[rel] = hash
  }
  const names = Object.keys(files)
  const count = (part) => names.filter((n) => n.startsWith(`${part}/`)).length
  let serverId = null
  try { serverId = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).id } catch { /* none */ }
  return {
    files,
    records: count('records'), assetFiles: count('assets'), summaries: count('summaries'),
    fingerprint: sha(names.map((n) => `${n} ${files[n]}`).join('\n')).slice(0, 16),
    serverId,
  }
}

const SKIP_TABLES = new Set(['auth_sessions', 'sqlite_sequence', 'sessions'])

/** Every table of a GetFlashed database with its columns and one hash per row (keyed by rowid). */
function gfSnapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  const tables = {}
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    if (SKIP_TABLES.has(name)) continue
    tables[name] = tableRows(db, name, db.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name))
  }
  const user = db.prepare('SELECT COUNT(*) AS n FROM users').get().n
  db.close()
  return { tables, users: user }
}

/** Rows of one table, taking only `columns`, keyed by rowid, each as a hash. A table without a rowid is keyed by position. */
function tableRows(db, name, columns) {
  const select = columns.map((c) => `"${c}"`).join(', ')
  let rows
  try { rows = db.prepare(`SELECT rowid AS __rowid, ${select} FROM "${name}" ORDER BY rowid`).all() } catch { rows = db.prepare(`SELECT ${select} FROM "${name}"`).all().map((r, i) => ({ __rowid: i, ...r })) }
  const hashes = {}
  for (const r of rows) {
    const { __rowid, ...rest } = r
    hashes[__rowid] = sha(JSON.stringify(columns.map((c) => (typeof rest[c] === 'bigint' ? String(rest[c]) : rest[c] instanceof Uint8Array ? Buffer.from(rest[c]).toString('hex') : rest[c]))))
  }
  return { columns, count: rows.length, rows: hashes }
}

/** Compares a database with a snapshot of it from before, looking only at the columns the snapshot had. */
function gfCompare(base, file) {
  const db = new DatabaseSync(file, { readOnly: true })
  const diff = {}
  for (const [name, was] of Object.entries(base.tables)) {
    let now
    try { now = tableRows(db, name, was.columns) } catch (err) { diff[name] = { error: String(err.message) }; continue }
    const added = Object.keys(now.rows).filter((k) => !(k in was.rows))
    const removed = Object.keys(was.rows).filter((k) => !(k in now.rows))
    const changed = Object.keys(now.rows).filter((k) => k in was.rows && now.rows[k] !== was.rows[k])
    if (added.length || removed.length || changed.length) diff[name] = { was: was.count, now: now.count, added, removed, changed }
  }
  db.close()
  return diff
}

function notesCompare(base, dir) {
  const now = notesSnapshot(dir)
  const added = Object.keys(now.files).filter((k) => !(k in base.files))
  const removed = Object.keys(base.files).filter((k) => !(k in now.files))
  const changed = Object.keys(now.files).filter((k) => k in base.files && now.files[k] !== base.files[k])
  return { added, removed, changed, records: now.records, assetFiles: now.assetFiles, summaries: now.summaries, fingerprint: now.fingerprint, serverId: now.serverId }
}

/* ---------- Commands ---------- */

const commands = {
  /** tidal-login <jar> <url> <user> <password> */
  async 'tidal-login'([jar, url, username, password]) {
    const r = await request(jar, 'POST', `${url}/api/login`, { json: { username, password }, headers: { Origin: url } })
    out({ status: r.status, ok: r.status === 200, account: r.data?.user?.username ?? null })
    if (r.status !== 200) process.exit(1)
  },
  /** tidal-state <jar> <url>: the signed-in account's study sessions and subjects */
  async 'tidal-state'([jar, url]) {
    const r = await request(jar, 'GET', `${url}/api/state`)
    if (r.status !== 200) return die(`state answered ${r.status}`)
    const sessions = r.data.sessions ?? []
    out({
      sessions: sessions.length,
      totalSeconds: sessions.reduce((sum, s) => sum + (s.duration ?? 0), 0),
      manual: sessions.filter((s) => s.source === 'manual').length,
      subjects: r.data.subjects.filter((s) => !s.deletedAt).length,
      subjectIds: r.data.subjects.filter((s) => !s.deletedAt).map((s) => s.id),
      subjectNames: r.data.subjects.filter((s) => !s.deletedAt).map((s) => s.name).sort(),
      exams: r.data.exams.length,
      sessionIdsHash: sha(sessions.map((s) => s.id).sort().join(',')).slice(0, 12),
      rev: r.data.rev,
    })
  },
  /** tidal-add-session <jar> <url> <minutes> <hoursAgo>: a hand-added session on the first subject */
  async 'tidal-add-session'([jar, url, minutes, hoursAgo]) {
    const state = await request(jar, 'GET', `${url}/api/state`)
    const subject = state.data.subjects.find((s) => !s.deletedAt)
    if (!subject) return die('no subject to add a session to')
    const startTime = Date.now() - Number(hoursAgo) * 3_600_000
    const r = await request(jar, 'POST', `${url}/api/sessions`, { json: { subjectId: subject.id, startTime, durationMins: Number(minutes) }, headers: { Origin: url } })
    if (r.status !== 200) return die(`add session answered ${r.status} ${JSON.stringify(r.data)}`)
    out({ sessions: r.data.sessions.length, added: Number(minutes) * 60 })
  },
  /** tidal-signup <jar> <url> <username> <displayName> <password> */
  async 'tidal-signup'([jar, url, username, displayName, password]) {
    const r = await request(jar, 'POST', `${url}/api/signup`, { json: { username, displayName, password }, headers: { Origin: url } })
    out({ status: r.status, account: r.data?.user?.id ?? null, accountStatus: r.data?.status ?? r.data?.user?.status ?? null, error: r.data?.error ?? null })
    if (r.status !== 200) process.exit(1)
  },
  /** tidal-accounts <jar> <url> (as the admin) */
  async 'tidal-accounts'([jar, url]) {
    const r = await request(jar, 'GET', `${url}/api/admin/accounts`)
    out({ status: r.status, accounts: (r.data?.accounts ?? r.data ?? []).map?.((a) => ({ id: a.id, username: a.username, status: a.status, role: a.role, apps: a.apps ?? null })) })
    if (r.status !== 200) process.exit(1)
  },
  /** tidal-approve <jar> <url> <accountId> (as the admin) */
  async 'tidal-approve'([jar, url, id]) {
    const r = await request(jar, 'POST', `${url}/api/admin/accounts/${id}/approve`, { json: {}, headers: { Origin: url } })
    out({ status: r.status, error: r.data?.error ?? null })
    if (r.status !== 200) process.exit(1)
  },
  /** app-signin <tidalJar> <tidalUrl> <appJar> <appUrl> [via] */
  async 'app-signin'([tidalJar, tidalUrl, appJar, appUrl, via]) {
    const r = await signInThroughTidal(tidalJar, tidalUrl, appJar, appUrl, via)
    out({ status: r.status, username: r.account?.username ?? null, accountStatus: r.account?.status ?? null, accountId: r.account?.id ?? null, role: r.account?.role ?? null })
    if (!r.account) process.exit(1)
  },
  /** get <jar> <url>: status and, for JSON, a short summary (type and size), never the whole body */
  async get([jar, url]) {
    const r = await request(jar, 'GET', url)
    out({ status: r.status, keys: r.data && typeof r.data === 'object' ? (Array.isArray(r.data) ? `array(${r.data.length})` : Object.keys(r.data)) : null })
    if (r.status >= 400) process.exit(1)
  },
  /**
   * notes-summary-off <jar> <url>: as the signed-in account, asks the new Notes for a summary and for a stored one. With no
   * ANTHROPIC_API_KEY the first is a 404 that says summaries aren't set up (Notes asks nothing of any other app); prints statuses only.
   */
  async 'notes-summary-off'([jar, url]) {
    const query = 'note=rehearsal-note&hash=abcd1234&read=0&total=0'
    const post = await request(jar, 'POST', `${url}/api/summary?${query}`, { json: { title: 'Rehearsal', text: 'A note.', images: [] }, headers: { Origin: url } })
    const get = await request(jar, 'GET', `${url}/api/summary?note=rehearsal-note`)
    out({ post: post.status, error: post.data?.error ?? null, get: get.status })
  },
  /** notes-old-login <jar> <url> <password>: the old Notes' password sign-in, which gives a bearer token kept in the jar */
  async 'notes-old-login'([jar, url, password]) {
    const r = await request(jar, 'POST', `${url}/api/login`, { json: { password, device: 'rehearsal' }, headers: { Origin: url } })
    if (r.status === 200 && r.data?.token) {
      const j = loadJar(jar); j.tokens[new URL(url).host] = r.data.token; saveJar(jar, j)
    }
    out({ status: r.status, ok: r.status === 200 })
    if (r.status !== 200) process.exit(1)
  },
  /** notes-sync <jar> <url> <since|0> [server id|-] [new note id|-]: one sync round, with an optional new note record */
  async 'notes-sync'([jar, url, since, server, noteId]) {
    const body = { since: Number(since) || 0, device: 'rehearsal', changes: [] }
    if (server && server !== '-') body.server = server
    if (noteId && noteId !== '-') {
      body.changes.push({ kind: 'note', id: noteId, updatedAt: Date.now(), base: 0, deleted: false, data: { id: noteId, notebookId: null, title: `Rehearsal note ${noteId}`, text: `Written during the rehearsal (${noteId}).`, content: { type: 'doc', content: [{ type: 'paragraph' }] } } })
    }
    const r = await request(jar, 'POST', `${url}/api/sync`, { json: body, headers: { Origin: url } })
    const changes = r.data?.changes ?? []
    out({
      status: r.status, id: r.data?.id ?? null, seq: r.data?.seq ?? null, more: r.data?.more ?? null,
      accepted: (r.data?.accepted ?? []).length, count: changes.length,
      notes: changes.filter((c) => c.kind === 'note').length, notebooks: changes.filter((c) => c.kind === 'notebook').length,
      ids: changes.map((c) => `${c.kind}:${c.id}`),
      topNames: changes.filter((c) => c.kind === 'notebook' && !c.deleted && c.data && !c.data.parentId).map((c) => c.data.name).sort(),
    })
    if (r.status !== 200) process.exit(1)
  },
  /** gf-old-login <jar> <url> <username> <password> */
  async 'gf-old-login'([jar, url, username, password]) {
    const r = await request(jar, 'POST', `${url}/api/auth/login`, { json: { username, password } })
    out({ status: r.status, ok: r.status === 200, username: r.data?.username ?? null })
    if (r.status !== 200) process.exit(1)
  },
  /** gf-decks <jar> <url>: counts through the API */
  async 'gf-decks'([jar, url]) {
    const r = await request(jar, 'GET', `${url}/api/decks`)
    if (r.status !== 200) return die(`decks answered ${r.status}`)
    const decks = Array.isArray(r.data) ? r.data : (r.data.decks ?? [])
    const exams = await request(jar, 'GET', `${url}/api/exams`)
    const examList = Array.isArray(exams.data) ? exams.data : (exams.data?.exams ?? [])
    out({ decks: decks.length, deckIds: decks.map((d) => d.id), topNames: decks.filter((d) => !(d.parentId ?? d.parent_id)).map((d) => d.name).sort(), examsStatus: exams.status, exams: examList.length })
  },
  /** gf-first-card <jar> <url>: the id of a card that can be reviewed */
  async 'gf-first-card'([jar, url]) {
    const r = await request(jar, 'GET', `${url}/api/decks`)
    const decks = Array.isArray(r.data) ? r.data : (r.data.decks ?? [])
    for (const d of decks) {
      const c = await request(jar, 'GET', `${url}/api/decks/${d.id}/cards`)
      const cards = Array.isArray(c.data) ? c.data : (c.data?.cards ?? [])
      if (cards.length) return out({ cardId: cards[0].id, deckId: d.id })
    }
    die('no card found')
  },
  /** gf-review <jar> <url> <cardId> <clientId> */
  async 'gf-review'([jar, url, cardId, clientId]) {
    const r = await request(jar, 'POST', `${url}/api/cards/${cardId}/review`, { json: { rating: 3, clientId, durationMs: 4000 } })
    out({ status: r.status, duplicate: r.data?.duplicate ?? false })
    if (r.status !== 200) process.exit(1)
  },
  /** notes-snapshot <dir> <out.json> */
  'notes-snapshot'([dir, file]) {
    const s = notesSnapshot(dir)
    fs.writeFileSync(file, JSON.stringify(s), { mode: 0o600 })
    out({ records: s.records, assetFiles: s.assetFiles, summaries: s.summaries, fingerprint: s.fingerprint, serverId: s.serverId })
  },
  /** notes-compare <base.json> <dir>: how a store differs from a snapshot */
  'notes-compare'([baseFile, dir]) {
    const d = notesCompare(JSON.parse(fs.readFileSync(baseFile, 'utf8')), dir)
    out({ added: d.added.length, removed: d.removed.length, changed: d.changed.length, addedFiles: d.added, changedFiles: d.changed, removedFiles: d.removed, records: d.records, assetFiles: d.assetFiles, summaries: d.summaries, fingerprint: d.fingerprint, serverId: d.serverId })
  },
  /** record-file <kind> <id>: where the old Notes keeps a record (the hash of its id, 40 characters) */
  'record-file'([kind, id]) { out({ file: `records/${kind}/${sha(id).slice(0, 40)}.json` }) },
  /** gf-snapshot <db> <out.json> */
  'gf-snapshot'([file, outFile]) {
    const s = gfSnapshot(file)
    fs.writeFileSync(outFile, JSON.stringify(s), { mode: 0o600 })
    const t = s.tables
    out({ decks: t.decks?.count, cards: t.cards?.count, reviews: t.reviews?.count, exams: t.exams?.count, users: t.users?.count, tables: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.count])) })
  },
  /** gf-compare <base.json> <db> */
  'gf-compare'([baseFile, file]) {
    const diff = gfCompare(JSON.parse(fs.readFileSync(baseFile, 'utf8')), file)
    out(diff)
  },
  /** gf-version <db>: the schema version and whether there is a tidal column on users */
  'gf-version'([file]) {
    const db = new DatabaseSync(file, { readOnly: true })
    const version = db.prepare('PRAGMA user_version').get().user_version
    const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)
    let rows = []
    try { rows = db.prepare('SELECT id, username, tidal_account_id IS NOT NULL AS linked FROM users').all().map((r) => ({ id: Number(r.id), username: r.username, linked: Boolean(r.linked) })) } catch { rows = db.prepare('SELECT id, username FROM users').all().map((r) => ({ id: Number(r.id), username: r.username, linked: false })) }
    db.close()
    out({ version, tidalColumn: cols.includes('tidal_account_id'), users: rows })
  },
  /** tidal-version <db>: the schema version of Tidal's database and its table names */
  'tidal-version'([file]) {
    const db = new DatabaseSync(file, { readOnly: true })
    const version = db.prepare('PRAGMA user_version').get().user_version
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name)
    const admin = db.prepare("SELECT id FROM users WHERE role = 'admin'").all().map((r) => r.id)
    db.close()
    out({ version, tables, admins: admin.length })
  },
  /** random <bytes>: a random hex string (for placeholder values; the script never prints it) */
  random([n]) { console.log(crypto.randomBytes(Number(n) || 32).toString('hex')) },
}

const run = commands[cmd]
if (!run) die(`Unknown command ${cmd}. Commands: ${Object.keys(commands).join(', ')}`)
try { await run(args) } catch (err) { die(`${cmd} failed: ${err.message}`) }
