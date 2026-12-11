/**
 * The error that means "answer with this status and these words". The study logic and the accounts code throw one
 * through fail(); whatever answers the request turns it into the reply.
 */
export class HttpError extends Error {
  /**
   * @param {number} status   the HTTP status to answer with
   * @param {string} message  the words the person sees, in British English
   * @param {object} [extra]  further fields for the reply, beside the message (for example { status: 'pending' })
   */
  constructor(status, message, extra = {}) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.extra = extra
  }
}

/**
 * Throws an HttpError.
 * @returns {never}
 */
export function fail(status, message, extra = {}) {
  throw new HttpError(status, message, extra)
}
