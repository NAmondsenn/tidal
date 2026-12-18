/**
 * Tidal's settings: the environment variables, read once and checked.
 *
 *   TIDAL_DATA              where data is stored (default: ../data)
 *   PORT                    port to listen on (default: 8790)
 *   HOST                    address to listen on (default: 127.0.0.1)
 *   TIDAL_ADMIN_USERNAME    the admin's username (default: nathaniel)
 *   TIDAL_PASSWORD          the admin's password, used only on the first start, when there is no admin yet (8 to 200 characters; the rule for new passwords is not applied to it)
 *   TIDAL_SYNC_KEY          optional: the old contract with Notes and GetFlashed (32+ characters), acting on the admin with no grant, while set
 *   TIDAL_NOTES_URL, TIDAL_FLASHCARDS_URL, TIDAL_BLANK_URL
 *                           the public addresses of Notes, GetFlashed and Blank, where their sign-in codes are sent (optional)
 *   TIDAL_NOTES_KEY, TIDAL_FLASHCARDS_KEY, TIDAL_BLANK_KEY
 *                           each app's own key to Tidal (32+ characters; different from each other and from TIDAL_SYNC_KEY, optional);
 *                           an app can sign in through Tidal only with both its address and its key set
 *   TIDAL_NOTES_INTERNAL_URL, TIDAL_FLASHCARDS_INTERNAL_URL
 *                           where Tidal reaches Notes and GetFlashed on this server (such as http://127.0.0.1:8787), to pass Blank
 *                           the notes and send its cards on (optional); each relay needs both its address and that app's key
 *   TIDAL_RELAY_TIMEOUT_MS  how long Tidal waits for Notes or GetFlashed, in milliseconds (default: 8000; the tests make it short)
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

/** The apps that sign in through Tidal, by id, with the name people see. Wherever apps are listed it is in this order. */
export const APP_NAMES = { notes: 'Notes', flashcards: 'GetFlashed', blank: 'Blank' }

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
 * @typedef {{ id: 'notes' | 'flashcards' | 'blank', name: string, url: string, key: string }} AppConfig
 *   `url` and `key` are '' when not set
 */

/**
 * Whether people can sign in to this app through Tidal: a code is useless to an app that Tidal cannot
 * send it to, or that cannot prove who it is when it swaps the code.
 * @param {AppConfig} app
 */
export function canSignIn(app) {
  return Boolean(app.url && app.key)
}

