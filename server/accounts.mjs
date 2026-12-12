/**
 * Accounts: the people who can sign in to Tidal, kept in the `users` and `identities` tables of the database.
 *
 * Every function takes the open database first. Times are milliseconds since 1970, passed in as `now`: nothing here reads
 * the clock. A request that has to be refused throws through fail(), with the status and the words the person sees.
 * Hashing is in passwords.mjs. Here a password hash is only stored and handed back, and it is never part of a User.
 */
import crypto from 'node:crypto'
import { fail } from './errors.mjs'
import { getSetting, setSetting } from './db.mjs'

/**
 * @typedef {object} User
 * @property {string} id
 * @property {string} username           as the person typed it when they signed up; "Sam" and "sam" are the same account
 * @property {string} displayName
 * @property {string | null} email
 * @property {'admin' | 'user'} role
 * @property {'pending' | 'approved' | 'declined'} status
 * @property {number} createdAt
 * @property {number | null} approvedAt  when the account was approved; null while it is waiting or declined
 * @property {number | null} lastSeenAt  null until the account is first used
 * @property {boolean} hasPassword       can sign in with a username and password
 * @property {boolean} hasGoogle         has a Google account linked
 */

const USERNAME = /^[A-Za-z0-9._-]{3,24}$/
const EMAIL = /^[^\s@]+@[^\s@]+$/
const NO_SUCH_ACCOUNT = 'Account not found.'
const DEFAULT_ACCOUNT_LIMIT = 100

// One row in, one User out. Whether there is a password and a Google account is worked out here, so the hash itself is never read.
const SELECT_USER = `
  SELECT users.id, username, display_name, email, role, status, created_at, approved_at, last_seen_at,
         password_hash IS NOT NULL AS has_password,
         EXISTS (SELECT 1 FROM identities WHERE identities.user_id = users.id AND identities.provider = 'google') AS has_google
  FROM users`

function toUser(row) {
  if (!row) return null
  return {
    id: row.id, username: row.username, displayName: row.display_name, email: row.email, role: row.role, status: row.status,
    createdAt: row.created_at, approvedAt: row.approved_at, lastSeenAt: row.last_seen_at,
    hasPassword: row.has_password === 1, hasGoogle: row.has_google === 1,
  }
}

/* ---------- Usernames ---------- */

/**
 * Checks a username and gives it in the two forms that are needed: as it was typed (without surrounding spaces) to show
 * and keep, and in lower case as the key that decides whether two names are the same.
 * @param {unknown} raw
 * @returns {{ username: string, key: string } | null}  null when it is not an allowed username
 */
export function normaliseUsername(raw) {
  if (typeof raw !== 'string') return null
  const username = raw.trim()
  return USERNAME.test(username) ? { username, key: username.toLowerCase() } : null
}

/**
 * A username to offer someone who signs up with an email address: the part before the @, in lower case, cut down to the
 * allowed characters and 20 of them (so that four digits still fit in 24). Fewer than 3 characters left becomes "user".
 * When that name is taken, 2 digits are added, then 3 and then 4 if need be, until one is free.
 * @returns {string}
 */
export function usernameFromEmail(db, email) {
  const lookup = db.prepare('SELECT 1 FROM users WHERE username_key = ?')
  const isFree = (name) => !lookup.get(name)
  let base = String(email ?? '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 20)
  if (base.length < 3) base = 'user'
  if (isFree(base)) return base
  for (const digits of [2, 3, 4]) {
    // Start at a random number and go round once, so every choice is tried and the names do not run in order.
    const count = 10 ** digits, start = crypto.randomInt(count)
    for (let i = 0; i < count; i++) {
      const name = base + String((start + i) % count).padStart(digits, '0')
      if (isFree(name)) return name
    }
  }
  // The Google path logs this, so it names nothing from the email address.
  throw new Error('No username is free for this email address.')
}

/* ---------- Profile fields ---------- */

// The trimmed display name, which has to be 1 to 60 characters.
function cleanDisplayName(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text.length < 1 || text.length > 60) fail(400, 'Use a display name of 1 to 60 characters.')
  return text
}

