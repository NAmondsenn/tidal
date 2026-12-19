#!/usr/bin/env node
/**
 * Tidal server.
 *
 * Serves the app and keeps each account's study data: subjects, exams and coursework, study sessions, the timer and the
 * settings (the logic is in study.mjs, each account's data in store.mjs). People sign up with a username and a password,
 * or with Google (/auth/google, which also links Google to an account; the checks are in google.mjs), and wait until
 * the admin approves them, each new account sending the admin's phone a notification through ntfy (notify.mjs); the
 * admin's own routes (/api/admin) approve and decline them, reset passwords, delete accounts and set the account limit.
 * Each person (a declined one aside) can change their own name, email address and password, take Google off, or delete
 * their account (/api/me). What could take an account over or end it needs more than the sign-in that asks: a first password,
 * and deleting an account that has no password, need a Google sign-in that has only just begun; taking Google off, and
 * deleting an account that has a password, need the current password; and a link to Google needs a recent sign-in.
 * Wrong passwords lock an address or a username out for a while (a wrong current password too), sign-ups are limited per
 * address (those with Google are not) and stop at the account limit, and starts of a sign-in with Google are limited per
 * address too. The first start makes the admin's account and gives it the data the earlier Tidal kept in tidal.json.
 * Visitors who aren't signed in see a made-up example on Candy Isle (numbers and island journey, built in example.mjs; nothing
 * of the admin's) from /api/preview, and the page asks /api/auth-options whether to offer Google. Each account's state
 * carries its own island journey too. Notes (notebooks) and GetFlashed (top-level decks) keep their own lists in step with
 * each account's subjects through /internal/reconcile; GetFlashed does the same for exams through /internal/exams/flashcards.
 * Blank keeps no lists to match: it reads each account's subjects and exams from /internal/study/blank, and adds a subject
 * by name through /internal/subjects/blank (the others then get it at their next reconcile). Blank never calls the other apps:
 * Tidal passes it the account's notes from Notes (/internal/notes/list and /internal/notes/item, each with the subject its notebook
 * goes with) and sends its cards to the subject's deck in GetFlashed (/internal/cards), calling each app on this server with
 * that app's own key (relay.mjs). Notes is given Blank's address in its timer, for "Test me on this". All three run the account's
 * timer through /internal/timer (Blank starts it on a subject by Tidal's own id). Notes, GetFlashed and Blank send people to
 * /connect to sign in here: a signed cookie holds the request while the person signs in, and approving it sends the browser
 * back to the app with a one-time code (connect.mjs).
 * The app swaps the code at /internal/connect/token, with its own key, for the account and a grant; its later /internal calls
 * send the key and the grant (X-Tidal-Grant) and act for that grant's account only. A grant ends, and the app is told at its
 * next check, when the account's password is changed or reset, when the person signs out everywhere, and when the account is
 * declined or deleted (a deleted one is also listed at /internal/deleted-accounts, for the apps to tidy their own copies).
 * The old shared TIDAL_SYNC_KEY, while set, still acts on the admin's account with no grant. Nothing under /internal is open to
 * a request that came through the tunnel.
 *
 * No dependencies beyond Node 22.13+. The settings are environment variables, listed in config.mjs. The data is one
 * SQLite file, tidal.db, in TIDAL_DATA; tidal.json is read on the first start and never written, and auth.json is left
 * as it is.
 */
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { loadConfig, canSignIn, APP_NAMES } from './config.mjs'
import { openDatabase, inTransaction, getSetting, setSetting } from './db.mjs'
import { fail, HttpError } from './errors.mjs'
import { serveStatic } from './static.mjs'
import { send, readJson, cookieValue, setCookie, addressOf, crossSite, SECURITY_HEADERS } from './http.mjs'
import { checkPassword, checkPasswordLength, hashPassword, verifyPassword, temporaryPassword as newTemporaryPassword, DUMMY_HASH } from './passwords.mjs'
import {
  normaliseUsername, checkNewUser, createUser, findUser, findUserByUsername, passwordHashOf, listUsers, setStatus, deleteUser, setPasswordHash,
  countActiveAccounts, accountLimit, setAccountLimit, findUserByIdentity, linkIdentity, unlinkIdentities, usernameFromEmail,
  checkProfile, updateProfile,
} from './accounts.mjs'
import { GoogleError, newPkce, startUrl, exchangeCode, verifyIdToken, signFlow, readFlow } from './google.mjs'
import { SESSION_DAYS, startSession, sessionUser, signedInRecently, replaceToken, endSession, endAllSessions } from './login-sessions.mjs'
import { createLockout, createRateLimit, lockoutMessage, addressKey } from './limits.mjs'
import { notifySignup } from './notify.mjs'
import {
  createCode, takeCode, issueGrant, checkGrant, accountOf, revokeGrants, recordDeletion, deletedAccounts, appsSignedIn, pruneConnect,
} from './connect.mjs'
import { dayKey } from './stats.mjs'
import { examplePreview } from './example.mjs'
import { islandTable } from './journey.mjs'
import { createStore } from './store.mjs'
import { saveAiKey, readAiKey, removeAiKey } from './ai-key.mjs'
import { checkKey, askAnthropic } from './anthropic.mjs'
import {
  emptyState, normaliseState, addSubject, updateSubject, deleteSubject, reconcile, reconcileExams, createExam, updateExam, deleteExam,
  addManualSession, updateSession, deleteSession, clearSessions, timerAction, noteActivity, canIdlePause, pauseIfIdle, appTimerState, appTimerAction, blankStudy, blankSubject, updateSettings, publicState,
  noteSubjects, cardsForDeck,
} from './study.mjs'
import { callApp, badAnswer } from './relay.mjs'

// The apps that sign in through Tidal and hold grants, in the order they are listed everywhere: config.mjs's list, so there is one.
const APPS = Object.keys(APP_NAMES)
const COOKIE = 'tidal'
const COOKIE_SECS = SESSION_DAYS * 24 * 60 * 60
const HOUR = 60 * 60 * 1000

let config
try {
  config = loadConfig(process.env)
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
// Whether any key is set that an app (or the old sync contract) could come in with. With none, /internal has nobody to answer.
const KEYS_SET = Boolean(config.syncKey) || APPS.some((app) => config.apps[app].key !== '')
// The island table (shared/islands.json) is read now, so a missing or broken one stops the start with its reason.
try {
  islandTable()
} catch (err) {
  console.error(err.message)
  process.exit(1)
}

/* ---------- Storage and the first start ---------- */

await fsp.mkdir(config.dataDir, { recursive: true, mode: 0o700 })
const DB_FILE = path.join(config.dataDir, 'tidal.db')
// Readable by the server alone, as the JSON files were. The mode is set before SQLite opens the file, because the -wal
// and -shm files it keeps beside it are made with the same mode.
fs.closeSync(fs.openSync(DB_FILE, 'a', 0o600))
fs.chmodSync(DB_FILE, 0o600)
const db = openDatabase(DB_FILE)
const store = createStore(db)

const findAdmin = () => db.prepare("SELECT id FROM users WHERE role = 'admin'").get()
if (!findAdmin()) await firstStart()
const adminId = findAdmin().id
warnIfTidalJsonChanged()

// A restart is not inactivity: a timer that is running starts its idle clock again from now.
const startedAt = Date.now()
store.forEach((userId, s) => {
  if (s.timer.active && !s.timer.paused) s.timer.lastActivity = startedAt
})

/**
 * Makes the admin's account, with TIDAL_PASSWORD as its password, when there is no admin yet. Only the password's length is
 * checked, since it is the admin's existing one and may be from before the rule for new passwords. Its study data is what the
 * earlier Tidal kept in tidal.json, if there is that file (which stays as it is), or else nothing. The secret for Google
 * sign-in's cookie is made here too. All of it is saved together, or none of it.
 */
async function firstStart() {
  const problem = checkPasswordLength(config.bootstrapPassword)
  if (problem) {
    console.error(`Set TIDAL_PASSWORD to the admin password for the first start. ${problem}`)
    process.exit(1)
  }
  const earlier = readEarlierData()
  const passwordHash = await hashPassword(config.bootstrapPassword)
  const now = Date.now()
  const state = earlier ? { ...normaliseState(earlier, now), importedAt: now } : emptyState(now)
  inTransaction(db, () => {
    const admin = createUser(db, { username: config.adminUsername, passwordHash, role: 'admin', status: 'approved', now })
    store.create(admin.id, state)
    setSetting(db, 'cookie_secret', crypto.randomBytes(32).toString('hex'))
  })
  if (earlier) console.log('Imported tidal.json into the admin account.')
}

/**
 * Warns when tidal.json has changed since the first start imported it, or is there although that start found none. The earlier
 * Tidal writes it, so it has run again since (see "Switching back" in the README) and what it saved is not in tidal.db; it is not
 * imported again, since from the first start on tidal.db is what counts.
 */
function warnIfTidalJsonChanged() {
  const changed = fs.statSync(path.join(config.dataDir, 'tidal.json'), { throwIfNoEntry: false })?.mtimeMs
  if (changed === undefined) return
  const importedAt = store.get(adminId)?.importedAt
  const at = (ms) => new Date(ms).toISOString()
  if (importedAt == null) {
    const firstStartAt = findUser(db, adminId).createdAt
    console.warn(`tidal.json was never imported, since the first start found none (first start ${at(firstStartAt)}, changed ${at(changed)}); it is not imported now.`)
  } else if (changed > importedAt) {
    console.warn(`tidal.json changed after it was imported (imported ${at(importedAt)}, changed ${at(changed)}); it is not imported again.`)
  }
}

// The data in tidal.json, freshly parsed, or null when there is no such file. One that can't be read, isn't JSON or doesn't
// hold an object stops the first start before anything is made, rather than be taken for no data.
function readEarlierData() {
  let data
  try {
    data = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'tidal.json'), 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return null
    // JSON.parse's own words quote the file, so what was wrong with it is told in Tidal's.
    stopFirstStart(err instanceof SyntaxError ? "it isn't valid JSON" : err.message)
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) stopFirstStart('it is not a JSON object')
  return data
}

