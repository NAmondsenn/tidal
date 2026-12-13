import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { startServer } from './helpers.mjs'

// A server with a small built page to serve, and one whose dist folder is empty.
let t, t2, built, empty
before(async () => {
  built = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-dist-'))
  empty = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-dist-'))
  fs.mkdirSync(path.join(built, 'assets'))
  fs.writeFileSync(path.join(built, 'index.html'), '<!doctype html><title>Tidal</title><div id="app"></div>')
  fs.writeFileSync(path.join(built, 'assets', 'app-abc123.js'), 'console.log("hi")')
  fs.writeFileSync(path.join(built, 'other.html'), '<!doctype html><title>Other</title>')
  fs.writeFileSync(path.join(built, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  t = await startServer({ env: { TIDAL_DIST: built } })
  t2 = await startServer({ env: { TIDAL_DIST: empty } })
})
after(async () => {
  await t?.stop()
  await t2?.stop()
  for (const dir of [built, empty]) if (dir) fs.rmSync(dir, { recursive: true, force: true })
})

// A GET whose path is sent exactly as written; fetch tidies "/../" away before it sends anything.
function rawGet(base, rawPath) {
  const { port } = new URL(base)
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: rawPath }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    }).on('error', reject)
  })
}

test('the app paths get index.html, never cached', async () => {
  for (const p of ['/', '/stats', '/exams', '/settings', '/admin', '/map']) {
    const res = await fetch(t.base + p)
    assert.equal(res.status, 200, p)
    assert.match(await res.text(), /id="app"/)
    assert.equal(res.headers.get('cache-control'), 'no-cache')
  }
})

test('hashed assets are cached for a year, other files for a day', async () => {
  const a = await fetch(t.base + '/assets/app-abc123.js')
  assert.equal(a.status, 200)
  assert.equal(a.headers.get('content-type'), 'text/javascript; charset=utf-8')
  assert.match(a.headers.get('cache-control'), /max-age=31536000, immutable/)
  const icon = await fetch(t.base + '/icon.svg')
  assert.equal(icon.headers.get('content-type'), 'image/svg+xml')
  assert.match(icon.headers.get('cache-control'), /max-age=86400/)
})

test('a HEAD gets the headers and no body, and other methods are refused', async () => {
  const head = await fetch(t.base + '/', { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
  assert.equal((await fetch(t.base + '/', { method: 'POST' })).status, 405)
})

test('nothing outside dist can be read', async () => {
  for (const p of ['/../server/server.mjs', '/%2e%2e/package.json', '/assets/../../README.md', '/nope.js', '/assets', '/%00', '/%zz']) {
    assert.equal((await fetch(t.base + p)).status, 404, `fetch ${p}`)
    assert.equal(await rawGet(t.base, p), 404, `raw ${p}`)
  }
  // Encoded slashes get past the URL tidying and reach the check that a file is inside dist, so these are what test it.
  for (const p of ['/%2e%2e%2fpackage.json', '/assets/..%2f..%2fREADME.md', '/..%2fserver%2fserver.mjs']) {
    assert.equal(await rawGet(t.base, p), 404, `raw ${p}`)
  }
  // A sibling folder whose name starts like dist's is outside it too.
  const sibling = `${built}-secret`
  fs.mkdirSync(sibling)
  fs.writeFileSync(path.join(sibling, 'x.txt'), 'secret')
  try {
    assert.equal(await rawGet(t.base, `/../${path.basename(sibling)}/x.txt`), 404)
    assert.equal(await rawGet(t.base, `/..%2f${path.basename(sibling)}%2fx.txt`), 404)
  } finally {
    fs.rmSync(sibling, { recursive: true, force: true })
  }
})

test('without a build the page says so', async () => {
  const res = await fetch(t2.base + '/')
  assert.equal(res.status, 503)
  assert.match(res.headers.get('content-type'), /^text\/plain/)
  assert.match(await res.text(), /hasn't been built/)
  assert.equal((await fetch(t2.base + '/api/preview')).status, 200)
})

test('the page is allowed no inline script or style', async () => {
  const csp = (await fetch(t.base + '/')).headers.get('content-security-policy')
  assert.match(csp, /script-src 'self'/)
  assert.match(csp, /style-src 'self'/)
  assert.doesNotMatch(csp, /unsafe-inline/)
  assert.match(csp, /frame-ancestors 'none'/)
})

test('any other HTML file carries the policy too', async () => {
  const csp = (await fetch(t.base + '/other.html')).headers.get('content-security-policy')
  assert.match(csp, /script-src 'self'/)
})

test('index.html reached by another spelling is not the page and is not served', async () => {
  for (const p of ['/%69ndex.html', '/assets/..%2findex.html']) {
    assert.equal(await rawGet(t.base, p), 404, p)
  }
})
