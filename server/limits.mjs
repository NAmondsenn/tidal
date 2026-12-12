/**
 * Limits on how often something may be tried: the lockout after wrong passwords, and the caps on sign-ups and on starts of
 * a Google sign-in from one address, with the key that an address is counted by (addressKey).
 *
 * The limits count in memory only, so a restart starts them again from nothing. Times are milliseconds since 1970, passed in
 * as `now`: nothing here reads the clock. A time counts while it is less than `windowMs` old.
 */
import net from 'node:net'

// The first wait of a lockout, which then doubles.
const FIRST_WAIT = 60 * 1000

// A setting that is missing or nonsense would quietly switch a limit off (with no `max`, "has reached the max" is never true), so it is refused when the limiter is made.
function requireWhole(name, n) {
  if (!Number.isInteger(n) || n < 1) throw new TypeError(`${name} must be a whole number of 1 or more.`)
}

// So would a time that is missing or not a number (no time is ever inside a window that ends at NaN), so it is refused on every call.
function requireTime(now) {
  if (!Number.isFinite(now)) throw new TypeError(`Expected a time in milliseconds, but got ${String(now)}.`)
}

/**
 * The times at which each key did something, kept for as long as they count. Once a window has gone by, adding a time
 * also forgets the keys that have gone quiet, so a key that never comes back does not stay for ever.
 */
function createRecentTimes(windowMs) {
  const byKey = new Map()
  let sweptAt = null

  // The times for `key` that are still inside the window ending at `now`, oldest first. Older ones are dropped.
  function within(key, now) {
    requireTime(now)
    const times = (byKey.get(key) ?? []).filter((t) => t > now - windowMs)
    if (times.length) byKey.set(key, times)
    else byKey.delete(key)
    return times
  }

  function sweep(now) {
    if (sweptAt === null) sweptAt = now
    if (now - sweptAt < windowMs) return
    sweptAt = now
    for (const key of byKey.keys()) within(key, now)
  }

  return {
    within,
    add(key, now) {
      requireTime(now)
      sweep(now)
      byKey.set(key, [...within(key, now), now])
    },
    forget(key) {
      byKey.delete(key)
    },
    // Takes back one of `key`'s times that is exactly `at`, if it still has one.
    remove(key, at) {
      requireTime(at)
      const times = byKey.get(key) ?? []
      const i = times.indexOf(at)
      if (i === -1) return
      if (times.length === 1) byKey.delete(key)
      else byKey.set(key, times.toSpliced(i, 1))
    },
  }
}

/**
 * Makes someone wait after wrong attempts. The first wrong attempts in a window are free; from the `softLimit`th the key has
 * to wait min(capMs, 60000 * 2 ** (attempts - softLimit)) milliseconds after the last one: a minute, then two, four and
 * so on, up to `capMs`. Attempts leave the window after `windowMs`.
 *
 * An attempt can be counted as wrong before it is checked, and forgiven once it turns out to be right, so that attempts
 * made all at once can't all be let through before any of them is counted.
 * @returns {{ fail(key: string, now: number): void, forgiveOne(key: string, at: number): void, clear(key: string): void, wait(key: string, now: number): number }}
 */
export function createLockout({ windowMs = 15 * 60 * 1000, softLimit = 5, capMs = 60 * 60 * 1000 } = {}) {
  requireWhole('windowMs', windowMs)
  requireWhole('softLimit', softLimit)
  requireWhole('capMs', capMs)
  const failures = createRecentTimes(windowMs)
  return {
    /** Notes a wrong attempt by `key` at `now`. */
    fail(key, now) {
      failures.add(key, now)
    },
    /** Takes back one attempt that `key` was counted for at `at`, which turned out not to be wrong. Any others stay. */
    forgiveOne(key, at) {
      failures.remove(key, at)
    },
    /** Forgets the wrong attempts by `key`, once it has got in. */
    clear(key) {
      failures.forget(key)
    },
    /** How many milliseconds `key` still has to wait before it may try again: 0 when it may try now. */
    wait(key, now) {
      const times = failures.within(key, now)
      if (times.length < softLimit) return 0
      const wait = Math.min(capMs, FIRST_WAIT * 2 ** (times.length - softLimit))
      return Math.max(0, times[times.length - 1] + wait - now)
    },
  }
}

/**
 * What a sign-in is told while it has to wait, given its address's wait and its username's (milliseconds, 0 for none):
 * the longer of the two, in whole minutes rounded up. null when neither has to wait.
 * @returns {string | null}
 */
export function lockoutMessage(addressWait, usernameWait) {
  const wait = Math.max(addressWait, usernameWait)
  return wait > 0 ? `Too many wrong attempts. Try again in ${Math.ceil(wait / 60_000)} min.` : null
}

/**
 * The key that a limit for an address counts it by. An IPv6 address counts by its /64, the block one home or one phone is
 * usually given, so a new address from the same block is no way round a limit; it is written out in full, as
 * '2001:db8:0:0::/64', whatever the case or the shortening. An IPv4-mapped address (::ffff:1.2.3.4) counts as the IPv4
 * address, and an IPv4 address as it is. Anything else, such as 'unknown', is its own key. Logs name the full address.
 * @param {string} address
 * @returns {string}
 */
export function addressKey(address) {
  if (net.isIP(address) !== 6) return address
  const groups = ipv6Groups(address.replace(/%.*$/, ''))   // a zone id (%eth0) names this machine's network card
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.')
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`
}

// The eight 16-bit groups of an IPv6 address that net.isIP has passed: `::` stands for as many zero groups as are missing, and
// an IPv4 address at the end for the last two groups.
function ipv6Groups(address) {
  const groupsOf = (part) => (part ? part.split(':') : []).flatMap((group) => {
    if (!group.includes('.')) return [parseInt(group, 16)]
    const [a, b, c, d] = group.split('.').map(Number)
    return [a * 256 + b, c * 256 + d]
  })
  const [head, tail] = address.split('::')
  if (tail === undefined) return groupsOf(head)
  const left = groupsOf(head), right = groupsOf(tail)
  return [...left, ...Array(8 - left.length - right.length).fill(0), ...right]
}

/**
 * Lets each key do something at most `max` times in any `windowMs`.
 * @returns {{ take(key: string, now: number): boolean, giveBack(key: string, at: number): void }}
 */
export function createRateLimit({ windowMs, max } = {}) {
  requireWhole('windowMs', windowMs)
  requireWhole('max', max)
  const taken = createRecentTimes(windowMs)
  return {
    /** Counts one go by `key` at `now` and says whether it is allowed. A go that is refused is not counted, so the window slides on. */
    take(key, now) {
      if (taken.within(key, now).length >= max) return false
      taken.add(key, now)
      return true
    },
    /** Gives back the go that `key` took at `at`, for something that did not happen after all, so that it no longer counts. */
    giveBack(key, at) {
      taken.remove(key, at)
    },
  }
}