function stopFirstStart(reason) {
  console.error(`Could not read tidal.json: ${reason}; nothing was imported.`)
  process.exit(1)
}

/* ---------- Pausing when idle ---------- */

// Every 20 seconds, any timer from Notes, GetFlashed or Blank that has gone idle is paused (see pauseIfIdle in study.mjs). Only a
// running timer that was started from one of those apps can go idle (canIdlePause), so a change is queued for those accounts
// alone. A state that has no timer is skipped, since this runs outside any request and an error here would end the server.
setInterval(() => {
  store.forEach((userId, state) => {
    if (!canIdlePause(state)) return
    store.maybeChange(userId, (s) => {
      const paused = pauseIfIdle(s, Date.now())
      return { changed: paused, value: paused ? s.settings.autoPauseMins : 0 }
    }).then((mins) => {
      if (mins) console.log(`Paused the timer after ${mins} min without activity.`)
    }).catch((err) => console.error(err))
  })
}, 20_000).unref()

// Codes that have run out, grants that ended 90 days ago and old deletion records are dropped once at the start and then hourly.
// It runs outside any request, so a failure is logged and the next hour tries again.
function pruneNow() {
  try {
    pruneConnect(db, Date.now())
  } catch (err) {
    console.error(err)
  }
}
pruneNow()
setInterval(pruneNow, HOUR).unref()

/**
 * Activity changes nothing on disk unless it ends an idle pause or moves the running timer's checked point by a minute or more
 * (noteActivity), so a stream of pings saves about once a minute.
 */
const activity = (userId) => store.maybeChange(userId, (s) => ({ changed: noteActivity(s, Date.now()) }))

/* ---------- Signing up and signing in ---------- */

// Wrong passwords are counted twice: by the address they come from, and by the username they are for (its lower-case key,
// whether or not there is such an account). Each lockout's wait then doubles from a minute up to an hour. Every limit for an
// address counts an IPv6 address by its /64 (addressKey, as `from`), and the log names the full address.
// From one address, the wait starts at the fifth within 15 minutes. A right password takes back only its own attempt, since
// anyone can make an account to sign in with: the address's wrong ones age out.
const addressLockout = createLockout({ windowMs: 15 * 60 * 1000, softLimit: 5, capMs: HOUR })
// For one username, from any address, the wait starts at the tenth within 24 hours. A right password, or a password reset
// by the admin, starts it again from nothing.
const usernameLockout = createLockout({ windowMs: 24 * HOUR, softLimit: 10, capMs: HOUR })
// However it fails (an unknown username, an account with no password, a wrong password or a declined account), a sign-in
// answers no sooner than this after it came in, so how long it takes says nothing about which it was.
const FAILED_SIGN_IN_MS = 500
// Each check of a typed AI key is a call to Anthropic, so an account may make only so many an hour.
const aiKeyCheckLimit = createRateLimit({ windowMs: HOUR, max: 10 })
// Five sign-ups an hour from one address. Only the sign-ups that are made count.
const signupLimit = createRateLimit({ windowMs: HOUR, max: 5 })
// Sixty AI calls an hour for each account, the three apps together. Only calls that go on to Anthropic count.
const aiCallLimit = createRateLimit({ windowMs: HOUR, max: 60 })
const SIGN_UPS_CLOSED = 'Sign-ups are closed for now.'
const signInCookie = (req, token) => setCookie(req, COOKIE, token, COOKIE_SECS)

/** Whether the account limit has been reached. Waiting and approved accounts count, the admin's too; declined ones do not. */
const signUpsClosed = () => countActiveAccounts(db) >= accountLimit(db)

/** Resolves once performance.now() has reached `deadline`. A timer can fire a little early, so it waits again if it has to. */
async function waitUntil(deadline) {
  for (let left = deadline - performance.now(); left > 0; left = deadline - performance.now()) {
    await new Promise((resolve) => setTimeout(resolve, Math.ceil(left)))
  }
}

/**
 * A new account waits for the admin's approval, already signed in. All that can be checked without the password's hash
 * is checked first, so a sign-up that is refused costs no scrypt.
 */
async function signup(req, res) {
  const body = (await readJson(req, 10_000)) ?? {}
  const from = addressKey(addressOf(req))
  const problem = checkPassword(body.password)
  if (problem) fail(400, problem)
  const fields = { username: body.username, displayName: body.displayName }
  checkNewUser(db, fields)
  if (signUpsClosed()) fail(403, SIGN_UPS_CLOSED)
  // The go is taken before the hash, so that sign-ups sent all at once from one address can't start more than five hashes;
  // one that is refused after all gives it back.
  const takenAt = Date.now()
  if (!signupLimit.take(from, takenAt)) fail(429, 'Too many sign-ups from here. Try again later.')
  let user, now
  try {
    const passwordHash = await hashPassword(body.password)
    // In one step with making the account, since during the hash another sign-up may have taken the last place, or this
    // name (which createUser checks again).
    now = Date.now()
    if (signUpsClosed()) fail(403, SIGN_UPS_CLOSED)
    user = createUser(db, { ...fields, passwordHash, now })
  } catch (err) {
    signupLimit.giveBack(from, takenAt)
    throw err
  }
  const connecting = connectRequest(req, now)
  const token = startSession(db, user.id, now, 'password')
  // The admin's phone is told, but the reply doesn't wait for it. notifySignup never throws, and were it ever to, the catch
  // keeps that from ending the server.
  notifySignup(config, { displayName: user.displayName, username: user.username, method: 'password', from: connecting ? connecting.app.name : null }).catch(() => {})
  send(res, 200, { status: user.status, user: withAiKey(findUser(db, user.id)) }, { 'Set-Cookie': [signInCookie(req, token), ...connectCookieAfterSignIn(req, connecting, token, now)] })
}

/**
 * Signs in with a username and a password. Each attempt is counted as wrong, against the address and the username, in
 * the same step as their waits are checked and before the password is: so attempts sent all at once can't all get past
 * the check before any of them is counted. A right password then takes its own attempt back.
 */
async function login(req, res) {
  const arrived = performance.now()
  const body = (await readJson(req, 10_000)) ?? {}
  const address = addressOf(req), from = addressKey(address)
  const key = normaliseUsername(body.username)?.key   // none for a name that is not allowed, which no account has
  const now = Date.now()
  const lockedOut = lockoutMessage(addressLockout.wait(from, now), key ? usernameLockout.wait(key, now) : 0)
  if (lockedOut) return send(res, 429, { error: lockedOut })
  addressLockout.fail(from, now)
  if (key) usernameLockout.fail(key, now)

  const found = findUserByUsername(db, body.username)
  const hash = found ? passwordHashOf(db, found.id) : null
  let right = false
  if (hash) right = await verifyPassword(body.password, hash)
  // With no hash to check against, the password is checked against a dummy one: the same work, and never a way in.
  else await verifyPassword(body.password, DUMMY_HASH)
  // The check takes a while, and meanwhile the admin may have reset the password, or declined or deleted the account. So
  // the account is read again, and the password counts only while the account still has the hash it was checked against.
  // From here to the session nothing waits.
  const user = right ? findUser(db, found.id) : null
  if (!user || passwordHashOf(db, user.id) !== hash) right = false
  if (!right || user.status === 'declined') {
    console.log(`Sign-in failed from ${address}`)
    await waitUntil(arrived + FAILED_SIGN_IN_MS)
    if (!right) return send(res, 401, { error: 'Wrong username or password.' })
    fail(403, 'This account was not approved.', { status: 'declined' })
  }
  addressLockout.forgiveOne(from, now)
  usernameLockout.clear(key)
  const signedInAt = Date.now()
  const token = startSession(db, user.id, signedInAt, 'password')
  const cookies = [signInCookie(req, token), ...connectCookieAfterSignIn(req, connectRequest(req, signedInAt), token, signedInAt)]
  send(res, 200, { status: user.status, user: withAiKey(findUser(db, user.id)) }, { 'Set-Cookie': cookies })
}

/* ---------- Signing in with Google ---------- */

