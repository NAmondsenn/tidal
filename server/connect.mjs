/**
 * Signing in to Notes, GetFlashed and Blank through Tidal: the one-time codes, the grants and the record of deleted accounts.
 *
 * After someone approves an app, Tidal makes a code (createCode) bound to that app, that account and the app's PKCE
 * challenge. The app swaps it once, within CODE_MS, by proving it holds the verifier (takeCode), and Tidal then gives it a
 * grant (issueGrant): a long-lived token the app sends with each request, and checkGrant says whose it is, or why it no longer
 * works. Only a SHA-256 hash of a code or a grant is stored, so a copy of the database cannot be used to sign in.
 * A grant ends by being revoked (revokeGrants), not by being deleted, so that the app can be told why; an account's grants
 * outlive the account (the table has no foreign key to users) and then answer "deleted". Ended grants and deletions are kept
 * KEEP_ENDED_MS, then pruneConnect() drops them.
 * Times are milliseconds since 1970, passed in as `now`: nothing here reads the clock.
 */
import crypto from 'node:crypto'
import { findUser } from './accounts.mjs'
import { APP_NAMES } from './config.mjs'

/** How long a code can be swapped for after it is made. */
export const CODE_MS = 60_000
/** How many live grants one account keeps for one app: signing in once more ends the oldest. */
export const GRANTS_PER_APP = 50
/** How long an ended grant, and the record of a deleted account, is kept. */
export const KEEP_ENDED_MS = 90 * 24 * 60 * 60 * 1000

// Using a grant moves its last use on, but only when that was over an hour ago, so a sync round every 15 seconds is not a write.
const MOVE_ON_AFTER = 60 * 60 * 1000
const REASONS = ['revoked', 'declined', 'deleted']

const hashOf = (secret) => crypto.createHash('sha256').update(secret).digest('hex')

// A time that is missing or not a number would make a code that never expires (nothing is ever later than NaN), so it is refused.
function requireTime(now) {
  if (!Number.isFinite(now)) throw new TypeError(`Expected a time in milliseconds, but got ${String(now)}.`)
}

/**
 * What an app is told about an account: no email, no password state, nothing it has no use for.
 * @param {import('./accounts.mjs').User} user
 * @returns {{ id: string, username: string, displayName: string, status: string, role: string }}
 */
export function accountOf(user) {
  return { id: user.id, username: user.username, displayName: user.displayName, status: user.status, role: user.role }
}

/**
 * Makes a code for `app` to swap for a grant, good until CODE_MS after `now`. `challenge` is base64url(SHA-256(verifier)).
 * The code is given once, here: only its hash is stored.
 * @returns {string}
 */
