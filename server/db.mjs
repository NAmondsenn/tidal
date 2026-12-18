/**
 * Tidal's database: one SQLite file (tidal.db in the data folder), opened with node:sqlite.
 *
 * openDatabase() opens the file, switches on write-ahead logging and foreign keys, and brings the schema up
 * to date (a version-2 file made before Blank was added to migration 2 is repaired too: see allowBlank). The schema version is
 * kept in SQLite's own `user_version`; 0 is a new, empty file.
 * Times are milliseconds since 1970. getSetting() and setSetting() keep small text settings in the `config` table, and
 * inTransaction() saves several changes together or none of them.
 */
import { DatabaseSync } from 'node:sqlite'

// The two tables of version 2 whose CHECK names the apps. They are kept apart from the migration's text so that allowBlank can make
// them again in exactly this form.
const CONNECT_CODES = `CREATE TABLE connect_codes (
    code_hash TEXT PRIMARY KEY,
    app TEXT NOT NULL CHECK (app IN ('notes','flashcards','blank')),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`
const GRANTS = `CREATE TABLE grants (
    grant_hash TEXT PRIMARY KEY,
    app TEXT NOT NULL CHECK (app IN ('notes','flashcards','blank')),
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
    revoked_at INTEGER,
    revoked_reason TEXT CHECK (revoked_reason IN ('revoked','declined','deleted'))
  )`

// How 239cb30's migration 2 wrote the CHECK in both of those tables. SQLite keeps a table's statement in sqlite_master as it was
// written, with its spaces, newlines and single quotes, so a file made before Blank was added holds this, give or take the spacing.
const TWO_APPS = /CHECK\s*\(\s*app\s+IN\s*\(\s*'notes'\s*,\s*'flashcards'\s*\)\s*\)/

// MIGRATIONS[n] takes a database from version n to version n + 1, so the schema version is MIGRATIONS.length.
const MIGRATIONS = [
  // Version 1.
  //   users           username_key is the username in lower case, which is what makes names unique whatever their case;
  //                   password_hash is null for someone who signs in with Google only.
  //   identities      one row per outside account linked to a person (provider 'google', subject Google's id for them).
  //   login_sessions  token_hash is a hash of the sign-in token, never the token itself; method is how the sign-in began
  //                   ('password' or 'google') and created_at when, which stay as they are however long it is used.
  //   user_state      one JSON document per person holding their study data; rev counts its changes.
  //   config          small text settings, such as account_limit.
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_key TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    email TEXT,
    role TEXT NOT NULL CHECK (role IN ('admin','user')),
    status TEXT NOT NULL CHECK (status IN ('pending','approved','declined')),
    password_hash TEXT,
    created_at INTEGER NOT NULL,
    approved_at INTEGER,
    last_seen_at INTEGER
  );
  CREATE TABLE identities (
    provider TEXT NOT NULL,
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (provider, subject)
  );
  CREATE TABLE login_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    method TEXT NOT NULL CHECK (method IN ('password','google')),
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE user_state (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // Version 2: signing in to Notes, GetFlashed and Blank through Tidal. The two CHECKs name the apps; Blank was added to them here
  // before this version ever ran on a live file, so an app added after that needs a version of its own. A file made before that
  // (the accounts preview's) is repaired by openDatabase instead.
  //   connect_codes   a one-time code handed to an app after approval; code_hash is a hash of the code, never the code itself,
  //                   and challenge is the app's PKCE challenge. The code goes with the account (cascade).
  //   grants          what an app holds to say "this account": grant_hash is a hash of it, never the grant itself.
  //                   user_id has no foreign key on purpose: when an account is deleted its grants stay, so that the app
  //                   is told "deleted" rather than "unknown". revoked_at and revoked_reason are set when one ends.
  //   deleted_accounts  ids of deleted accounts, so an app can tidy up its own copies of their data.
  `
  ${CONNECT_CODES};
  ${GRANTS};
  CREATE INDEX grants_by_account ON grants (user_id, app);
  CREATE TABLE deleted_accounts (
    user_id TEXT PRIMARY KEY,
    deleted_at INTEGER NOT NULL
  );
  `,
  // Version 3: each account's own Anthropic key, encrypted (see ai-key.mjs); null when none is saved.
  `
  ALTER TABLE users ADD COLUMN ai_key_enc TEXT;
  `,
]

/** Runs `work` as one transaction: all of it or none of it. */
export function inTransaction(db, work) {
  db.exec('BEGIN')
  try {
    work()
    db.exec('COMMIT')
  } catch (err) {
    try { db.exec('ROLLBACK') } catch { /* SQLite had already rolled it back */ }
    throw err
  }
}