const FLOW_COOKIE = 'tidal_g'
// The flow cookie goes back only to Google's two routes: the callback is the one that reads it.
const FLOW_PATH = '/auth/google/'
// What signs the flow cookie: the secret the first start made.
const cookieSecret = getSetting(db, 'cookie_secret')
const redirectUri = `${config.publicUrl}/auth/google/callback`
// The state of each flow that has come back, with when it came back, oldest first. Each is kept for as long as its
// cookie could still be read, so that a flow counts once.
const usedFlows = new Map()
// Thirty starts in 15 minutes from one address: plenty for a person, and a cap on anything that starts sign-in after sign-in.
const googleStartLimit = createRateLimit({ windowMs: 15 * 60 * 1000, max: 30 })

/** Marks a flow's state as used, and forgets those whose cookies have expired. Gives false when it was used before. */
function useFlow(state, now) {
  for (const [old, at] of usedFlows) {
    if (at > now - config.google.flowMs) break   // the rest came back later
    usedFlows.delete(old)
  }
  if (usedFlows.has(state)) return false
  usedFlows.set(state, now)
  return true
}

/** Sends the browser on to `location`, setting `cookies` if there are any. */
function redirect(res, location, cookies = []) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', 'Set-Cookie': cookies, ...SECURITY_HEADERS })
  res.end()
}

// Google's name as a display name, which is 1 to 60 characters: trimmed and cut to 60, never through the middle of a
// character (half an emoji would be saved as �). A missing or blank one is left out, so the display name is the username.
const displayNameFrom = (name) => name?.trim().slice(0, 60).replace(/[\uD800-\uDBFF]$/, '') || undefined

/**
 * Sends the browser to Google to choose an account. What the callback needs goes in a signed cookie that lasts as long
 * as the flow may: the state, the PKCE verifier, the nonce, and with ?link=1 the account signed in on this browser
 * (?link=1 without a sign-in is a plain sign-in). A link is for someone who has only just signed in, by either method, and
 * not for whoever finds a sign-in left behind: from one that began over ten minutes ago the browser goes straight back, to
 * /?google=stale, without going to Google. Past 30 starts in 15 minutes from one address, it goes to /?signin=failed instead (with &connect=1 when an app's sign-in is waiting).
 */
function googleStart(req, res) {
  const now = Date.now(), { flowMs } = config.google
  const address = addressOf(req)
  const linking = new URL(req.url, 'http://tidal').searchParams.get('link') === '1'
  if (!googleStartLimit.take(addressKey(address), now)) {
    console.log(`Too many Google sign-in starts from ${address}`)
    // An app's sign-in waiting in this browser stays in progress (as with a failure on the way back); a link never is one.
    return redirect(res, !linking && connectRequest(req, now) ? '/?signin=failed&connect=1' : '/?signin=failed')
  }
  const token = cookieValue(req, COOKIE)
  const link = linking ? sessionUser(db, token, now)?.id ?? null : null
  if (link && !signedInRecently(db, token, now)) return redirect(res, '/?google=stale')
  const { verifier, challenge } = newPkce()
  const state = crypto.randomBytes(32).toString('base64url'), nonce = crypto.randomBytes(32).toString('base64url')
  const flow = signFlow(cookieSecret, { kind: 'google', state, verifier, nonce, link, exp: now + flowMs })
  redirect(res, startUrl(config.google, { redirectUri, state, challenge, nonce }), [setCookie(req, FLOW_COOKIE, flow, Math.ceil(flowMs / 1000), FLOW_PATH)])
}

/**
 * Makes a waiting account for a Google account Tidal hasn't seen, linked to it. An unknown Google account always gets an
 * account of its own: none is ever found by its email. Google's email is kept only once Google has checked it, but it
 * suggests the username either way.
 */
function newGoogleAccount({ sub, email, emailVerified, name }, now) {
  const checkedEmail = emailVerified ? email : null
  let user
  inTransaction(db, () => {
    user = createUser(db, { username: usernameFromEmail(db, email), displayName: displayNameFrom(name), email: checkedEmail, now })
    linkIdentity(db, user.id, 'google', sub, checkedEmail, now)
  })
  return user
}

/**
 * Links a checked Google account to the account that started the link, which has to be the one signed in on this browser
 * now, and not declined. One already linked to another account is refused (by linkIdentity), and so is any but the one
 * the account has, if it has one.
 */
function linkGoogle(req, linkId, { sub, email, emailVerified }, now) {
  const user = sessionUser(db, cookieValue(req, COOKIE), now)
  if (user?.id !== linkId) throw new GoogleError('this browser is not signed in to the account that started the link')
  if (user.status === 'declined') throw new GoogleError('the account that started the link was declined')
  linkIdentity(db, user.id, 'google', sub, emailVerified ? email : null, now)
}

/**
 * Where Google sends the browser back. The flow cookie has to be this server's, unexpired and for this state, and a flow
 * counts once. Google's code is then swapped for an ID token, which is checked. A flow started with ?link=1 links that
 * Google account to the account signed in here (to /?google=linked); any other signs in, as the account the Google
 * account is linked to or as a new waiting one (to /). The answer is always a redirect, and it clears the flow cookie.
 * Anything wrong goes to /?signin=failed, or to /?google=failed once the cookie has shown a link, with the reason logged.
 * When an app's connect request is waiting (connectRequest) and the flow is a sign-in, success goes to /?connect=resume and
 * the failures add &connect=1, so the page goes on with the request; a link is the same as ever.
 */
async function googleCallback(req, res) {
  const address = addressOf(req)
  const params = new URL(req.url, 'http://tidal').searchParams
  const cookies = [setCookie(req, FLOW_COOKIE, '', 0, FLOW_PATH)]
  // An app that sent the person here (see connectStart) is waiting for the sign-in; the page is told, to go on with it.
  const connecting = connectRequest(req, Date.now())
  let linking = false
  const back = (to) => (connecting && !linking ? `${to}&connect=1` : to)
  try {
    const value = cookieValue(req, FLOW_COOKIE)
    const flow = readFlow(cookieSecret, value, Date.now())
    if (!flow) throw new GoogleError(value ? 'the flow cookie is not ours or has expired' : 'there is no flow cookie')
    // Both flow cookies are signed with one secret, so which one this is must be said in it: a connect request is not a flow.
    if (flow.kind !== 'google') throw new GoogleError('the flow cookie is not a Google flow')
    linking = Boolean(flow.link)
    if (params.get('state') !== flow.state) throw new GoogleError("the state is not the flow cookie's")
    // Used up before Google is asked anything, so that a copy sent meanwhile is refused too.
    if (!useFlow(flow.state, Date.now())) throw new GoogleError('the flow was used before')
    const code = params.get('code')
    if (!code) throw new GoogleError('Google sent no code')
    const idToken = await exchangeCode(config.google, { code, verifier: flow.verifier, redirectUri })
    const googleAccount = await verifyIdToken(config.google, idToken, { nonce: flow.nonce, now: Date.now() })

    // From here to the answer nothing waits, so what is checked is still so when it is acted on.
    const now = Date.now()
    if (linking) {
      linkGoogle(req, flow.link, googleAccount, now)
      return redirect(res, '/?google=linked', cookies)
    }
    const known = findUserByIdentity(db, 'google', googleAccount.sub)
    if (known?.status === 'declined') {
      console.log(`Google sign-in failed from ${address}: the account was declined`)
      return redirect(res, back('/?signin=declined'), cookies)
    }
    if (!known && signUpsClosed()) {
      console.log(`Google sign-in failed from ${address}: sign-ups are closed`)
      return redirect(res, back('/?signin=closed'), cookies)
    }
    const user = known ?? newGoogleAccount(googleAccount, now)
    // Only a new account is announced, and, as with a password sign-up, nothing waits for the admin's phone to be told.
    if (!known) notifySignup(config, { displayName: user.displayName, username: user.username, method: 'google', from: connecting ? connecting.app.name : null }).catch(() => {})
    // '/?connect=resume' is only a hint to the page: the hand-over without a tap is allowed by the connect cookie (see connectRequest).
    const token = startSession(db, user.id, now, 'google')
    redirect(res, connecting ? '/?connect=resume' : '/', [...cookies, signInCookie(req, token), ...connectCookieAfterSignIn(req, connecting, token, now)])
  } catch (err) {
    const what = linking ? 'Linking Google' : 'Google sign-in'
    // A refusal's words give the reason and nothing from the request or from Google; anything else is a fault in Tidal.
    if (err instanceof GoogleError || err instanceof HttpError) console.log(`${what} failed from ${address}: ${err.message}`)
    else console.error(`${what} failed from ${address}:`, err)
    redirect(res, linking ? '/?google=failed' : back('/?signin=failed'), cookies)
  }
}

/** Google's two routes, which are there only when Google sign-in is set up. */
function googleRoutes(req, res, route) {
  if (!config.google) return send(res, 404, { error: 'Not found.' })
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' })
  if (route === '/start') return googleStart(req, res)
  if (route === '/callback') return googleCallback(req, res)
  send(res, 404, { error: 'Not found.' })
}

/* ---------- Signing in to Notes, GetFlashed and Blank ---------- */

const CONNECT_COOKIE = 'tidal_connect'
const CONNECT_SECS = 600
// The state and the PKCE challenge are 32 random bytes in base64url.
const CONNECT_SHAPE = /^[A-Za-z0-9_-]{43}$/
const VIAS = ['password', 'google', 'signup']
const NO_CONNECT = { error: 'No sign-in to continue.' }
// How long after a sign-in made for a connect request the page may hand over without a tap.
const AUTO_MS = 120_000
const sha256hex = (text) => crypto.createHash('sha256').update(text).digest('hex')

