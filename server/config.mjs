/**
 * Tidal's settings: the environment variables, read once and checked.
 *
 *   TIDAL_DATA              where data is stored (default: ../data)
 *   PORT                    port to listen on (default: 8790)
 *   HOST                    address to listen on (default: 127.0.0.1)
 *   TIDAL_ADMIN_USERNAME    the admin's username (default: nathaniel)
 *   TIDAL_PASSWORD          the admin's password, used only on the first start, when there is no admin yet (8 to 200 characters; the rule for new passwords is not applied to it)
 *   TIDAL_SYNC_KEY          shared with the Notes and GetFlashed servers (32+ characters); syncing is off without it
 *   TIDAL_PUBLIC_URL        Tidal's public address: "Open Tidal" links, Google's redirect and the sign-up push (optional)
 *   FLASHCARDS_PUBLIC_URL   the flashcards app's public address, so Notes can link a subject to its deck (optional)
 *   TIDAL_DIST              where the built page is (default: ../dist)
 *   TIDAL_TIME_ZONE         the time zone for day boundaries (default: Europe/London)
 *   TIDAL_GOOGLE_CLIENT_ID, TIDAL_GOOGLE_CLIENT_SECRET
 *                           turn on Google sign-in; setting either needs both, and TIDAL_PUBLIC_URL too
 *   TIDAL_GOOGLE_AUTH_URL, TIDAL_GOOGLE_TOKEN_URL, TIDAL_GOOGLE_CERTS_URL
 *                           Google's addresses (default: Google's own; the tests point them at a fake Google)
 *   TIDAL_GOOGLE_FLOW_MS    how long a sign-in with Google may take, in milliseconds (default: 600000)
 *   TIDAL_NTFY_URL          an ntfy topic address; each sign-up sends a phone notification there (optional)
 *   TIDAL_NTFY_TOKEN        the access token, if that ntfy server asks for one (optional)
 *
 * An empty value counts as not set. Addresses lose any trailing slashes.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normaliseUsername } from './accounts.mjs'

// The repository root: this file is in server/, one folder down.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'

// A time zone is valid when Intl accepts its name.
function isTimeZone(name) {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: name })
    return true
  } catch {
    return false
  }
}

/**
 * @typedef {object} Config
 * @property {string} dataDir            absolute path of the folder that holds tidal.db
 * @property {number} port
 * @property {string} host
 * @property {string} adminUsername
 * @property {string} bootstrapPassword  the admin's password for the first start; '' when not set
 * @property {string} syncKey            '' when syncing is off
 * @property {string} publicUrl          '' when not set
 * @property {string} flashcardsUrl      '' when not set
 * @property {string} distDir            absolute path of the folder that holds the built page (index.html)
 * @property {string} timeZone
 * @property {null | { clientId: string, clientSecret: string, authUrl: string, tokenUrl: string, certsUrl: string, flowMs: number }} google
 *   null when Google sign-in is off
 * @property {null | { url: string, token: string }} ntfy
 *   null when notifications are off; the token is '' when the server needs none
 */

/**
 * Reads the settings from `env` (normally process.env) and checks them. Throws an Error that says what to
 * fix when one is wrong; the caller prints it and stops. Nothing here reads the disk or the network.
 * @param {Record<string, string | undefined>} env
 * @returns {Config}
 */
export function loadConfig(env) {
  const text = (name) => String(env[name] ?? '')
  const address = (name) => text(name).replace(/\/+$/, '')
  // A whole number from min to max written in digits; blank means the default.
  const whole = (name, fallback, min, max, rule) => {
    const raw = text(name)
    if (raw === '') return fallback
    const n = /^\d+$/.test(raw) ? Number(raw) : NaN
    if (!(n >= min && n <= max)) throw new Error(`${name} must be ${rule}.`)
    return n
  }

  const port = whole('PORT', 8790, 1, 65535, 'a whole number from 1 to 65535')

  // Checked here, where the other settings are, rather than when the first start makes the account.
  const adminUsername = text('TIDAL_ADMIN_USERNAME') || 'nathaniel'
  if (!normaliseUsername(adminUsername)) throw new Error('TIDAL_ADMIN_USERNAME must be 3 to 24 letters, digits, dots, dashes or underscores.')

  const syncKey = text('TIDAL_SYNC_KEY')
  if (syncKey && syncKey.length < 32) throw new Error('TIDAL_SYNC_KEY must be at least 32 characters.')

  const timeZone = text('TIDAL_TIME_ZONE') || 'Europe/London'
  if (!isTimeZone(timeZone)) {
    throw new Error(`TIDAL_TIME_ZONE is "${timeZone}", which is not a time zone. Use a name such as Europe/London.`)
  }

  const publicUrl = address('TIDAL_PUBLIC_URL')

  let google = null
  const clientId = text('TIDAL_GOOGLE_CLIENT_ID')
  const clientSecret = text('TIDAL_GOOGLE_CLIENT_SECRET')
  if (clientId || clientSecret) {
    if (!clientId || !clientSecret || !publicUrl) {
      throw new Error('Google sign-in needs TIDAL_GOOGLE_CLIENT_ID, TIDAL_GOOGLE_CLIENT_SECRET and TIDAL_PUBLIC_URL all set.')
    }
    google = {
      clientId,
      clientSecret,
      authUrl: address('TIDAL_GOOGLE_AUTH_URL') || GOOGLE_AUTH_URL,
      tokenUrl: address('TIDAL_GOOGLE_TOKEN_URL') || GOOGLE_TOKEN_URL,
      certsUrl: address('TIDAL_GOOGLE_CERTS_URL') || GOOGLE_CERTS_URL,
      flowMs: whole('TIDAL_GOOGLE_FLOW_MS', 10 * 60_000, 1, Number.MAX_SAFE_INTEGER, 'a whole number of milliseconds, 1 or more'),
    }
  }

  // A token without an address has nothing to be sent to, so it starts nothing.
  const ntfyUrl = address('TIDAL_NTFY_URL')
  const ntfy = ntfyUrl ? { url: ntfyUrl, token: text('TIDAL_NTFY_TOKEN') } : null

  return {
    dataDir: path.resolve(text('TIDAL_DATA') || path.join(ROOT, 'data')),
    port,
    host: text('HOST') || '127.0.0.1',
    adminUsername,
    bootstrapPassword: text('TIDAL_PASSWORD'),
    syncKey,
    publicUrl,
    flashcardsUrl: address('FLASHCARDS_PUBLIC_URL'),
    distDir: path.resolve(text('TIDAL_DIST') || path.join(ROOT, 'dist')),
    timeZone,
    google,
    ntfy,
  }
}
