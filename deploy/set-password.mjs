/**
 * Gives a Tidal account a new password, straight in its database: the way back in when the admin has forgotten theirs, since
 * TIDAL_PASSWORD is read on the first start only and the admin's panel can't reset the admin account.
 *
 *   node deploy/set-password.mjs <username>      with the new password on standard input
 *
 * tidal-set-password runs it, as root on the server: that asks for the password without showing it, and restarts Tidal after,
 * which also ends every lockout for wrong passwords (Tidal keeps those in memory). The password is read from standard input
 * and never from an argument, which any user on the machine could read in the list of processes. Only the line ending is
 * taken off it, so spaces at its ends count. It is never printed.
 *
 * The database is tidal.db in TIDAL_DATA, which has to be the folder Tidal uses (default: data/ beside the code). One that
 * isn't there is never made. A password Tidal would refuse, or a username that has no account, is refused with nothing
 * changed. Otherwise the account has the new password, and is signed out on every device, and the grants Notes, GetFlashed and
 * Blank hold for it are ended.
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadConfig } from '../server/config.mjs'
import { openDatabase, inTransaction } from '../server/db.mjs'
import { checkPassword, hashPassword } from '../server/passwords.mjs'
import { findUserByUsername, setPasswordHash } from '../server/accounts.mjs'
import { endAllSessions } from '../server/login-sessions.mjs'
import { revokeGrants } from '../server/connect.mjs'

// Every refusal is made before anything is written.
function refuse(message) {
  console.error(`${message} Nothing was changed.`)
  process.exitCode = 1
}

// All of standard input, less one line ending. A line ending is the only thing that is not the password.
async function readPassword() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  return text.endsWith('\n') ? text.slice(0, -1) : text
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length !== 1) return refuse('Usage: node set-password.mjs <username>, with the new password on standard input.')
  if (process.stdin.isTTY) return refuse('The password is read from standard input, not typed here. Run tidal-set-password instead.')

  const password = await readPassword()
  const problem = checkPassword(password)
  if (problem) return refuse(problem)

  // The settings it needs are the data folder alone; any other setting in the environment is not its business.
  const { dataDir } = loadConfig({ TIDAL_DATA: process.env.TIDAL_DATA })
  const file = path.join(dataDir, 'tidal.db')
  // Opening a file that isn't there would make an empty database, owned by whoever runs this, that Tidal could not then open.
  if (!fs.existsSync(file)) return refuse(`There is no tidal.db in ${dataDir}. Start Tidal once first, so that it makes the admin account.`)

  const db = openDatabase(file)
  try {
    // Tidal may be running and writing too, and a lock held for a moment is waited for.
    db.exec('PRAGMA busy_timeout = 5000')
    const account = findUserByUsername(db, args[0])
    if (!account) return refuse('There is no account with that username.')
    const hash = await hashPassword(password)
    inTransaction(db, () => {
      setPasswordHash(db, account.id, hash)
      endAllSessions(db, account.id)
      // Notes, GetFlashed and Blank hold a grant for this account, and a new password ends those too (as changing it in Tidal does).
      revokeGrants(db, account.id, 'revoked', Date.now())
    })
    console.log(`Changed the password for ${account.username}. Every device signed in as that account is signed out, and the sign-ins to Notes, GetFlashed and Blank are ended.`)
  } finally {
    db.close()
  }
}

main().catch((err) => {
  // Whatever went wrong, it is said in the error's own words, which never hold the password; the change is all or nothing.
  console.error(`The password was not changed: ${err.message}`)
  process.exitCode = 1
})