/**
 * Where an app sends the browser to sign in (GET /connect?app&state&code_challenge&via). What is asked is kept in a signed
 * cookie, not in the page's address, for as long as the person may take to sign in (CONNECT_SECS), and the browser goes on to
 * the page, which asks /api/connect what it is for. Anything wrong, including an app that has no address or key set here, goes
 * to /?connect=invalid with no cookie, so nothing is kept for a request that could never be answered.
 */
function connectStart(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' })
  const params = new URL(req.url, 'http://tidal').searchParams
  // A parameter given twice is not guessed at.
  const one = (name) => (params.getAll(name).length === 1 ? params.get(name) : null)
  const app = one('app'), state = one('state'), challenge = one('code_challenge'), via = one('via')
  const known = Object.hasOwn(config.apps, app) ? config.apps[app] : null
  if (!known || !canSignIn(known) || !CONNECT_SHAPE.test(state) || !CONNECT_SHAPE.test(challenge) || !VIAS.includes(via)) {
    return redirect(res, '/?connect=invalid')
  }
  const flow = signFlow(cookieSecret, { kind: 'connect', app, state, challenge, via, exp: Date.now() + CONNECT_SECS * 1000 })
  redirect(res, '/?connect=1', [setCookie(req, CONNECT_COOKIE, flow, CONNECT_SECS)])
}

/**
 * The sign-in an app asked for, from the request's connect cookie: the app's settings and the state, challenge and via it sent,
 * or null when there is no cookie, it is not ours, it has run out, or the app can no longer sign in (its address or key was
 * unset since). What is in the cookie is checked again, though only this server can sign one.
 * It is a connect cookie only if its payload says `kind: 'connect'`, so the Google flow cookie, signed with the same secret,
 * can never be taken for one. `auto` and `autoUntil` are in it only after a sign-in made while it was held (connectCookieAfterSignIn).
 * @returns {{ app: import('./config.mjs').AppConfig, state: string, challenge: string, via: string, exp: number, auto: string | null, autoUntil: number }
 *   | null}
 */
function connectRequest(req, now) {
  const flow = readFlow(cookieSecret, cookieValue(req, CONNECT_COOKIE), now)
  if (!flow || flow.kind !== 'connect') return null
  const app = Object.hasOwn(config.apps, flow.app) ? config.apps[flow.app] : null
  const shaped = (value) => typeof value === 'string' && CONNECT_SHAPE.test(value)
  if (!app || !canSignIn(app) || !shaped(flow.state) || !shaped(flow.challenge) || !VIAS.includes(flow.via)) return null
  return {
    app, state: flow.state, challenge: flow.challenge, via: flow.via, exp: flow.exp,
    auto: typeof flow.auto === 'string' ? flow.auto : null, autoUntil: Number.isFinite(flow.autoUntil) ? flow.autoUntil : 0,
  }
}

/**
 * The connect cookie to send back with a sign-in that has just started the session `token`, when `connecting` (from
 * connectRequest) was waiting: the same request and expiry, marked with that session (a hash of its token) for AUTO_MS, which is
 * what lets the page hand over without a tap (readConnect). Only a sign-in made here can set the mark, since only this server
 * signs the cookie; a page that merely sends the browser to /?connect=resume cannot. Nothing when none was waiting.
 * @returns {string[]}  Set-Cookie values
 */
function connectCookieAfterSignIn(req, connecting, token, now) {
  if (!connecting) return []
  const { app, state, challenge, via, exp } = connecting
  const flow = signFlow(cookieSecret, { kind: 'connect', app: app.id, state, challenge, via, exp, auto: sha256hex(token), autoUntil: now + AUTO_MS })
  return [setCookie(req, CONNECT_COOKIE, flow, Math.max(1, Math.ceil((exp - now) / 1000)))]
}

/**
 * GET /api/connect: what the page is signing in to and how it was asked to, for anyone, signed in or not, and `auto`: whether
 * the page may hand over without a tap. That is so only for the session that signed in while this request was held, and only for
 * AUTO_MS after (connectCookieAfterSignIn); a connect request made by /connect, or a session that was already there, never has it.
 */
function readConnect(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' })
  const now = Date.now()
  const connecting = connectRequest(req, now)
  if (!connecting) return send(res, 404, NO_CONNECT)
  const token = cookieValue(req, COOKIE)
  const auto = connecting.auto !== null && now < connecting.autoUntil && token !== '' && sessionUser(db, token, now) !== null &&
    sameSecret(sha256hex(token), connecting.auto)
  send(res, 200, { app: { id: connecting.app.id, name: connecting.app.name }, via: connecting.via, auto })
}

/**
 * POST /api/connect/approve: the signed-in person lets the app have them. A code for this account, the app and its
 * challenge is made, the connect cookie is cleared (the request is answered), and the page is told where to send the browser.
 * A declined account gets nothing; a waiting one gets a code, and the app is told it is waiting when it swaps it.
 */
function approveConnect(req, res, user) {
  refuseDeclined(user)
  const now = Date.now()
  const connecting = connectRequest(req, now)
  if (!connecting) return send(res, 404, NO_CONNECT)
  const code = createCode(db, { app: connecting.app.id, userId: user.id, challenge: connecting.challenge, now })
  const query = new URLSearchParams({ code, state: connecting.state })
  send(res, 200, { redirect: `${connecting.app.url}/auth/callback?${query}` }, { 'Set-Cookie': setCookie(req, CONNECT_COOKIE, '', 0) })
}

/** POST /api/connect/cancel: the person turns the app down, signed in or not. The cookie is cleared and the browser goes back. */
function cancelConnect(req, res) {
  const connecting = connectRequest(req, Date.now())
  if (!connecting) return send(res, 404, NO_CONNECT)
  send(res, 200, { redirect: `${connecting.app.url}/?signin=cancelled` }, { 'Set-Cookie': setCookie(req, CONNECT_COOKIE, '', 0) })
}

/* ---------- The app's API ---------- */

/**
 * How an account's island journey is worked out (journey.mjs): its hand-added sessions count only for the admin, while the
 * admin switch is on.
 */
const journeyOptions = (userId) => ({ countsManual: userId === adminId && adminCountsManual(), timeZone: config.timeZone })

/** The state the page is sent, as of now. */
const stateFor = (userId, s = store.get(userId)) => publicState(s, Date.now(), journeyOptions(userId))

/** Every change replies with the whole state, so the app simply shows what it gets back. */
async function change(req, res, userId, fn) {
  const body = (await readJson(req, 100_000)) ?? {}
  await store.change(userId, (s) => fn(s, body, Date.now()))
  send(res, 200, stateFor(userId))
}

// The last example made, with the day it was made for. The example is worked out from the time alone (example.mjs) and is
// the same all day, so it is made again only for a new day, and a crowd of visitors costs a lookup instead of a pass over ten
// weeks of made-up sessions.
let previewCache = null

/**
 * What visitors who aren't signed in are shown: a made-up example on Candy Isle (example.mjs), the same shapes as a real
 * account's numbers and island journey. Nothing of the admin's, or anyone's, is in it, and no account is read.
 */
function preview(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' })
  const now = Date.now()
  const day = dayKey(now, config.timeZone)
  if (previewCache?.day !== day) {
    previewCache = { day, ...examplePreview(now, config.timeZone) }
  }
  send(res, 200, { preview: previewCache.preview, journey: previewCache.journey, generatedAt: now })
}

/** Whether the page should offer Google sign-in: only when it is set up. Asked before anyone signs in. */
function authOptions(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' })
  send(res, 200, { google: Boolean(config.google) })
}

