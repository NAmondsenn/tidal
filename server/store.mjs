/**
 * Each account's study state (State in study.mjs), kept as one JSON document per account in the `user_state` table.
 *
 * A state is read from the database once and then kept in memory, until the account is forgotten: every approved account's
 * when the store is made, any other the first time it is asked for. A state is used as it was saved; nothing here fills in
 * or corrects it.
 *
 * Changes to one account run one at a time, in the order they were asked for, and each is saved before it resolves.
 * Changes to different accounts do not wait for each other. A change that throws leaves the state as it was just before
 * it began, so half of a refused change is never saved later; what had been kept in memory without saving (such as the
 * time of the last activity) stays.
 *
 * The callbacks given to change and maybeChange must be synchronous. The store would wait for one that is not, but a
 * state is also read outside the queue (GET /api/state does) and the server closes the database on shutdown without
 * waiting, and both count on a change being done, and saved, in one go.
 */

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{
 *   get(userId: string): object | null,
 *   create(userId: string, state: object): void,
 *   change<T>(userId: string, fn: (s: object) => T): Promise<T>,
 *   maybeChange<T>(userId: string, fn: (s: object) => { changed: boolean, value?: T }): Promise<T>,
 *   forEach(fn: (userId: string, s: object) => void): void,
 *   forget(userId: string): void,
 * }}
 */
export function createStore(db) {
  const states = new Map()
  // Per account, the promise of its latest change, settled either way: the next change starts once it has.
  const queues = new Map()
  const select = db.prepare('SELECT json FROM user_state WHERE user_id = ?')
  const insert = db.prepare('INSERT INTO user_state (user_id, rev, json) VALUES (?, ?, ?)')
  const update = db.prepare('UPDATE user_state SET rev = ?, json = ? WHERE user_id = ?')

  const approved = db.prepare(`
    SELECT user_state.user_id, user_state.json FROM user_state JOIN users ON users.id = user_state.user_id
    WHERE users.status = 'approved'
  `).all()
  for (const row of approved) states.set(row.user_id, JSON.parse(row.json))

  /** The account's state, or null when it has none (an account that has never been approved). */
  function get(userId) {
    if (!states.has(userId)) {
      const row = select.get(userId)
      if (!row) return null
      states.set(userId, JSON.parse(row.json))
    }
    return states.get(userId)
  }

  // Runs fn on the account's state once its earlier changes are done, and saves the state, with one more rev, when
  // shouldSave says so of what fn returned. If fn or the save throws, the state goes back to its copy from before.
  function apply(userId, fn, shouldSave) {
    const result = (queues.get(userId) ?? Promise.resolve()).then(async () => {
      const s = get(userId)
      if (!s) throw new Error(`Account ${userId} has no study data.`)
      const before = structuredClone(s)
      try {
        const outcome = await fn(s)
        if (shouldSave(outcome)) {
          s.rev++
          update.run(s.rev, JSON.stringify(s), userId)
        }
        return outcome
      } catch (err) {
        states.set(userId, before)
        throw err
      }
    })
    queues.set(userId, result.catch(() => {}))
    return result
  }

  return {
    get,

    /** Saves the first state of an account that has none yet. */
    create(userId, state) {
      insert.run(userId, state.rev, JSON.stringify(state))
      states.set(userId, state)
    },

    /** Runs fn(s), then adds one to rev and saves; resolves to what fn returned. */
    change: (userId, fn) => apply(userId, fn, () => true),

    /** Runs fn(s), which returns { changed, value }; saves (adding one to rev) only when changed is true, and resolves to value. */
    async maybeChange(userId, fn) {
      const outcome = await apply(userId, fn, (o) => o?.changed === true)
      return outcome?.value
    },

    /** Calls fn(userId, s) for every state in memory: every approved account's, and any read or made since. */
    forEach(fn) {
      for (const [userId, s] of states) fn(userId, s)
    },

    /**
     * Lets go of an account that has been deleted or declined: its state leaves memory (so forEach no longer visits it)
     * and so does its queue, since nothing waiting on it matters now. The saved state is not touched; if the account is
     * still in the database, get reads it again.
     */
    forget(userId) {
      states.delete(userId)
      queues.delete(userId)
    },
  }
}
