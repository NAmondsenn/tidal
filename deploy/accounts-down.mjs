/**
 * The way back for tidal.db: takes it from version 2 or 3 (accounts in Notes, GetFlashed and Blank, signing in through Tidal) to version 1,
 * so that the Tidal from before that runs on the same file.
 *
 *   node deploy/accounts-down.mjs      no arguments; TIDAL_DATA names the data folder
 *
 * Run it as the tidal user, with Tidal stopped (the README's "Switching back" has the commands). The database is tidal.db in
 * TIDAL_DATA, which has to be the folder Tidal uses (default: data/ beside the code). One that isn't there is never made.
 *
 * It keeps every account, sign-in, subject, session, exam and setting, including all made since the switch. It loses what only
 * the new Tidal knows: the AI keys saved in Tidal (version 3), the grants Notes, GetFlashed and Blank hold, the one-time sign-in codes, and the list of deleted accounts.
 *
 * Notes', GetFlashed's and Blank's own sign-ins do NOT end by themselves: they keep their sessions and their stored grants, which
 * the Tidal that comes back no longer knows (a grant it doesn't know ends nothing, by contract), so their sync just stops. Going
 * forward again must therefore clear all three apps' sessions and stored grants, so that everyone signs in again. And an
 * account deleted in the 7 days before this ran is gone from the list, so its data in the apps has to be removed by hand.
 * Neither older Tidal knows Blank at all (it has never used the sync key), so until then Blank's sittings go on without the timer.
 *
 * Only a file at version 2 or 3 is changed, in one transaction that drops those three tables (and the AI key column) and sets the version to 1: it is all done
 * or none of it. A file at version 1 is left as it is. A newer one, an unreadable one or a missing one is refused with nothing
 * changed. The new Tidal brings a version-1 file up to the latest version again by itself when it next starts.
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from '../server/config.mjs'

// Every refusal is made before anything is written.
function refuse(message) {
  console.error(`${message} Nothing was changed.`)
  process.exitCode = 1
}

function main() {
  // The settings it needs are the data folder alone; any other setting in the environment is not its business.
  const { dataDir } = loadConfig({ TIDAL_DATA: process.env.TIDAL_DATA })
  const file = path.join(dataDir, 'tidal.db')
  // Opening a file that isn't there would make an empty database, owned by whoever runs this, that Tidal could not then use.
  if (!fs.existsSync(file)) return refuse(`No tidal.db in ${dataDir}.`)

  // Opened directly and never through openDatabase, which would bring the file up to version 2 again.
  const db = new DatabaseSync(file)
  try {
    // A lock held for a moment is waited for.
    db.exec('PRAGMA busy_timeout = 5000')
    // The version is read inside the write lock, so that nothing can change the file between looking and dropping.
    db.exec('BEGIN IMMEDIATE')
    try {
      const found = db.prepare('PRAGMA user_version').get().user_version
      if (found > 3) {
        db.exec('ROLLBACK')
        return refuse(`tidal.db is at version ${found}, which was made by a newer Tidal than this one knows. Use that Tidal's own way back, or an older copy of the file.`)
      }
      if (found < 1) {
        db.exec('ROLLBACK')
        return refuse(`tidal.db is at version ${found}, so it has no schema to take back.`)
      }
      if (found === 1) {
        db.exec('ROLLBACK')
        console.log('tidal.db is already at version 1. Nothing was changed.')
        return
      }
      // Version 3 added each account's encrypted AI key to users; the Tidal that comes back has no such column.
      if (found === 3) db.exec('ALTER TABLE users DROP COLUMN ai_key_enc')
      db.exec('DROP TABLE grants; DROP TABLE connect_codes; DROP TABLE deleted_accounts; PRAGMA user_version = 1')
      db.exec('COMMIT')
    } catch (err) {
      try { db.exec('ROLLBACK') } catch { /* SQLite had already rolled it back */ }
      throw err
    }
    // Leaves the change in tidal.db itself, not only in the write-ahead log beside it.
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    console.log('tidal.db is back at version 1, for the Tidal before accounts in Notes, GetFlashed and Blank.')
  } finally {
    db.close()
  }
}

try {
  main()
} catch (err) {
  // Whatever went wrong, it is said in the error's own words; the change is all or nothing.
  console.error(`tidal.db was not changed: ${err.message}`)
  process.exitCode = 1
}