async function api(req, res, route) {
  const method = req.method
  // A browser sends Origin with every change; one from another site is refused before anything is read.
  if (method !== 'GET' && crossSite(req, config.publicUrl)) return send(res, 403, { error: 'Cross-site request refused.' })
  if (method !== 'GET' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    return send(res, 415, { error: 'Send JSON.' })
  }
  if (route === '/signup' && method === 'POST') return signup(req, res)
  if (route === '/login' && method === 'POST') return login(req, res)
  if (route === '/preview') return preview(req, res)
  if (route === '/auth-options') return authOptions(req, res)
  if (route === '/connect') return readConnect(req, res)
  if (route === '/connect/cancel' && method === 'POST') return cancelConnect(req, res)

  // Who is signed in is read from the database on every request, so a change of status counts at once.
  const token = cookieValue(req, COOKIE)
  const user = sessionUser(db, token, Date.now())
  if (!user) return send(res, 401, { error: 'Sign in first.' })
  // Sent with the replies the app polls for, so the cookie lasts as long as the session it stands for.
  const keepSignedIn = { 'Set-Cookie': signInCookie(req, token) }
  if (route === '/me' && method === 'GET') return send(res, 200, { user: withAiKey(user), apps: appLinks() }, keepSignedIn)
  // The person's own account: open to a waiting account as well as an approved one, as /me is, but each of these refuses a
  // declined one (refuseDeclined).
  if (route === '/me' && method === 'PATCH') return changeOwnAccount(req, res, token, user)
  if (route === '/me/ai-key' && method === 'PUT') return saveOwnAiKey(req, res, user)
  if (route === '/me/ai-key' && method === 'DELETE') return removeOwnAiKey(res, user)
  if (route === '/me' && method === 'DELETE') return deleteOwnAccount(req, res, token, user)
  if (route === '/me/google' && method === 'DELETE') return unlinkGoogle(req, res, token, user)
  if (route === '/connect/approve' && method === 'POST') return approveConnect(req, res, user)
  if (route === '/me/sign-out-everywhere' && method === 'POST') return signOutEverywhere(req, res, user)
  if (route === '/logout' && method === 'POST') {
    endSession(db, token)
    return send(res, 200, { ok: true }, { 'Set-Cookie': setCookie(req, COOKIE, '', 0) })
  }

  // The admin's own routes. Anyone else, of any status, is told so here, before the study data's checks below.
  if (route.startsWith('/admin/')) {
    if (user.role !== 'admin') fail(403, 'Only the admin can do that.')
    return adminRoutes(req, res, route)
  }

  // The rest is the account's own study data, which only an approved account has.
  if (user.status === 'pending') fail(403, 'Waiting for approval.', { status: 'pending' })
  if (user.status !== 'approved') fail(403, 'This account was not approved.', { status: 'declined' })
  const id = user.id

  if (route === '/state' && method === 'GET') {
    const s = store.get(id)
    const known = new URL(req.url, 'http://tidal').searchParams.get('rev')
    if (known !== null && Number(known) === s.rev) return send(res, 200, { rev: s.rev, unchanged: true }, keepSignedIn)
    return send(res, 200, stateFor(id, s), keepSignedIn)
  }
  if (route === '/subjects' && method === 'POST') {
    return change(req, res, id, (s, body, now) => addSubject(s, body.name, body.color, now))
  }
  const subjectRoute = route.match(/^\/subjects\/([\w-]{1,100})$/)
  if (subjectRoute && method === 'PATCH') {
    return change(req, res, id, (s, body, now) => updateSubject(s, subjectRoute[1], body, now))
  }
  if (subjectRoute && method === 'DELETE') {
    return change(req, res, id, (s, body, now) => deleteSubject(s, subjectRoute[1], now))
  }
  if (route === '/exams' && method === 'POST') {
    return change(req, res, id, (s, body, now) => createExam(s, body, now))
  }
  const examRoute = route.match(/^\/exams\/([\w-]{1,100})$/)
  if (examRoute && method === 'PATCH') {
    return change(req, res, id, (s, body, now) => updateExam(s, examRoute[1], body, now))
  }
  if (examRoute && method === 'DELETE') {
    return change(req, res, id, (s, body, now) => deleteExam(s, examRoute[1], now))
  }
  if (route === '/timer' && method === 'POST') {
    const body = (await readJson(req, 10_000)) ?? {}
    if (body.action === 'activity') await activity(id)
    else await store.change(id, (s) => timerAction(s, body.action, body.subjectId, {}, Date.now()))
    return send(res, 200, stateFor(id))
  }
  if (route === '/journey/seen' && method === 'POST') {
    return change(req, res, id, (s, body, now) => { s.journeySeenAt = now })
  }
  if (route === '/settings' && method === 'PATCH') {
    return change(req, res, id, (s, body, now) => updateSettings(s, body, now))
  }
  if (route === '/sessions' && method === 'POST') {
    return change(req, res, id, (s, body, now) => addManualSession(s, body, now))
  }
  const sessionRoute = route.match(/^\/sessions\/([\w-]{1,100})$/)
  if (sessionRoute && method === 'PATCH') {
    return change(req, res, id, (s, body, now) => updateSession(s, sessionRoute[1], body, now))
  }
  if (sessionRoute && method === 'DELETE') {
    return change(req, res, id, (s) => deleteSession(s, sessionRoute[1]))
  }
  if (route === '/sessions' && method === 'DELETE') {
    return change(req, res, id, (s, body) => {
      if (body.confirm !== 'clear') fail(400, 'Confirm clearing all sessions.')
      clearSessions(s)
    })
  }
  send(res, 404, { error: 'Not found.' })
}

/* ---------- Your own account ---------- */

const PASSWORD_CHANGED = 'Your password was changed meanwhile. Try again.'

/**
 * Turns a declined account away from these routes, with the answer the study routes give it. Were it let delete itself, its
 * username and its Google link would be free for a new sign-up; it asks the admin, who can still delete it.
 */
function refuseDeclined(user) {
  if (user.status === 'declined') fail(403, 'This account was not approved.', { status: 'declined' })
}

/**
 * The check of the current password for a change to how the account is signed in to (a new password, or taking Google off),
 * and for deleting the account.
 * `hash` is the account's password hash, read in the same step; none (null) means nothing to prove, and then nothing is
 * counted. The check counts against the address's and the username's lockouts just as a sign-in does (see login), so a stolen
 * sign-in can't guess the password here: the waits are checked (429) and this attempt is counted, both before the password
 * is, so that attempts sent all at once can't all get past the check before any of them is counted. A wrong or missing
 * password is 403. It does not pad its answer, since the account is already known.
 *
 * Gives the function to call, in the same step as the change is saved, that takes this attempt back from the address and clears
 * the username's wrong guesses. Before that the caller reads the hash again: the password counts only while the account still
 * has the hash it was checked against.
 */
async function proveCurrentPassword(req, user, hash, currentPassword) {
  const key = normaliseUsername(user.username).key
  if (hash === null) return () => usernameLockout.clear(key)
  const address = addressOf(req), from = addressKey(address), now = Date.now()
  const lockedOut = lockoutMessage(addressLockout.wait(from, now), usernameLockout.wait(key, now))
  if (lockedOut) fail(429, lockedOut)
  addressLockout.fail(from, now)
  usernameLockout.fail(key, now)
  if (!(await verifyPassword(currentPassword, hash))) {
    console.log(`Wrong current password from ${address}`)
    fail(403, "That isn't your current password.")
  }
  return () => {
    addressLockout.forgiveOne(from, now)
    usernameLockout.clear(key)
  }
}

/** The account as the page gets it: with whether it has an AI key that can be used (one that decrypts under this server's key). */
/** The other study apps that have an address, in the usual order, for the links in the page's header. */
function appLinks() {
  return Object.values(config.apps).filter((a) => a.url).map(({ id, name, url }) => ({ id, name, url }))
}

function withAiKey(user) {
  return { ...user, aiKey: config.dataKey ? readAiKey(db, config.dataKey, user.id) !== null : false }
}

/**
 * Saves the account's own Anthropic key, once Anthropic has accepted it. The key is never sent back, logged or put in an error.
 */
async function saveOwnAiKey(req, res, user) {
  refuseDeclined(user)
  if (!config.dataKey) fail(503, "AI isn't set up on this server.")
  const body = (await readJson(req, 10_000)) ?? {}
  const key = typeof body.key === 'string' ? body.key.trim() : ''
  if (!key.startsWith('sk-ant-')) fail(400, "That doesn't look like an Anthropic key (they start with sk-ant-).")
  if (!aiKeyCheckLimit.take(user.id, Date.now())) fail(429, 'Too many tries. Try again later.')
  const verdict = await checkKey(config.ai.apiUrl, key)
  if (verdict === 'refused') fail(400, 'Anthropic refused that key.')
  if (verdict !== 'ok') fail(502, "Couldn't reach Anthropic to check the key. Try again.")
  saveAiKey(db, config.dataKey, user.id, key)
  res.writeHead(204, { 'Cache-Control': 'no-store', ...SECURITY_HEADERS })
  res.end()
}

function removeOwnAiKey(res, user) {
  refuseDeclined(user)
  removeAiKey(db, user.id)
  res.writeHead(204, { 'Cache-Control': 'no-store', ...SECURITY_HEADERS })
  res.end()
}

/**
 * Changes the signed-in account's display name, email address and/or password, whichever the body has. A new password needs
 * the current one (see proveCurrentPassword). An account with no password yet, which signs in with Google alone, has none to
 * give, so its first password needs a sign-in that began through Google less than ten minutes ago.
 *
 * A request that is refused changes nothing. What can be checked without a password's hash is checked first, so a refusal
 * costs no hashing and counts no guess. Then come the awaits (the current password checked, the new one hashed), and once
 * the last is over the hash is read again and everything is saved in one step. A new password ends the account's other
 * sign-ins, and its sign-ins to the apps. The device that asked stays signed in, its sign-in given a new cookie in place of
 * `token` in that same step, so that a copy of the old one, taken before, is no use.
 */
