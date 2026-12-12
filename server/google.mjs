/**
 * Google sign-in: the pieces of OAuth 2.0's authorisation code flow with PKCE, and the checks on Google's ID token.
 *
 * The start sends the browser to Google (startUrl) with a random state, a nonce and a PKCE challenge (newPkce), and keeps
 * them, with the verifier, in a cookie only this server can sign (signFlow, readFlow). Google sends the browser back with
 * a code, which exchangeCode() swaps for an ID token, and verifyIdToken() checks that token against Google's published keys.
 *
 * Each request to Google gives up after 10 seconds. Whatever goes wrong is thrown as a GoogleError, whose message is the
 * reason in words that may be logged: never a code, a token or an email address. Times are milliseconds since 1970,
 * passed in as `now`: nothing here reads the clock.
 */
import crypto from 'node:crypto'

const FETCH_MS = 10_000
// Google gives either form as the issuer of its ID tokens.
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']

/** Why a sign-in with Google went wrong, in words that may be logged. */
export class GoogleError extends Error {
  constructor(reason) {
    super(reason)
    this.name = 'GoogleError'
  }
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('base64url')
const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('base64url')

/** A new PKCE pair: the verifier, kept until the code is swapped, and its S256 challenge, sent to Google at the start. */
export function newPkce() {
  const verifier = crypto.randomBytes(32).toString('base64url')
  return { verifier, challenge: sha256(verifier) }
}

/** The address of Google's page where the person chooses the Google account to sign in with. */
export function startUrl(google, { redirectUri, state, challenge, nonce }) {
  const url = new URL(google.authUrl)
  const params = {
    client_id: google.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  }
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  return url.href
}

/**
 * Fetches `url` and reads its JSON reply, giving up after 10 seconds. `what` names the address in the reason when that
 * fails. Nothing that came back goes in the reason (a reply can hold a token), apart from the short name Google gives an
 * error, such as invalid_grant.
 * @returns {Promise<{ res: Response, body: object }>}
 */
async function fetchJson(url, what, init = {}) {
  let res, text
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_MS) })
    text = await res.text()
  } catch (err) {
    throw new GoogleError(err?.name === 'TimeoutError' ? `${what} did not answer within 10 s` : `${what} could not be reached`)
  }
  let body = null
  try {
    body = JSON.parse(text)
  } catch { /* not JSON: refused below */ }
  if (!res.ok) {
    const error = typeof body?.error === 'string' && /^\w{1,50}$/.test(body.error) ? ` (${body.error})` : ''
    throw new GoogleError(`${what} answered ${res.status}${error}`)
  }
  if (body === null || typeof body !== 'object') throw new GoogleError(`${what} did not answer with JSON`)
  return { res, body }
}

/**
 * Swaps the code Google sent the browser back with for the ID token, proving with the verifier that this server started
 * the sign-in.
 * @returns {Promise<string>}
 */
export async function exchangeCode(google, { code, verifier, redirectUri }) {
  const { body } = await fetchJson(google.tokenUrl, "Google's token address", {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri,
      client_id: google.clientId, client_secret: google.clientSecret,
    }),
  })
  if (typeof body.id_token !== 'string') throw new GoogleError("Google's token reply has no ID token")
  return body.id_token
}

/* ---------- The ID token ---------- */

// Google's published keys, by the address they came from: each key by its kid, kept until `until` (the reply's max-age).
const keySets = new Map()

// Fetches Google's keys and keeps them for the reply's max-age (not at all when it gives none).
async function fetchKeys(google, now) {
  const { res, body } = await fetchJson(google.certsUrl, "Google's keys address")
  if (!Array.isArray(body.keys)) throw new GoogleError("Google's keys reply has no keys")
  const maxAge = Number(/max-age=(\d+)/i.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 0)
  const byKid = new Map(body.keys.filter((jwk) => typeof jwk?.kid === 'string').map((jwk) => [jwk.kid, jwk]))
  const keys = { byKid, until: now + maxAge * 1000 }
  keySets.set(google.certsUrl, keys)
  return keys
}

/**
 * The published key (a JWK) whose kid is `kid`. The keys are kept for as long as the reply's max-age allows; a kid they
 * don't have fetches them once more, since Google may have just added a key.
 */
async function googleKey(google, kid, now) {
  let keys = keySets.get(google.certsUrl)
  if (!keys || keys.until <= now || !keys.byKid.has(kid)) keys = await fetchKeys(google, now)
  const jwk = keys.byKid.get(kid)
  if (!jwk) throw new GoogleError("the ID token's key is not one of Google's")
  return jwk
}

// One of the first two parts of a JWT: an object as base64url JSON.
function readPart(part) {
  let value = null
  try {
    value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
  } catch { /* refused below */ }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new GoogleError('the ID token is not readable')
  return value
}

// Whether `signature` (base64url) is an RS256 signature of `input` by the RSA key `jwk`. A key Node can't read signs nothing.
function signedBy(jwk, input, signature) {
  try {
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
    return crypto.verify('sha256', Buffer.from(input), key, Buffer.from(signature, 'base64url'))
  } catch {
    return false
  }
}

/**
 * Checks an ID token from Google: signed with RS256 by the published RSA key its header names, issued by Google, for this
 * client, not expired, and carrying this sign-in's nonce. Gives the parts Tidal uses; `emailVerified` is true only when
 * Google says it has checked the email.
 * @returns {Promise<{ sub: string, email: string | null, emailVerified: boolean, name: string | null }>}
 */
export async function verifyIdToken(google, idToken, { nonce, now }) {
  const parts = typeof idToken === 'string' ? idToken.split('.') : []
  if (parts.length !== 3) throw new GoogleError('the ID token is not a JWT')
  const header = readPart(parts[0]), claims = readPart(parts[1])
  if (header.alg !== 'RS256') throw new GoogleError('the ID token is not signed with RS256')
  const jwk = await googleKey(google, header.kid, now)
  if (jwk.kty !== 'RSA') throw new GoogleError("the ID token's key is not an RSA key")
  if (!signedBy(jwk, `${parts[0]}.${parts[1]}`, parts[2])) throw new GoogleError("the ID token's signature is wrong")
  if (!ISSUERS.includes(claims.iss)) throw new GoogleError('the ID token is from another issuer')
  if (claims.aud !== google.clientId) throw new GoogleError('the ID token is for another client')
  if (!(Number.isFinite(claims.exp) && claims.exp * 1000 > now)) throw new GoogleError('the ID token has expired')
  if (typeof claims.nonce !== 'string' || claims.nonce !== nonce) throw new GoogleError("the ID token's nonce is not this sign-in's")
  if (typeof claims.sub !== 'string' || claims.sub === '') throw new GoogleError('the ID token has no subject')
  return {
    sub: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : null,
    emailVerified: claims.email_verified === true,
    name: typeof claims.name === 'string' ? claims.name : null,
  }
}

/* ---------- The flow cookie ---------- */

/** The flow cookie's value: `payload` as base64url JSON, a dot, and its HMAC-SHA256 under `secret`. */
export function signFlow(secret, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${body}.${hmac(secret, body)}`
}

/** The payload of a flow cookie signed with `secret`, or null when the signature is wrong or missing, or its `exp` has passed. */
export function readFlow(secret, value, now) {
  const [body, signature, ...rest] = String(value ?? '').split('.')
  if (rest.length || !body || !signature) return null
  const expected = Buffer.from(hmac(secret, body)), given = Buffer.from(signature)
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null
  let payload = null
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch { /* refused below */ }
  return payload !== null && typeof payload === 'object' && payload.exp > now ? payload : null
}
