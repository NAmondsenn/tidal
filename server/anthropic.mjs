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