async function changeOwnAccount(req, res, token, user) {
  refuseDeclined(user)
  const body = (await readJson(req, 10_000)) ?? {}
  const { currentPassword, newPassword } = body
  checkProfile(body)
  const changingPassword = newPassword !== undefined
  if (changingPassword) {
    const problem = checkPassword(newPassword)
    if (problem) fail(400, problem)
  }

  // A first password is given with no proof of the old one, so whoever held a stolen sign-in could give the account a password
  // of their own, which its owner would not know and could not change. It has to come from a sign-in that has only just begun
  // through Google instead.
  const before = passwordHashOf(db, user.id)
  if (changingPassword && before === null && !signedInRecently(db, token, Date.now(), 'google')) {
    fail(403, 'Sign in with Google again to set a password.')
  }
  const forgive = changingPassword ? await proveCurrentPassword(req, user, before, currentPassword) : null
  const hash = changingPassword ? await hashPassword(newPassword) : null

  // Those took a while, and meanwhile the admin may have reset the password, or another request may have changed it. The
  // current password counts only while the account still has the hash it was checked against. From here to the answer
  // nothing waits.
  if (changingPassword && passwordHashOf(db, user.id) !== before) fail(409, PASSWORD_CHANGED)
  let fresh = null
  inTransaction(db, () => {
    updateProfile(db, user.id, body)
    if (hash) {
      setPasswordHash(db, user.id, hash)
      endAllSessions(db, user.id, token)
      // A new password also ends the account's sign-ins to Notes, GetFlashed and Blank, which learn of it at their next check.
      revokeGrants(db, user.id, 'revoked', Date.now())
      fresh = replaceToken(db, token)
    }
  })
  forgive?.()
  send(res, 200, { user: withAiKey(findUser(db, user.id)) }, fresh ? { 'Set-Cookie': signInCookie(req, fresh) } : {})
}

/**
 * Deletes the signed-in account once its username has been typed to confirm, in any case, as at sign-in, and it has been
 * proved, as for a new password: with the current password (see proveCurrentPassword), or for an account with no password,
 * which signs in with Google alone, by a sign-in that began through Google less than ten minutes ago. So a stolen sign-in,
 * which can read the username, can't end the account. Its data and its sign-ins go with it, as when the admin deletes it.
 * The admin's account is refused before anything is checked, as deleteUser would refuse it, so the admin is not asked for
 * anything first and no guess is counted.
 *
 * As with changeOwnAccount, what can be checked without the hash comes first, so a refusal there counts no guess, and once
 * the check is over the hash is read again: the password counts only while the account still has the hash it was checked against.
 */
async function deleteOwnAccount(req, res, token, user) {
  refuseDeclined(user)
  if (user.role === 'admin') fail(403, "The admin account can't be deleted.")
  const body = (await readJson(req, 10_000)) ?? {}
  const typed = normaliseUsername(body.confirm)?.key
  if (typed !== normaliseUsername(user.username).key) fail(400, 'Type your username to confirm.')
  const before = passwordHashOf(db, user.id)
  if (before === null && !signedInRecently(db, token, Date.now(), 'google')) fail(403, 'Sign in with Google again to delete your account.')
  const forgive = await proveCurrentPassword(req, user, before, body.currentPassword)
  if (passwordHashOf(db, user.id) !== before) fail(409, PASSWORD_CHANGED)
  removeAccount(user.id)
  forgive()
  send(res, 200, { ok: true }, { 'Set-Cookie': setCookie(req, COOKIE, '', 0) })
}

/**
 * Ends every sign-in of the signed-in account: each Tidal session, this device's too, and each grant the apps hold, which they
 * learn at their next check. It is open to an account of any status, as it only takes access away.
 */
function signOutEverywhere(req, res, user) {
  inTransaction(db, () => {
    endAllSessions(db, user.id)
    revokeGrants(db, user.id, 'revoked', Date.now())
  })
  send(res, 200, { ok: true }, { 'Set-Cookie': setCookie(req, COOKIE, '', 0) })
}

/**
 * Takes Google sign-in off the signed-in account. It needs the current password (see proveCurrentPassword), so that a stolen
 * sign-in can't cut the owner off from signing in with Google, and the account has to have a password first, or the person
 * could no longer sign in. The account's other devices are signed out, as by a new password, since one of them may have come
 * in through a link that isn't the person's. The device that asked stays signed in with a new cookie in place of `token`,
 * also as with a new password.
 */
async function unlinkGoogle(req, res, token, user) {
  refuseDeclined(user)
  const { currentPassword } = (await readJson(req, 10_000)) ?? {}
  const before = passwordHashOf(db, user.id)
  if (before === null) fail(400, 'Set a password first, so you can still sign in.')
  const forgive = await proveCurrentPassword(req, user, before, currentPassword)
  if (passwordHashOf(db, user.id) !== before) fail(409, PASSWORD_CHANGED)
  let fresh = null
  inTransaction(db, () => {
    unlinkIdentities(db, user.id, 'google')
    endAllSessions(db, user.id, token)
    fresh = replaceToken(db, token)
  })
  forgive()
  send(res, 200, { user: withAiKey(findUser(db, user.id)) }, fresh ? { 'Set-Cookie': signInCookie(req, fresh) } : {})
}

/* ---------- The admin's API ---------- */

// The one route that approves and the one that declines each set one status; a request never says which to set.
const STATUS_OF = { approve: 'approved', decline: 'declined' }
// Whether the admin's hand-added sessions count (text, 'true' unless saved as 'false'); Part 3's island progress reads it.
const MANUAL_COUNTS = 'admin_manual_counts'

/** Every account, the admin first, each with the seconds it has studied in all and the apps it is signed in to, and the account limit. */
function listAccounts() {
  // Added up from what is saved, so that listing accounts does not bring a declined account's data back into memory.
  const totals = new Map(db.prepare(`
    SELECT user_state.user_id AS id, SUM(json_extract(session.value, '$.duration')) AS secs
    FROM user_state, json_each(user_state.json, '$.sessions') AS session
    GROUP BY user_state.user_id
  `).all().map((row) => [row.id, row.secs]))
  const apps = appsSignedIn(db)
  return {
    accounts: listUsers(db).map((user) => ({ ...user, totalSecs: totals.get(user.id) ?? 0, apps: apps.get(user.id) ?? [] })),
    accountLimit: accountLimit(db),
  }
}

/** Refuses a change to the admin's own account. His password is changed on his own page, not through these routes. */
function refuseAdmin(id) {
  if (findUser(db, id)?.role === 'admin') fail(403, "The admin account can't be changed.")
}

/**
 * Approves or declines an account, never the admin's own. Approving gives an account that has no study data its empty
 * state, together with the new status. Declining lets go of the account's data in memory (it stays saved) and ends its grants.
 */
function changeStatus(id, status) {
  refuseAdmin(id)
  const now = Date.now()
  inTransaction(db, () => {
    setStatus(db, id, status, now)
    // A declined account's sign-ins to the apps end for good: approving it again does not bring them back, only a new sign-in does.
    if (status === 'declined') revokeGrants(db, id, 'declined', now)
    if (status === 'approved' && !store.get(id)) store.create(id, emptyState(now))
  })
  if (status === 'declined') store.forget(id)
  return findUser(db, id)
}

/**
 * Gives an account, never the admin's own, a temporary password, which only this reply shows, and signs the account out
 * everywhere, the apps included. Wrong guesses no longer hold its username up, so the person can sign in with it straight away.
 */
async function resetPassword(id) {
  refuseAdmin(id)
  const temporaryPassword = newTemporaryPassword()
  const passwordHash = await hashPassword(temporaryPassword)
  inTransaction(db, () => {
    setPasswordHash(db, id, passwordHash)
    endAllSessions(db, id)
    // Whoever held the old password may hold a grant too, so the apps' sign-ins end with it.
    revokeGrants(db, id, 'revoked', Date.now())
  })
  usernameLockout.clear(normaliseUsername(findUser(db, id).username).key)
  return temporaryPassword
}

/**
 * Deletes an account (never the admin's); its data and sign-ins go with it. Its grants end as 'deleted' and the deletion is
 * recorded in the same step, so the apps are told at their next check and can tidy up their own copies (/internal/deleted-accounts).
 * An id that is no account, or the admin's, fails in deleteUser and records nothing.
 */
function removeAccount(id) {
  const now = Date.now()
  inTransaction(db, () => {
    deleteUser(db, id)
    revokeGrants(db, id, 'deleted', now)
    recordDeletion(db, id, now)
  })
  store.forget(id)
}

/** Whether the admin's hand-added sessions count towards his islands: the admin switch, on unless turned off. */
function adminCountsManual() {
  return getSetting(db, MANUAL_COUNTS, 'true') !== 'false'
}

const adminConfig = () => ({ accountLimit: accountLimit(db), adminHandAddedCount: adminCountsManual() })

/**
 * Changes the account limit and/or whether the admin's hand-added sessions count. Both are checked before either is saved.
 * Turning the switch on or off changes the admin's island journey, so his state is saved again (one more rev): his page's next
 * poll then gets the new journey instead of "unchanged".
 */
async function changeConfig(req) {
  const body = (await readJson(req, 10_000)) ?? {}
  const { accountLimit: limit, adminHandAddedCount: counts } = body
  if (counts !== undefined && typeof counts !== 'boolean') fail(400, 'Turn counting hand-added sessions on or off.')
  const switched = counts !== undefined && counts !== adminCountsManual()
  inTransaction(db, () => {
    if (limit !== undefined) setAccountLimit(db, limit)
    if (counts !== undefined) setSetting(db, MANUAL_COUNTS, String(counts))
  })
  if (switched) await store.change(adminId, () => {})
}

