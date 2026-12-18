/**
 * The light way back for tidal.db after the AI-key version: takes it from version 3 to version 2, so that the Tidal from before
 * AI keys in Tidal (which refuses a newer file) runs on the same file. Everything else is kept, including every grant.
 *
 *   node deploy/ai-key-down.mjs      no arguments; TIDAL_DATA names the data folder
 *
 * Run it as the tidal user, with Tidal stopped. It drops users.ai_key_enc (the AI keys saved in Tidal, which are lost) and sets
 * the version to 2, in one transaction: all done or none. Only a file at exactly version 3 is changed; any other version, an
 * unreadable file or a missing one is refused with nothing changed. The new Tidal brings a version-2 file up to 3 again by itself.
 * For a file that must go back further, to before accounts, use accounts-down.mjs (it drops every grant).
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from '../server/config.mjs'

function refuse(message) {
  console.error(`${message} Nothing was changed.`)
  process.exitCode = 1
}

function main() {
  const { dataDir } = loadConfig({ TIDAL_DATA: process.env.TIDAL_DATA })
  const file = path.join(dataDir, 'tidal.db')
  // Opening a file that isn't there would make an empty database that Tidal could not then use.
  if (!fs.existsSync(file)) return refuse(`No tidal.db in ${dataDir}.`)

  // Opened directly, never through openDatabase, which would bring the file up to version 3 again.
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.exec('BEGIN IMMEDIATE')
    try {
      const found = db.prepare('PRAGMA user_version').get().user_version
      if (found !== 3) {
        db.exec('ROLLBACK')
        return refuse(found > 3
          ? `tidal.db is at version ${found}, which was made by a newer Tidal than this one knows.`
          : `tidal.db is at version ${found}, not 3, so there is no AI key column to take back.`)
      }
      db.exec('ALTER TABLE users DROP COLUMN ai_key_enc')
      db.exec('PRAGMA user_version = 2')
      db.exec('COMMIT')
    } catch (err) {
      try { db.exec('ROLLBACK') } catch { /* SQLite had already rolled it back */ }
      throw err
    }
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    console.log('tidal.db is back at version 2: the saved AI keys are gone, everything else is kept.')
  } finally {
    db.close()
  }
}

try {
  main()
} catch (err) {
  console.error(`tidal.db was not changed: ${err.message}`)
  process.exitCode = 1
}
