/**
 * Passwords: the rules for a good one, and scrypt hashing.
 *
 * A stored hash is one text value, `scrypt$N$r$p$salt$key`: the scrypt settings it was made with, then the salt and the
 * derived key, both in base64url. The settings travel with the hash, so they can be raised later without making the
 * hashes already stored stop working.
 */
import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)

const SALT_BYTES = 16
const KEY_BYTES = 32
const COST = { N: 16384, r: 8, p: 1 }
// These settings use about 16 MB. A stored hash is checked with the settings it carries, so this is the ceiling for any of
// them: scrypt refuses a hash that asks for more, instead of using up the server's memory on it.
const MAX_MEMORY = 64 * 1024 * 1024
// The most work a stored hash may ask for, as N * r * p: four times what the settings above take (4 * 16384 * 8). A hash
// that asks for more matches nothing, without scrypt being started, so a bad stored hash can't keep the server busy.
const MAX_WORK = 4 * COST.N * COST.r * COST.p

// scrypt$N$r$p$salt$key: the three settings are whole numbers, the salt and the key are base64url (letters, digits, - and _).
const STORED_HASH = /^scrypt\$([1-9]\d*)\$([1-9]\d*)\$([1-9]\d*)\$([\w-]+)\$([\w-]+)$/

/**
 * A stored hash with today's settings and a key of zeros, which no password will match. A sign-in with no hash to check
 * against (an unknown username, or an account with no password) checks the password against this instead, so that it
 * takes the same work as a wrong password.
 */
export const DUMMY_HASH = ['scrypt', COST.N, COST.r, COST.p, Buffer.alloc(SALT_BYTES).toString('base64url'),
  Buffer.alloc(KEY_BYTES).toString('base64url')].join('$')

const PASSWORD_RULE = 'Use at least 8 characters, with a capital letter, a number and a special character.'

/**
 * What is wrong with a password's length alone (8 to 200 characters), or null when it will do. The first start checks only
 * this for TIDAL_PASSWORD, which is the admin's password from before the rule, and so may not pass the rest of it.
 * @returns {string | null}
 */
export function checkPasswordLength(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Use a password of at least 8 characters.'
  if (password.length > 200) return 'Use a password of at most 200 characters.'
  return null
}

/**
 * What is wrong with a new password, or null when it will do. Length is counted as JavaScript counts it, which is also
 * how a browser's minlength and maxlength count. It needs a capital letter, a digit and a special character, in any
 * alphabet: a special character is anything that isn't a letter or a digit, a space included. Only new passwords are
 * checked, so one made before the rule still signs in.
 * @returns {string | null}
 */
export function checkPassword(password) {
  const length = checkPasswordLength(password)
  if (length) return length
  if (!/\p{Lu}/u.test(password) || !/\p{Nd}/u.test(password) || !/[^\p{L}\p{Nd}]/u.test(password)) return PASSWORD_RULE
  return null
}

const TEMPORARY = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', digit: '0123456789', special: '-_.!*',
}
const TEMPORARY_ALL = Object.values(TEMPORARY).join('')
const pick = (chars) => chars[crypto.randomInt(chars.length)]

/**
 * A temporary password for the admin's reset: 16 characters with at least one capital, one lower-case letter, one digit
 * and one of - _ . ! *, in shuffled places, so that it always passes checkPassword.
 */
export function temporaryPassword() {
  const chars = [...Object.values(TEMPORARY).map(pick), ...Array.from({ length: 12 }, () => pick(TEMPORARY_ALL))]
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** Hashes `password` with a new random salt, so the same password never gives the same hash twice. */
export async function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_BYTES)
  const key = await scrypt(password, salt, KEY_BYTES, { ...COST, maxmem: MAX_MEMORY })
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

/**
 * Whether `password` is the one `stored` was made from. `stored` is null for an account with no password, which no
 * password matches. Anything that is not a hash made here (a key that is not 32 bytes, or settings that ask for more than
 * four times today's work), or that scrypt cannot run, matches nothing rather than throwing.
 * @param {unknown} password
 * @param {string | null} stored
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false
  const parts = STORED_HASH.exec(stored)
  if (!parts) return false
  const [, N, r, p, salt, hash] = parts
  const expected = Buffer.from(hash, 'base64url')
  // Only a 32-byte key is one made here. A shorter one would be easy to match: one byte is matched by one guess in 256,
  // and no bytes by every password.
  if (expected.length !== KEY_BYTES) return false
  if (Number(N) * Number(r) * Number(p) > MAX_WORK) return false
  let actual
  try {
    actual = await scrypt(password, Buffer.from(salt, 'base64url'), KEY_BYTES, { N: Number(N), r: Number(r), p: Number(p), maxmem: MAX_MEMORY })
  } catch {
    return false // settings scrypt will not run, such as an N that is not a power of two
  }
  return crypto.timingSafeEqual(actual, expected)
}