/** Routes for the admin, who has been checked by now. */
async function adminRoutes(req, res, route) {
  const method = req.method
  if (route === '/admin/accounts' && method === 'GET') return send(res, 200, listAccounts())
  const statusRoute = route.match(/^\/admin\/accounts\/([\w-]{1,100})\/(approve|decline)$/)
  if (statusRoute && method === 'POST') return send(res, 200, { account: changeStatus(statusRoute[1], STATUS_OF[statusRoute[2]]) })
  const resetRoute = route.match(/^\/admin\/accounts\/([\w-]{1,100})\/reset-password$/)
  if (resetRoute && method === 'POST') return send(res, 200, { temporaryPassword: await resetPassword(resetRoute[1]) })
  const accountRoute = route.match(/^\/admin\/accounts\/([\w-]{1,100})$/)
  if (accountRoute && method === 'DELETE') {
    removeAccount(accountRoute[1])
    return send(res, 200, { ok: true })
  }
  if (route === '/admin/config' && method === 'GET') return send(res, 200, adminConfig())
  if (route === '/admin/config' && method === 'PATCH') {
    await changeConfig(req)
    return send(res, 200, adminConfig())
  }
  send(res, 404, { error: 'Not found.' })
}

/* ---------- Notes, GetFlashed and Blank ---------- */

function sameSecret(given, secret) {
  const a = crypto.createHash('sha256').update(String(given)).digest()
  const b = crypto.createHash('sha256').update(secret).digest()
  return crypto.timingSafeEqual(a, b)
}

/**
 * Who is calling /internal, from its bearer key: `{ app }` for an app's own key, `{ old: true }` for the old shared sync key
 * (which counts only while TIDAL_SYNC_KEY is set), or null. A key that is not set is never compared, so an empty bearer matches none.
 */
function callerOf(req) {
  const header = String(req.headers.authorization ?? '')
  if (!header.startsWith('Bearer ')) return null
  const given = header.slice(7)
  for (const app of APPS) {
    if (config.apps[app].key && sameSecret(given, config.apps[app].key)) return { app }
  }
  return config.syncKey && sameSecret(given, config.syncKey) ? { old: true } : null
}

const WRONG_KEY = { error: 'Wrong key.' }
// What the old sync key can still reach: the routes that act on an account's study data, as they did before accounts, for the apps
// that had them then. Blank has never used it: it comes in with its own key and a grant, so the old key can't name it.
const OLD_ROUTE = /^\/(timer|reconcile\/(notes|flashcards)|exams\/flashcards)$/
const OLD_APPS = ['notes', 'flashcards']

/**
 * Notes, GetFlashed and Blank call /internal with their own key, and for anything of an account's own also send the grant Tidal gave
 * them when that account signed in (X-Tidal-Grant), so that what they do is done for that account and no other. The old shared
 * sync key, while it is set, still acts on the admin's account with no grant, as before accounts.
 * A request that came through the tunnel (Cloudflare adds cf-connecting-ip) is refused whatever it carries: these routes are
 * for the servers on this network, not the internet.
 */
async function internal(req, res, route) {
  if (req.headers['cf-connecting-ip'] !== undefined) return send(res, 403, { error: 'Internal routes are not open from outside.' })
  if (!KEYS_SET) return send(res, 503, { error: 'Syncing is not set up on this server.' })
  const caller = callerOf(req)
  if (!caller) return send(res, 401, WRONG_KEY)
  const grant = req.headers['x-tidal-grant']
  if (caller.old) {
    // The old key must never be mixed with a grant: whose account would the request be for?
    if (grant !== undefined) return send(res, 400, { error: 'The sync key takes no grant.' })
    if (!OLD_ROUTE.test(route)) return send(res, 401, WRONG_KEY)
    return accountRoutes(req, res, route, adminId, undefined, OLD_APPS)
  }

  if (route === '/connect/token' && req.method === 'POST') return swapCode(req, res, caller.app)
  if (route === '/account' && req.method === 'GET') {
    const checked = checkGrant(db, { app: caller.app, grant, now: Date.now(), allowPending: true })
    if (!checked.user) return send(res, checked.status, checked.body)
    return send(res, 200, { account: accountOf(checked.user) })
  }

  // The list of deleted accounts is for the apps' own tidying, so it needs a key and no grant.
  if (route === '/deleted-accounts' && req.method === 'GET') return send(res, 200, { accounts: deletedAccounts(db, Date.now()) })

  if (route === '/ai' && req.method === 'POST') return aiCall(req, res, caller.app, grant)

  // The app a per-account route is for: the timer's is named in the request, the others belong to one app. It is checked before
  // the grant, so one app's key can never be used to look at another app's grants.
  let wanted, body
  const reconciling = route.match(/^\/reconcile\/(notes|flashcards)$/)
  if (route === '/timer' && req.method === 'GET') {
    wanted = new URL(req.url, 'http://tidal').searchParams.get('app')
  } else if (route === '/timer' && req.method === 'POST') {
    body = (await readJson(req, 10_000)) ?? {}
    wanted = body.app
  } else if (reconciling && req.method === 'POST') {
    wanted = reconciling[1]
  } else if (route === '/exams/flashcards' && req.method === 'POST') {
    wanted = 'flashcards'
  } else if (route === '/study/blank' && req.method === 'GET') {
    wanted = 'blank'
  } else if (route === '/subjects/blank' && req.method === 'POST') {
    wanted = 'blank'
  } else if ((route === '/notes/list' || route === '/notes/item') && req.method === 'GET') {
    wanted = 'blank'
  } else if (route === '/cards' && req.method === 'POST') {
    wanted = 'blank'
  } else {
    return send(res, 404, { error: 'Not found.' })
  }
  if (!APPS.includes(wanted)) return send(res, 400, { error: 'Unknown app.' })
  if (wanted !== caller.app) return send(res, 403, { error: 'Not for this app.' })
  // The up-to-2 MB body is read before the grant is checked: the account may be declined or deleted while it arrives, and the
  // check has to be the last thing before the write. A body that is too big or not JSON is only reported once the grant is
  // good, so a bad grant is answered as it always was.
  let bodyError
  if (body === undefined && req.method === 'POST') {
    try { body = (await readJson(req, 2_000_000)) ?? {} } catch (err) { bodyError = err }
  }
  const checked = checkGrant(db, { app: caller.app, grant, now: Date.now() })
  if (!checked.user) return send(res, checked.status, checked.body)
  if (bodyError) throw bodyError
  return accountRoutes(req, res, route, checked.user.id, body, APPS)
}

const AI_BODY_LIMIT = 12_000_000
const AI_MAX_IMAGES = 20
const AI_PROVIDER_COPY = {
  key: 'Anthropic refused your AI key. Check it in Tidal.',
  busy: 'Anthropic is busy. Try again in a minute.',
  other: "Anthropic didn't answer properly.",
}

// The request body as text, or null when it goes over the limit, in which case the 413 has been sent already: before anything is
// read when Content-Length says so, otherwise as soon as the limit is passed.
function readAiBody(req, res) {
  const tooLarge = () => {
    send(res, 413, { error: 'too_large' })
    // Closing the connection with upload still coming would reset it and could lose the 413 (Connection: close does that too: Node
    // destroys the socket once the answer is out), so the rest is read and thrown away, nothing kept, and the connection is
    // destroyed only if that has not finished in 5 seconds.
    const giveUp = setTimeout(() => req.destroy(), 5000)
    giveUp.unref()
    req.once('end', () => clearTimeout(giveUp))
    req.once('close', () => clearTimeout(giveUp))
    req.resume()
    return null
  }
  if (Number(req.headers['content-length']) > AI_BODY_LIMIT) return Promise.resolve(tooLarge())
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0, over = false
    req.on('data', (chunk) => {
      if (over) return
      size += chunk.length
      if (size > AI_BODY_LIMIT) { over = true; chunks.length = 0; resolve(tooLarge()); return }
      chunks.push(chunk)
    })
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks).toString('utf8')) })
    req.on('error', (err) => { if (!over) reject(err) })
  })
}

// What is wrong with an /internal/ai request, in a few plain words, or null when it is fine.
function aiProblem(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return 'Send a JSON object.'
  if (b.tier !== 'fast' && b.tier !== 'strong') return 'tier must be fast or strong.'
  if (!Number.isInteger(b.maxTokens) || b.maxTokens < 1 || b.maxTokens > 16000) return 'maxTokens must be a whole number from 1 to 16000.'
  if (!Array.isArray(b.content) || b.content.length === 0) return 'content must be a list with something in it.'
  let images = 0
  for (const part of b.content) {
    if (!part || typeof part !== 'object') return 'Each part of content must be an object.'
    if (part.type === 'text') {
      if (typeof part.text !== 'string' || !part.text) return 'A text part needs text.'
    } else if (part.type === 'image') {
      if (part.mediaType !== 'image/jpeg' && part.mediaType !== 'image/png') return 'An image must be image/jpeg or image/png.'
      if (typeof part.data !== 'string' || !part.data) return 'An image needs its data.'
      if (++images > AI_MAX_IMAGES) return `At most ${AI_MAX_IMAGES} images.`
    } else {
      return 'A part must be text or an image.'
    }
  }
  return null
}

/**
 * POST /internal/ai: an app asks Anthropic something for an account, with that account's own key, which never leaves here.
 * Checked in this order: the app's key and the account's grant, whether AI is set up, the size of the body, the request itself,
 * the account's key, then the hour's limit, so that only a call that goes to Anthropic is counted.
 */