// The trimmed email address, or null for a blank one (which clears it). Otherwise it has to look like something@something, up to 200 characters.
function cleanEmail(raw) {
  if (typeof raw !== 'string') fail(400, "That isn't a valid email address.")
  const text = raw.trim()
  if (text === '') return null
  if (text.length > 200) fail(400, 'Use an email address of at most 200 characters.')
  if (!EMAIL.test(text)) fail(400, "That isn't a valid email address.")
  return text
}

/* ---------- Accounts ---------- */

/**
 * Checks what a new account would be made with, and makes nothing: a username that is not allowed or is taken, and a bad
 * display name or email, are refused as createUser refuses them. A display name that is left out or blank becomes the
 * username; one that is given has to pass the same rules as in updateProfile. Sign-up runs this before it hashes the
 * password, so a sign-up that is refused costs no hashing.
 * @returns {{ username: string, key: string, displayName: string, email: string | null }}  what createUser stores
 */
export function checkNewUser(db, { username, displayName, email }) {
  const name = normaliseUsername(username)
  if (!name) fail(400, 'Usernames are 3 to 24 letters, digits, dots, dashes or underscores.')
  const noDisplayName = displayName == null || (typeof displayName === 'string' && displayName.trim() === '')
  const shownName = noDisplayName ? name.username : cleanDisplayName(displayName)
  const address = email == null ? null : cleanEmail(email)
  if (db.prepare('SELECT 1 FROM users WHERE username_key = ?').get(name.key)) fail(409, 'That username is taken.')
  return { username: name.username, key: name.key, displayName: shownName, email: address }
}

/**
 * Makes an account, after the checks in checkNewUser. An account made approved counts as approved from `now`.
 * @returns {User}
 */
