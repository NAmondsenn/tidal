/**
 * Serves the built page from dist/: the app's own paths get index.html (the page does its own routing), files under
 * /assets/ have a hash in their name and are cached for a year, and anything else in dist/ is cached for a day.
 * Nothing outside dist/ can be reached.
 */
import fsp from 'node:fs/promises'
import path from 'node:path'
import { send, SECURITY_HEADERS, CONTENT_SECURITY_POLICY } from './http.mjs'

// The paths the page draws itself; each is answered with index.html. Part 3 adds /map.
const APP_PATHS = new Set(['/', '/index.html', '/stats', '/exams', '/settings', '/admin', '/map'])

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

/** The file inside `distDir` that `pathname` names, or '' when it names none or leaves the folder. */
function fileFor(distDir, pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return ''
  }
  if (decoded.includes('\0')) return ''
  const file = path.resolve(distDir, `.${decoded}`)
  return file.startsWith(distDir + path.sep) ? file : ''
}

/**
 * Answers a GET or HEAD for `req` from `distDir` (an absolute path) and returns true, or returns false when there
 * is nothing to answer it with, for the caller to refuse.
 * @returns {Promise<boolean>}
 */
export async function serveStatic(req, res, distDir) {
  const { pathname } = new URL(req.url ?? '/', 'http://tidal')
  const isPage = APP_PATHS.has(pathname)
  const indexFile = path.join(distDir, 'index.html')
  const file = isPage ? indexFile : fileFor(distDir, pathname)
  // index.html is the page only at the app's own paths: an encoded spelling of it (/%69ndex.html) is not another way in.
  if (!file || (!isPage && file === indexFile)) return false

  let body
  try {
    body = await fsp.readFile(file)
  } catch {
    // A missing file is a 404 (the caller's); a page that is missing means the build hasn't been run.
    if (!isPage) return false
    send(res, 503, "The page hasn't been built. Run npm run build.", { 'Content-Type': 'text/plain; charset=utf-8' })
    return true
  }

  const type = MIME[path.extname(file)] ?? 'application/octet-stream'
  const headers = { 'Content-Type': type, 'Content-Length': body.length, ...SECURITY_HEADERS }
  // Any HTML at all, whatever path it came by, carries the policy.
  if (type === MIME['.html']) headers['Content-Security-Policy'] = CONTENT_SECURITY_POLICY
  if (isPage) headers['Cache-Control'] = 'no-cache'
  else headers['Cache-Control'] = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400'
  res.writeHead(200, headers)
  res.end(req.method === 'HEAD' ? undefined : body)
  return true
}