async function aiCall(req, res, app, grant) {
  const first = checkGrant(db, { app, grant, now: Date.now() })
  if (!first.user) return send(res, first.status, first.body)
  if (!config.dataKey) return send(res, 503, { error: 'not_set_up', message: "AI isn't set up on this server." })
  const text = await readAiBody(req, res)
  if (text === null) return
  let body
  try { body = JSON.parse(text || 'null') } catch { return send(res, 400, { error: 'bad_request', message: 'Send valid JSON.' }) }
  const problem = aiProblem(body)
  if (problem) return send(res, 400, { error: 'bad_request', message: problem })
  // The account may have been declined or deleted while the body arrived, so the grant is checked again before anything is spent.
  const checked = checkGrant(db, { app, grant, now: Date.now() })
  if (!checked.user) return send(res, checked.status, checked.body)
  const key = readAiKey(db, config.dataKey, checked.user.id)
  if (!key) return send(res, 409, { error: 'no_key' })
  if (!aiCallLimit.take(checked.user.id, Date.now())) return send(res, 429, { error: 'busy' })

  const strong = body.tier === 'strong'
  // If the app hangs up before the answer is sent, stop waiting on Anthropic too.
  const hangup = new AbortController()
  res.on('close', () => { if (!res.writableFinished) hangup.abort() })
  const answer = await askAnthropic({
    apiUrl: config.ai.apiUrl, key, model: strong ? config.ai.strongModel : config.ai.fastModel, strong,
    maxTokens: body.maxTokens, content: body.content, timeoutMs: config.ai.timeoutMs, signal: hangup.signal,
  })
  if (answer.error === 'aborted') return   // nobody is left to answer
  if (answer.ok) {
    if (answer.stopReason === 'refusal') return send(res, 422, { error: 'refused' })
    if (answer.stopReason === 'max_tokens') return send(res, 422, { error: 'too_long' })
    return send(res, 200, { text: answer.text })
  }
  if (answer.error === 'timeout') return send(res, 504, { error: 'timeout' })
  const s = answer.status
  const message = s === 401 || s === 403 ? AI_PROVIDER_COPY.key : s === 429 || s === 529 ? AI_PROVIDER_COPY.busy : AI_PROVIDER_COPY.other
  return send(res, 502, { error: 'provider', message })
}

/**
 * POST /internal/connect/token: the app swaps the one-time code it was sent back with for the account and a grant. Every
 * failure, including an account that was declined or deleted after the code was made, is the one answer invalid_code. The code
 * is taken and the grant made with nothing awaited between, so two swaps of one code cannot both succeed.
 */
async function swapCode(req, res, app) {
  const body = (await readJson(req, 10_000)) ?? {}
  const now = Date.now()
  const userId = takeCode(db, { app, code: body.code, codeVerifier: body.codeVerifier, now })
  const user = userId === null ? null : findUser(db, userId)
  if (!user || user.status === 'declined') return send(res, 400, { error: 'invalid_code' })
  send(res, 200, { account: accountOf(user), grant: issueGrant(db, { app, userId: user.id, now }) })
}

/**
 * The timer, study, reconcile and exams routes, on the study data of `userId`: the admin for the old sync key, the grant's account for
 * an app. `given` is the body of a POST that has already been read (the timer's, to see which app it is for; the others, so that the
 * grant is checked after it). `timerApps` is the apps whose timer the caller may name: for an app's own key all of them (internal()
 * has matched the app to the key by now), for the old sync key only the ones it knew before Blank.
 */
async function accountRoutes(req, res, route, userId, given, timerApps) {
  if (route === '/timer') {
    const app = req.method === 'GET' ? new URL(req.url, 'http://tidal').searchParams.get('app') : null
    if (req.method === 'GET') {
      if (!timerApps.includes(app)) return send(res, 400, { error: 'Unknown app.' })
      return send(res, 200, appTimerState(store.get(userId), app, config, Date.now()))
    }
    if (req.method === 'POST') {
      const body = given ?? (await readJson(req, 10_000)) ?? {}
      if (!timerApps.includes(body.app)) return send(res, 400, { error: 'Unknown app.' })
      if (body.action === 'activity') await activity(userId)
      else await store.change(userId, (s) => appTimerAction(s, body.app, body, Date.now()))
      return send(res, 200, appTimerState(store.get(userId), body.app, config, Date.now()))
    }
  }
  // Blank's read of the account's subjects and exams. Only Blank's own key and grant get here: OLD_ROUTE leaves it out.
  if (route === '/study/blank' && req.method === 'GET') return send(res, 200, blankStudy(store.get(userId)))
  // Blank adding a subject by name, or given back the one of that name; saved only when one is made. Only Blank's own key
  // and grant get here, as for its read.
  if (route === '/subjects/blank' && req.method === 'POST') {
    const { subject } = await store.maybeChange(userId, (s) => {
      const added = blankSubject(s, given?.name, Date.now())
      return { changed: added.made, value: added }
    })
    return send(res, 200, { subject: { id: subject.id, name: subject.name, color: subject.color } })
  }
  // Blank's notes from Notes and its cards for GetFlashed, which Tidal passes on (relay.mjs): only Blank's own key and grant get
  // here, as for its read. The account is the grant's; nothing Blank sent but the note's id and the cards goes on to the app.
  if (route === '/notes/list' && req.method === 'GET') {
    const answer = await callApp(config, 'notes', { path: '/notes', account: userId })
    if (!Array.isArray(answer?.notes)) badAnswer('notes')
    // The links are read once the answer is in, so they are as they are now.
    const subjectOf = noteSubjects(store.get(userId))
    const notes = answer.notes.filter(isRecord).map((note) => ({ ...note, subjectId: subjectOf.get(note.notebookId) ?? null }))
    return send(res, 200, { notes })
  }
  if (route === '/notes/item' && req.method === 'GET') {
    const id = new URL(req.url, 'http://tidal').searchParams.get('id')
    // The same rule for an id as Blank's, and never . or .., which would climb out of the note's place in Notes' path.
    if (!id || !NOTE_ID.test(id) || id === '.' || id === '..') fail(400, 'Name a note.')
    const answer = await callApp(config, 'notes', { path: `/notes/${encodeURIComponent(id)}`, account: userId })
    if (!isRecord(answer?.note)) badAnswer('notes')
    const subjectId = noteSubjects(store.get(userId)).get(answer.note.notebookId) ?? null
    return send(res, 200, { note: { ...answer.note, subjectId } })
  }
  if (route === '/cards' && req.method === 'POST') {
    // Checked, and the deck found, before GetFlashed is called: a subject with no deck is 409 no_deck and nothing is sent.
    const { deckId, cards } = cardsForDeck(store.get(userId), given)
    const answer = await callApp(config, 'flashcards', { method: 'POST', path: '/cards', account: userId, body: { deckId, cards } })
    if (!Number.isInteger(answer?.added)) badAnswer('flashcards')
    return send(res, 200, { added: answer.added })
  }
  const match = route.match(/^\/reconcile\/(notes|flashcards)$/)
  if (match && req.method === 'POST') {
    const body = given ?? (await readJson(req, 2_000_000)) ?? {}
    const actions = await store.maybeChange(userId, (s) => {
      const round = reconcile(s, match[1], body, Date.now())
      return { changed: round.changed, value: round.actions }
    })
    return send(res, 200, { actions })
  }
  if (route === '/exams/flashcards' && req.method === 'POST') {
    const body = given ?? (await readJson(req, 2_000_000)) ?? {}
    const actions = await store.maybeChange(userId, (s) => {
      const round = reconcileExams(s, body, Date.now())
      return { changed: round.changed, value: round.actions }
    })
    return send(res, 200, { actions })
  }
  send(res, 404, { error: 'Not found.' })
}

const NOTE_ID = /^[\w.:-]{1,200}$/
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/* ---------- The app itself ---------- */

async function serveApp(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' })
  if (await serveStatic(req, res, config.distDir)) return
  send(res, 404, { error: 'Not found.' })
}

async function handle(req, res) {
  const { pathname } = new URL(req.url ?? '/', 'http://tidal')
  if (pathname.startsWith('/api/')) return api(req, res, pathname.slice(4))
  if (pathname.startsWith('/internal/')) return internal(req, res, pathname.slice(9))
  if (pathname.startsWith('/auth/google/')) return googleRoutes(req, res, pathname.slice(12))
  if (pathname === '/connect') return connectStart(req, res)
  return serveApp(req, res)
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    const status = Number.isInteger(err?.status) ? err.status : 500
    if (status === 500) console.error(err)
    if (res.headersSent) res.destroy()
    // A refusal can say more than its message, such as { status: 'pending' } for an account waiting for approval.
    else send(res, status, status === 500 ? { error: 'Something went wrong on the server.' } : { error: err.message, ...err.extra })
  })
})

server.listen(config.port, config.host, () => {
  console.log(`Tidal is running on http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`)
  console.log(`Data is stored in ${config.dataDir}${KEYS_SET ? '' : " (Notes, GetFlashed and Blank can't reach Tidal: no app keys and no TIDAL_SYNC_KEY)"}`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close()
    // Each change is saved before it is answered, so there is nothing left to write.
    db.close()
    process.exit(0)
  })
}