export function createCode(db, { app, userId, challenge, now }) {
  requireTime(now)
  const code = crypto.randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO connect_codes (code_hash, app, user_id, challenge, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(hashOf(code), app, userId, challenge, now, now + CODE_MS)
  return code
}

/**
 * Swaps a code for the account it was made for: the account's id, or null. The code is used up the moment it is found, whatever
 * is wrong with the attempt (another app, too late, a wrong verifier), so a code can be tried once and guessing a verifier
 * costs a new sign-in. The row is taken in one statement, so two swaps at once cannot both get it.
 * @returns {string | null}
 */
export function takeCode(db, { app, code, codeVerifier, now }) {
  requireTime(now)
  if (typeof code !== 'string' || code === '') return null
  const row = db.prepare('DELETE FROM connect_codes WHERE code_hash = ? RETURNING app, user_id, challenge, expires_at').get(hashOf(code))
  if (!row || row.app !== app || now >= row.expires_at) return null
  if (typeof codeVerifier !== 'string') return null
  // Both sides are base64url of 32 bytes, so equal-length buffers; one that is not is not a match, and timingSafeEqual would throw.
  const expected = Buffer.from(row.challenge)
  const given = Buffer.from(crypto.createHash('sha256').update(codeVerifier).digest('base64url'))
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? row.user_id : null
}

/**
 * Gives `app` a grant for the account, and ends the account's oldest live grants for that app beyond GRANTS_PER_APP (ended
 * ones do not count; they go by age in pruneConnect). The grant is given once, here: only its hash is stored.
 * @returns {string}
 */
export function issueGrant(db, { app, userId, now }) {
  requireTime(now)
  const grant = crypto.randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO grants (grant_hash, app, user_id, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)')
    .run(hashOf(grant), app, userId, now, now)
  // The newest is the one made last; grants made in the same millisecond rank in the order they were added (rowid).
  db.prepare(`
    DELETE FROM grants
    WHERE user_id = ? AND app = ? AND revoked_at IS NULL AND rowid NOT IN (
      SELECT rowid FROM grants WHERE user_id = ? AND app = ? AND revoked_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT ?
    )
  `).run(userId, app, userId, app, GRANTS_PER_APP)
  return grant
}

const refused = (status, body) => ({ status, body })

/**
 * Whose grant this is, for `app`: `{ user }`, or the refusal to send back as `{ status, body }`. A grant that is not one, or is
 * another app's, is 401 unknown_grant; one that has ended, whose account is gone, or whose account is declined is 403
 * grant_ended with the reason; one whose account is still waiting is refused as `pending` unless `allowPending`.
 * Using a good grant moves its last use on when that was over an hour ago.
 * @returns {{ user: import('./accounts.mjs').User } | { status: 401 | 403, body: object }}
 */
export function checkGrant(db, { app, grant, now, allowPending = false }) {
  requireTime(now)
  const unknown = () => refused(401, { error: 'unknown_grant' })
  if (typeof grant !== 'string' || grant === '') return unknown()
  const row = db.prepare('SELECT app, user_id, last_used_at, revoked_at, revoked_reason FROM grants WHERE grant_hash = ?').get(hashOf(grant))
  if (!row || row.app !== app) return unknown()
  const ended = (reason) => refused(403, { error: 'grant_ended', reason })
  if (row.revoked_at !== null) return ended(row.revoked_reason)
  const user = findUser(db, row.user_id)
  if (!user) return ended('deleted')
  if (user.status === 'declined') return ended('declined')
  if (user.status === 'pending' && !allowPending) return ended('pending')
  if (now - row.last_used_at > MOVE_ON_AFTER) {
    db.prepare('UPDATE grants SET last_used_at = ? WHERE grant_hash = ?').run(now, hashOf(grant))
  }
  return { user }
}

/**
 * Ends all of an account's live grants, for every app, with `reason` ('revoked', 'declined' or 'deleted'). A grant that has
 * already ended keeps the reason it ended with.
 * @returns {number} how many grants it ended
 */
export function revokeGrants(db, userId, reason, now) {
  requireTime(now)
  if (!REASONS.includes(reason)) throw new TypeError(`Expected a reason of ${REASONS.join(', ')}, but got ${String(reason)}.`)
  return Number(db.prepare('UPDATE grants SET revoked_at = ?, revoked_reason = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, reason, userId).changes)
}

/** Notes that an account was deleted at `now`, for deletedAccounts(). Doing it again keeps the first time. */
export function recordDeletion(db, userId, now) {
  requireTime(now)
  db.prepare('INSERT OR IGNORE INTO deleted_accounts (user_id, deleted_at) VALUES (?, ?)').run(userId, now)
}

/**
 * The accounts deleted in the last KEEP_ENDED_MS, oldest first, so an app can tidy up its own copies of their data.
 * @returns {{ id: string, deletedAt: number }[]}
 */
export function deletedAccounts(db, now) {
  requireTime(now)
  return db.prepare('SELECT user_id, deleted_at FROM deleted_accounts WHERE deleted_at > ? ORDER BY deleted_at, user_id').all(now - KEEP_ENDED_MS)
    .map((row) => ({ id: row.user_id, deletedAt: row.deleted_at }))
}

/**
 * For each account, the apps it has a live grant for, in the order the apps are listed everywhere (config.mjs's APP_NAMES: 'notes',
 * 'flashcards', 'blank'), whatever order the grants were made in; an account with none is not in the map.
 * @returns {Map<string, ('notes' | 'flashcards' | 'blank')[]>}
 */
export function appsSignedIn(db) {
  const apps = new Map()
  const rows = db.prepare('SELECT DISTINCT user_id, app FROM grants WHERE revoked_at IS NULL ORDER BY user_id').all()
  for (const { user_id: id, app } of rows) {
    if (apps.has(id)) apps.get(id).push(app)
    else apps.set(id, [app])
  }
  const order = Object.keys(APP_NAMES)
  for (const list of apps.values()) list.sort((a, b) => order.indexOf(a) - order.indexOf(b))
  return apps
}

/** Drops codes that have run out, grants that ended KEEP_ENDED_MS or more ago, and deletions as old. */
export function pruneConnect(db, now) {
  requireTime(now)
  const cutoff = now - KEEP_ENDED_MS
  db.prepare('DELETE FROM connect_codes WHERE expires_at <= ?').run(now)
  db.prepare('DELETE FROM grants WHERE revoked_at <= ?').run(cutoff)
  db.prepare('DELETE FROM deleted_accounts WHERE deleted_at <= ?').run(cutoff)
}
