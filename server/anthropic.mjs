/**
 * Asking Anthropic whether a key works. Only the answer leaves here: never the key, and never anything Anthropic said.
 */

const VERSION = '2026-10-21'
const TIMEOUT_MS = 10_000

/** 'ok' when Anthropic accepts the key, 'refused' when it rejects it (401 or 403), 'unreachable' for anything else. */
export async function checkKey(apiUrl, key) {
  try {
    const res = await fetch(`${apiUrl}/v1/models`, {
      headers: { 'x-api-key': key, 'anthropic-version': VERSION },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    await res.body?.cancel()
    if (res.ok) return 'ok'
    if (res.status === 401 || res.status === 403) return 'refused'
    console.warn(`AI key check: status ${res.status}`)
    return 'unreachable'
  } catch (err) {
    console.warn(`AI key check: network error (${err?.name ?? 'unknown'})`)
    return 'unreachable'
  }
}

// A Part from /internal/ai as the Messages API names it.
function block(part) {
  if (part.type === 'text') return { type: 'text', text: part.text }
  return { type: 'image', source: { type: 'base64', media_type: part.mediaType, data: part.data } }
}

/**
 * Asks Anthropic one question for an account. `strong` adds the server-side refusal fallback. Gives { ok: true, text, stopReason }
 * when it answers, { ok: false, status, body } when it refuses or fails (body is for the caller to read, never to pass on), and
 * { ok: false, status: null, error: 'timeout' | 'network' | 'aborted' } when nothing came back ('aborted': the caller's `signal` fired, which is not a timeout). The key is only ever sent to Anthropic.
 */
export async function askAnthropic({ apiUrl, key, model, strong, maxTokens, content, timeoutMs, signal }) {
  const headers = { 'x-api-key': key, 'anthropic-version': VERSION, 'content-type': 'application/json' }
  const request = { model, max_tokens: maxTokens, output_config: { effort: 'low' }, messages: [{ role: 'user', content: content.map(block) }] }
  if (strong) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'
    request.fallbacks = 'default'
  }
  let res, text
  try {
    res = await fetch(`${apiUrl}/v1/messages`, { method: 'POST', headers, body: JSON.stringify(request), signal: signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]) : AbortSignal.timeout(timeoutMs) })
    text = await res.text()
  } catch (err) {
    if (signal?.aborted) {
      console.warn('AI call: caller hung up')
      return { ok: false, status: null, error: 'aborted' }
    }
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError'
    console.warn(`AI call: ${timeout ? 'timeout' : `network error (${err?.name ?? 'unknown'})`}`)
    return { ok: false, status: null, error: timeout ? 'timeout' : 'network' }
  }
  let body = null
  try { body = JSON.parse(text) } catch { /* not JSON: treated as no answer below */ }
  if (!res.ok) {
    console.warn(`AI call: status ${res.status}`)
    return { ok: false, status: res.status, body }
  }
  const answer = Array.isArray(body?.content) ? body.content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('') : ''
  if (!answer && body?.stop_reason !== 'refusal' && body?.stop_reason !== 'max_tokens') {
    console.warn('AI call: no text in the answer')
    return { ok: false, status: res.status, body: null }
  }
  return { ok: true, text: answer, stopReason: body?.stop_reason }
}
