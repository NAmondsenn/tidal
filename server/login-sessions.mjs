/**
 * Sign-in sessions: what the `tidal` cookie stands for. Each row of `login_sessions` is one device signed in to one account.
 * A session also keeps how the sign-in began, with a password or through Google, and when: signedInRecently() tells what
 * only someone who has just signed in may do, and it is never the use of a session that makes it recent.
 *
 * The cookie holds a random token, handed out once by startSession(), or by replaceToken() in place of the old one. Only a
 * SHA-256 hash of it is stored, so a copy of the database cannot be used to sign in. A session lasts SESSION_DAYS from when
 * it was last used. Whether the account is waiting, approved or declined is never kept here: sessionUser() gives the account
 * as it is in the database now.
 * Signing in, and a session being moved on, also mark the account as last used (its `last_seen_at`, which the admin's list shows).
 * Times are milliseconds since 1970, passed in as `now`: nothing here reads the clock.
 */
import crypto from 'node:crypto'
import { findUser } from './accounts.mjs'

/** How long a session lasts after it was last used. */
export const SESSION_DAYS = 90
/** How long after it began a sign-in still counts as recent. */
export const RECENT_MS = 10 * 60 * 1000

const DAY = 24 * 60 * 60 * 1000
// Using a session moves its end on, but only when it was last moved on over an hour ago, so a busy page is not a write on every request.
const MOVE_ON_AFTER = 60 * 60 * 1000
// How many sessions one account keeps: signing in on one more device ends the oldest.
const SESSIONS_PER_ACCOUNT = 50

const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex')

// A time that is missing or not a number would make a session that never ends (nothing is ever later than NaN), so it is refused.
function requireTime(now) {
  if (!Number.isFinite(now)) throw new TypeError(`Expected a time in milliseconds, but got ${String(now)}.`)
}

// A sign-in that did not say how it began could not be told from one made with a password, so it is refused.
function requireMethod(method) {
  if (method !== 'password' && method !== 'google') throw new TypeError(`Expected a sign-in method of 'password' or 'google', but got ${String(method)}.`)
}

// Marks an account as last used at `now`, the time the admin's list shows.
function markSeen(db, userId, now) {
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, userId)
}

/**
 * Signs an account in on a new device: makes a session that lasts SESSION_DAYS from `now`, marks the account as last used
 * at `now`, and gives the token, the only time it exists in full. `method` is how the sign-in began, 'password' or 'google',
 * and `now` is when. An account keeps its newest 50 sessions, so starting one more ends the oldest.
 * @returns {string}
 */
export function startSession(db, userId, now, method) {
  requireTime(now)
  requireMethod(method)
  const token = crypto.randomBytes(32).toString('base64url')
  db.prepare(`
    INSERT INTO login_sessions (token_hash, user_id, method, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)
  `).run(hashOf(token), userId, method, now, now, now + SESSION_DAYS * DAY)
  markSeen(db, userId, now)
  // The newest is the one started last; sessions started in the same millisecond rank in the order they were added (rowid).
  db.prepare(`
    DELETE FROM login_sessions
    WHERE user_id = ? AND rowid NOT IN (
      SELECT rowid FROM login_sessions WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
    )
  `).run(userId, userId, SESSIONS_PER_ACCOUNT)
  return token
}

/**
 * The account a token is signed in as, or null when it is not a session (or no longer one). A session that has expired
 * is deleted here. One that was last moved on over an hour ago gets a new end, SESSION_DAYS from `now`, and the account is
 * marked as seen at `now`.
 * @returns {import('./accounts.mjs').User | null}
 */
export function sessionUser(db, token, now) {
  requireTime(now)
  if (typeof token !== 'string' || token === '') return null
  const tokenHash = hashOf(token)
  const session = db.prepare('SELECT user_id, last_seen_at, expires_at FROM login_sessions WHERE token_hash = ?').get(tokenHash)
  if (!session) return null
  if (session.expires_at <= now) {
    db.prepare('DELETE FROM login_sessions WHERE token_hash = ?').run(tokenHash)
    return null
  }
  if (now - session.last_seen_at > MOVE_ON_AFTER) {
    db.prepare('UPDATE login_sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?').run(now, now + SESSION_DAYS * DAY, tokenHash)
    markSeen(db, session.user_id, now)
  }
  return findUser(db, session.user_id)
}

/**
 * Whether the sign-in a token stands for began less than RECENT_MS before `now`, and through `method` when one is named (any
 * method when not). Using a session moves its end on but never when it began, so a sign-in does not become recent by use.
 * A token that is not a session is not recent.
 */
export function signedInRecently(db, token, now, method = null) {
  requireTime(now)
  if (method !== null) requireMethod(method)
  if (typeof token !== 'string' || token === '') return false
  const session = db.prepare('SELECT method, created_at FROM login_sessions WHERE token_hash = ?').get(hashOf(token))
  return Boolean(session) && now - session.created_at < RECENT_MS && (method === null || session.method === method)
}

/**
 * Gives the session that `token` stands for a new token, and gives that back; null when the token is not a session. All else
 * about the session is kept: how and when the sign-in began, so the ten-minute rules still count from then, when it was last
 * used and when it ends. The old token no longer signs in.
 * @returns {string | null}
 */
export function replaceToken(db, token) {
  if (typeof token !== 'string' || token === '') return null
  const fresh = crypto.randomBytes(32).toString('base64url')
  const { changes } = db.prepare('UPDATE login_sessions SET token_hash = ? WHERE token_hash = ?').run(hashOf(fresh), hashOf(token))
  return changes === 1 ? fresh : null
}

/** Signs one device out. A token that is not a session does nothing. */
export function endSession(db, token) {
  if (typeof token !== 'string') return
  db.prepare('DELETE FROM login_sessions WHERE token_hash = ?').run(hashOf(token))
}

/** Signs an account out everywhere, apart from the device that holds `exceptToken` (for the person who has just changed their password). */
export function endAllSessions(db, userId, exceptToken = null) {
  const except = typeof exceptToken === 'string' ? hashOf(exceptToken) : null
  // IS NOT, unlike <>, can be compared with null: with no token to spare, every session of the account goes.
  db.prepare('DELETE FROM login_sessions WHERE user_id = ? AND token_hash IS NOT ?').run(userId, except)
}