export function createUser(db, { username, displayName, email, passwordHash = null, role = 'user', status = 'pending', now }) {
  const made = checkNewUser(db, { username, displayName, email })
  const id = crypto.randomUUID()
  db.prepare(`
    INSERT INTO users (id, username, username_key, display_name, email, role, status, password_hash, created_at, approved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, made.username, made.key, made.displayName, made.email, role, status, passwordHash, now, status === 'approved' ? now : null)
  return findUser(db, id)
}

/** @returns {User | null} */
export function findUser(db, id) {
  return toUser(db.prepare(`${SELECT_USER} WHERE users.id = ?`).get(id))
}

/** Finds an account by the username as typed: case and surrounding spaces do not matter. @returns {User | null} */
export function findUserByUsername(db, raw) {
  const name = normaliseUsername(raw)
  return name ? toUser(db.prepare(`${SELECT_USER} WHERE username_key = ?`).get(name.key)) : null
}

/** The stored password hash, or null when the account has none (or there is no such account). */
export function passwordHashOf(db, id) {
  return db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id)?.password_hash ?? null
}

/** Every account, the admin first and then the newest first. @returns {User[]} */
export function listUsers(db) {
  return db.prepare(`${SELECT_USER} ORDER BY role = 'admin' DESC, created_at DESC, users.rowid DESC`).all().map(toUser)
}

/**
 * Moves an account between waiting, approved and declined. Approving sets `approvedAt` to `now`, unless the account is
 * already approved (then the first time stands); an account that is not approved has no `approvedAt`.
 * @returns {User}
 */
export function setStatus(db, id, status, now) {
  const result = db.prepare(`
    UPDATE users SET status = ?, approved_at = CASE WHEN ? = 'approved' THEN COALESCE(approved_at, ?) ELSE NULL END WHERE id = ?
  `).run(status, status, now, id)
  if (result.changes === 0) fail(404, NO_SUCH_ACCOUNT)
  return findUser(db, id)
}

/** Deletes an account. Its Google links, sign-in sessions and study data go with it (the tables cascade). The admin is never deleted. */
export function deleteUser(db, id) {
  const row = db.prepare('SELECT role FROM users WHERE id = ?').get(id)
  if (!row) fail(404, NO_SUCH_ACCOUNT)
  if (row.role === 'admin') fail(403, "The admin account can't be deleted.")
  db.prepare('DELETE FROM users WHERE id = ?').run(id)
}

/** Stores a password hash from hashPassword(), replacing any earlier one. */
export function setPasswordHash(db, id, hash) {
  const result = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id)
  if (result.changes === 0) fail(404, NO_SUCH_ACCOUNT)
}

/**
 * Checks the display name and/or the email address that are given, as updateProfile does, and saves nothing: so a request
 * that changes more than the profile can refuse a bad one before it does anything else.
 * @returns {{ displayName?: string, email?: string | null }}  the fields that were given, as they would be kept (a blank email is null)
 */
export function checkProfile({ displayName, email } = {}) {
  const checked = {}
  if (displayName !== undefined) checked.displayName = cleanDisplayName(displayName)
  if (email !== undefined) checked.email = cleanEmail(email)
  return checked
}

/**
 * Changes the display name and/or the email address, whichever are given. A blank email removes it.
 * Both are checked before either is saved.
 * @returns {User}
 */
export function updateProfile(db, id, fields = {}) {
  const user = findUser(db, id)
  if (!user) fail(404, NO_SUCH_ACCOUNT)
  const { displayName = user.displayName, email = user.email } = checkProfile(fields)
  db.prepare('UPDATE users SET display_name = ?, email = ? WHERE id = ?').run(displayName, email, id)
  return findUser(db, id)
}

/* ---------- The account limit ---------- */

/** How many accounts count towards the limit: the ones waiting and the ones approved. */
export function countActiveAccounts(db) {
  return db.prepare("SELECT COUNT(*) AS n FROM users WHERE status IN ('pending', 'approved')").get().n
}

const isAccountLimit = (n) => Number.isInteger(n) && n >= 1 && n <= 1000

/** The most accounts allowed. A setting that is not a usable number counts as the default, so the limit can't be lost to a bad value. */
export function accountLimit(db) {
  const n = Number(getSetting(db, 'account_limit', String(DEFAULT_ACCOUNT_LIMIT)))
  return isAccountLimit(n) ? n : DEFAULT_ACCOUNT_LIMIT
}

/** Sets the most accounts allowed: a whole number from 1 to 1000. */
export function setAccountLimit(db, n) {
  if (!isAccountLimit(n)) fail(400, 'Use a whole number from 1 to 1000.')
  setSetting(db, 'account_limit', String(n))
}

/* ---------- Google accounts ---------- */

/** The account a Google (or other provider) account is linked to. `subject` is the provider's own id for the person. @returns {User | null} */
export function findUserByIdentity(db, provider, subject) {
  return toUser(db.prepare(`${SELECT_USER} WHERE users.id = (SELECT user_id FROM identities WHERE provider = ? AND subject = ?)`).get(provider, subject))
}

/**
 * Links an outside account to an account. One that is already linked to a different account is refused, and so is one for an
 * account that already has another at the same provider (an account holds one Google account at most); linking it again to
 * the same one changes nothing.
 */
export function linkIdentity(db, userId, provider, subject, email, now) {
  const owner = db.prepare('SELECT user_id FROM identities WHERE provider = ? AND subject = ?').get(provider, subject)
  if (owner) {
    if (owner.user_id !== userId) fail(409, 'That Google account is already linked to another account.')
    return
  }
  if (db.prepare('SELECT 1 FROM identities WHERE user_id = ? AND provider = ?').get(userId, provider)) {
    fail(409, 'This account already has a Google account linked.')
  }
  db.prepare('INSERT INTO identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(provider, subject, userId, email ?? null, now)
}

/** Removes the link between an account and its account at `provider`. None to remove is no fault. */
export function unlinkIdentities(db, userId, provider) {
  db.prepare('DELETE FROM identities WHERE user_id = ? AND provider = ?').run(userId, provider)
}