/**
 * Makes `table` again from `create`, in one go with the caller's transaction, keeping its rows (the `columns` of each, the ones
 * `where` lets through) and the indexes and triggers it had. Nothing refers to the tables this is used on, so nothing else changes.
 */
function remake(db, table, create, columns, where = '') {
  const attached = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL")
    .all(table).map((row) => row.sql)
  db.exec(`CREATE TEMP TABLE kept AS SELECT ${columns} FROM ${table} ${where}`)
  db.exec(`DROP TABLE ${table}`)
  db.exec(create)
  db.exec(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM kept`)
  db.exec('DROP TABLE kept')
  for (const sql of attached) db.exec(sql)
}

/**
 * Makes connect_codes and grants name Blank in a version-2 file that was made before Blank was added to migration 2 (the accounts
 * preview's is one). Such a file is at the latest version, so no migration brings it up to date, and every sign-in to Blank
 * would fail at the database while Notes and GetFlashed went on working. A table is made again, as migration 2 makes it, only
 * when its CHECK is the old two-app list (TWO_APPS) and nothing else: one that names Blank is right, and one that is neither is
 * not this repair's to touch. The two are judged one at a time and made again in one transaction, with every row, index and
 * trigger they had (a code only while its account is there, as the cascade has it); the schema version stays 2. It never throws:
 * what cannot be done is left as it was, with one line in the log, since Notes and GetFlashed must keep working whatever Blank's
 * tables are.
 */
function allowBlank(db, file) {
  try {
    const sqlOf = (table) => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)?.sql ?? ''
    const stale = ['connect_codes', 'grants'].filter((table) => TWO_APPS.test(sqlOf(table)))
    if (stale.length === 0) return
    inTransaction(db, () => {
      if (stale.includes('connect_codes')) {
        remake(db, 'connect_codes', CONNECT_CODES, 'code_hash, app, user_id, challenge, created_at, expires_at', 'WHERE user_id IN (SELECT id FROM users)')
      }
      if (stale.includes('grants')) {
        remake(db, 'grants', GRANTS, 'grant_hash, app, user_id, created_at, last_used_at, revoked_at, revoked_reason')
      }
    })
    console.log(`Rebuilt ${stale.join(' and ')} in ${file} so that Blank can sign in: this version-2 file was made before Blank was added to it. The grants and codes in them were kept.`)
  } catch (err) {
    console.warn(`Could not rebuild the grants and connect_codes tables in ${file} so that Blank can sign in (${err.message}). Blank cannot sign in until that is done; Notes and GetFlashed are not affected.`)
  }
}

/**
 * Opens the database file, creating it (and the schema) when it is new.
 * Refuses a file made by a newer Tidal, so that older code never writes to a schema it does not know.
 * Never refuses over the apps' CHECKs: a version-2 file that has the old two-app lists is repaired, or left with one line saying why not.
 * @param {string} file  path of tidal.db
 * @returns {DatabaseSync}
 */
export function openDatabase(file) {
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA foreign_keys = ON')
    const found = db.prepare('PRAGMA user_version').get().user_version
    if (found > MIGRATIONS.length) {
      throw new Error(`${file} was made by a newer Tidal (database version ${found}; this Tidal knows up to ${MIGRATIONS.length}). Update Tidal, or use an older copy of the file.`)
    }
    // Only a file that arrives at version 2 can hold the old lists, and it is put right before any later migration sees it. A file at
    // another version is not looked at, so what a later version did to these two tables is never undone.
    if (found === 2) allowBlank(db, file)
    for (let version = found; version < MIGRATIONS.length; version++) {
      inTransaction(db, () => {
        db.exec(MIGRATIONS[version])
        db.exec(`PRAGMA user_version = ${version + 1}`)
      })
    }
  } catch (err) {
    db.close()
    throw err
  }
  return db
}

/** The text saved under `key`, or `fallback` when nothing is saved. */
export function getSetting(db, key, fallback) {
  const row = db.prepare('SELECT value FROM config WHERE key = ?').get(key)
  return row ? row.value : fallback
}

/** Saves `value` under `key`, replacing any earlier value. Only text is saved: SQLite would keep the number 5 as "5.0". */
export function setSetting(db, key, value) {
  if (typeof value !== 'string') throw new TypeError(`Setting ${key} must be saved as text, not ${typeof value}.`)
  db.prepare('INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value)
}
