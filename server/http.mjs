/**
 * HTTP helpers: replies, request bodies, cookies, the client's address, and the security headers every reply carries.
 */

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
}

// The page is one script and one style sheet from this server, so nothing inline is allowed.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/** Answers with `body` as JSON (a string is sent as it is), never cached. */
export function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...headers,
  })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

/** The request body as parsed JSON, or {} when there is none. Over `limit` bytes is refused with 413, and anything that is not JSON with 400. */
export function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!size) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('Not valid JSON'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

/** The value of the cookie called `name` that came with the request, or '' when there is none. */
export function cookieValue(req, name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return ''
}

/**
 * A Set-Cookie value for a cookie that scripts can't read, kept for `maxAgeSecs` (0 removes it), sent back only to addresses
 * under `path`, and sent only over HTTPS when the site is on HTTPS. A cookie is removed with the path it was set with.
 */
export function setCookie(req, name, value, maxAgeSecs, path = '/') {
  return `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSecs}${isHttps(req) ? '; Secure' : ''}`
}

/** The client's address, as Cloudflare passes it on. */
export const addressOf = (req) => String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? 'unknown')

/** Whether the request reached the proxy in front of Tidal over HTTPS. */
export function isHttps(req) {
  return req.headers['x-forwarded-proto'] === 'https' || String(req.headers['cf-visitor'] ?? '').includes('https')
}

/**
 * Whether a browser made this request from another site. A browser always sends `Origin` with a POST, PUT, PATCH or DELETE, so
 * one that names neither this server (as the request reached it) nor `publicUrl`'s origin is cross-site. A request with no
 * `Origin` is not from a browser page (a script, a test), and is let through.
 */
export function crossSite(req, publicUrl) {
  const origin = req.headers.origin
  if (origin === undefined) return false
  const own = `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`.toLowerCase()
  let publicOrigin = null
  try {
    if (publicUrl) publicOrigin = new URL(publicUrl).origin
  } catch { /* an address that is not one names no origin */ }
  const given = String(origin).toLowerCase()
  return given !== own && given !== publicOrigin
}