/**
 * @typedef {object} Config
 * @property {string} dataDir            absolute path of the folder that holds tidal.db
 * @property {number} port
 * @property {string} host
 * @property {string} adminUsername
 * @property {string} bootstrapPassword  the admin's password for the first start; '' when not set
 * @property {string} syncKey            '' when the old sync contract is off
 * @property {{ notes: AppConfig, flashcards: AppConfig, blank: AppConfig }} apps  all always present; see canSignIn
 * @property {{ notes: string, flashcards: string, timeoutMs: number }} relay
 *   where Tidal calls Notes and GetFlashed for Blank ('' when not set), and how long it waits for them
 * @property {string} publicUrl          '' when not set
 * @property {string} flashcardsUrl      '' when not set
 * @property {string} distDir            absolute path of the folder that holds the built page (index.html)
 * @property {string} timeZone
 * @property {null | { clientId: string, clientSecret: string, authUrl: string, tokenUrl: string, certsUrl: string, flowMs: number }} google
 *   null when Google sign-in is off
 * @property {null | { url: string, token: string }} ntfy
 *   null when notifications are off; the token is '' when the server needs none
 * @property {Buffer | null} dataKey     32 bytes from TIDAL_DATA_KEY; null when AI is not set up
 * @property {{ apiUrl: string, strongModel: string, fastModel: string, timeoutMs: number }} ai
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

  // An app's address must be one Tidal can send a browser to, with room to add a path and a query. A bare ? or # leaves URL's
  // search and hash empty, so the raw text is checked too, and a sign-in in the address would be sent on with every redirect.
  const appUrl = (name) => {
    const url = address(name)
    if (!url) return ''
    let ok = false
    try {
      const parsed = new URL(url)
      ok = (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname !== '' && !/[?#]/.test(url)
        && parsed.search === '' && parsed.hash === '' && parsed.username === '' && parsed.password === ''
    } catch { /* not an address at all */ }
    if (!ok) throw new Error(`${name} must be an http or https address with no query, fragment or sign-in.`)
    return url
  }
  const appKey = (name) => {
    const key = text(name)
    if (key && key.length < 32) throw new Error(`${name} must be at least 32 characters.`)
    return key
  }
  const apps = {
    notes: { id: 'notes', name: APP_NAMES.notes, url: appUrl('TIDAL_NOTES_URL'), key: appKey('TIDAL_NOTES_KEY') },
    flashcards: { id: 'flashcards', name: APP_NAMES.flashcards, url: appUrl('TIDAL_FLASHCARDS_URL'), key: appKey('TIDAL_FLASHCARDS_KEY') },
    blank: { id: 'blank', name: APP_NAMES.blank, url: appUrl('TIDAL_BLANK_URL'), key: appKey('TIDAL_BLANK_KEY') },
  }
  // Each key names one caller, so two callers sharing one would be indistinguishable.
  if (apps.notes.key && apps.notes.key === apps.flashcards.key) throw new Error('TIDAL_NOTES_KEY and TIDAL_FLASHCARDS_KEY must be different.')
  if (apps.notes.key && apps.notes.key === apps.blank.key) throw new Error('TIDAL_NOTES_KEY and TIDAL_BLANK_KEY must be different.')
  if (apps.flashcards.key && apps.flashcards.key === apps.blank.key) throw new Error('TIDAL_FLASHCARDS_KEY and TIDAL_BLANK_KEY must be different.')
  if (syncKey && apps.notes.key === syncKey) throw new Error('TIDAL_NOTES_KEY must be different from TIDAL_SYNC_KEY.')
  if (syncKey && apps.flashcards.key === syncKey) throw new Error('TIDAL_FLASHCARDS_KEY must be different from TIDAL_SYNC_KEY.')
  if (syncKey && apps.blank.key === syncKey) throw new Error('TIDAL_BLANK_KEY must be different from TIDAL_SYNC_KEY.')

  // Where Tidal itself calls Notes and GetFlashed: the same rule as the public addresses, since a path is added to it.
  const relay = {
    notes: appUrl('TIDAL_NOTES_INTERNAL_URL'),
    flashcards: appUrl('TIDAL_FLASHCARDS_INTERNAL_URL'),
    timeoutMs: whole('TIDAL_RELAY_TIMEOUT_MS', 8000, 1, 600_000, 'a whole number of milliseconds from 1 to 600000'),
  }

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

  // The key that encrypts the accounts' AI keys: 64 hex characters, or blank when AI is not set up.
  const dataKeyText = text('TIDAL_DATA_KEY')
  if (dataKeyText && !/^[0-9a-fA-F]{64}$/.test(dataKeyText)) throw new Error('TIDAL_DATA_KEY must be 64 hex characters (or blank).')
  const dataKey = dataKeyText ? Buffer.from(dataKeyText, 'hex') : null
  const ai = {
    apiUrl: address('TIDAL_ANTHROPIC_API_URL') || 'https://api.anthropic.com',
    strongModel: text('TIDAL_AI_STRONG_MODEL') || 'claude-sonnet-5-5',
    fastModel: text('TIDAL_AI_FAST_MODEL') || 'claude-haiku-5-5',
    timeoutMs: whole('TIDAL_AI_TIMEOUT_MS', 90000, 1000, 600000, 'a whole number of milliseconds from 1000 to 600000'),
  }

  return {
    dataDir: path.resolve(text('TIDAL_DATA') || path.join(ROOT, 'data')),
    port,
    host: text('HOST') || '127.0.0.1',
    adminUsername,
    bootstrapPassword: text('TIDAL_PASSWORD'),
    syncKey,
    apps,
    relay,
    publicUrl,
    flashcardsUrl: address('FLASHCARDS_PUBLIC_URL'),
    distDir: path.resolve(text('TIDAL_DIST') || path.join(ROOT, 'dist')),
    timeZone,
    google,
    ntfy,
    dataKey,
    ai,
  }
}
