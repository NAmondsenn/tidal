/**
 * Writes the admin's study data from tidal.db to tidal.json, for switching back to the single-password Tidal, which keeps its
 * data in that file (see "Switching back" in the README). Run it with Tidal stopped, so that tidal.db holds everything:
 *
 *   node deploy/export-tidal-json.mjs
 *
 * The data folder is TIDAL_DATA, as set-password.mjs finds it, but by default the server's /var/lib/tidal. Any tidal.json there
 * is first copied to tidal.json.before-export-<YYYYMMDD-HHMMSS>, named for the local time, so each export keeps its own and
 * none is ever overwritten (an export whose name is taken is refused, with nothing changed). The new one is written beside
 * it and then put in its place in one step, so tidal.json is never half written. When root runs this, the files it makes get
 * tidal.db's owner, since the old Tidal, running as that user, won't start with a tidal.json it can't read. A folder with no
 * tidal.db, or a tidal.db that holds no study data for the admin, is refused with nothing changed. tidal.db is only read.
 * Only the admin's data goes: the earlier Tidal had one account.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from '../server/config.mjs'

const DEFAULT_DATA = '/var/lib/tidal'

// Every refusal is made before anything is written.
function refuse(message) {
  console.error(`${message} Nothing was changed.`)
  process.exitCode = 1
}

// The admin's study data as tidal.db holds it, as JSON text, or null when it holds none.
function adminState(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db.prepare("SELECT json FROM user_state WHERE user_id = (SELECT id FROM users WHERE role = 'admin')").get()?.json ?? null
  } finally {
    db.close()
  }
}

// The name of the backup an export made at `date` keeps: tidal.json.before-export- and the local date and time to the second.
function backupName(date) {
  const two = (n) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`
  return `tidal.json.before-export-${day}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
}

// When root runs this, a file it makes is given to `owner`, the owner of tidal.db.
function giveTo(file, owner) {
  if (process.getuid?.() === 0) fs.chownSync(file, owner.uid, owner.gid)
}

function main() {
  const { dataDir } = loadConfig({ TIDAL_DATA: process.env.TIDAL_DATA || DEFAULT_DATA })
  const dbFile = path.join(dataDir, 'tidal.db'), jsonFile = path.join(dataDir, 'tidal.json')
  if (!fs.existsSync(dbFile)) return refuse(`There is no tidal.db in ${dataDir}.`)
  const state = adminState(dbFile)
  if (state === null) return refuse('tidal.db holds no study data for the admin.')
  const owner = fs.statSync(dbFile)

  const kept = fs.existsSync(jsonFile) ? backupName(new Date()) : null
  if (kept) {
    const backup = path.join(dataDir, kept)
    try {
      fs.copyFileSync(jsonFile, backup, fs.constants.COPYFILE_EXCL)
    } catch (err) {
      if (err.code === 'EEXIST') return refuse(`${kept} is there already; try again in a second.`)
      throw err
    }
    giveTo(backup, owner)
  }
  const temporary = `${jsonFile}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600)
    try {
      fs.writeFileSync(fd, state)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    giveTo(temporary, owner)
    fs.renameSync(temporary, jsonFile)
  } catch (err) {
    fs.rmSync(temporary, { force: true })
    throw err
  }
  console.log(`Wrote the admin's data to ${jsonFile}.${kept ? ` The tidal.json that was there is kept as ${kept}.` : ''}`)
}

try {
  main()
} catch (err) {
  console.error(`The export failed, and tidal.json was not changed: ${err.message}`)
  process.exitCode = 1
}
