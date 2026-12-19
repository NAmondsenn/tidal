# The AI key lives in Tidal

Date: 2026-12-18. His ask: "shouldn't the AI key be taken from Tidal? since GetFlashed needs it too". His yes to the shape below the same day.

## What changes

Today Notes reads one server-wide `ANTHROPIC_API_KEY` from `/etc/notes.env` (not set, so summaries are off) and only the admin may use it; GetFlashed keeps a key per user, encrypted in its own database, entered in its Settings (none saved: checked on CT 105, 18 Dec). After this change:

1. **Each account keeps its own AI key in Tidal**, entered once on Tidal's Settings page. It is stored encrypted (AES-256-GCM) and is never sent anywhere but the AI provider: not to Notes, GetFlashed, Blank or the browser. The page only says whether one is saved.
2. **Tidal makes the AI calls.** Notes and GetFlashed send Tidal what to ask (`POST /internal/ai`, app key plus the account's grant, as every other per-account call); Tidal adds the key, calls the provider and returns the text. Notes and GetFlashed then depend only on Tidal, and have no AI key, AI address or model setting of their own.
3. **Anyone with a key gets the AI features.** Summaries stop being admin-only: an account with a key in Tidal can use them, an account without gets "Add your AI key in Tidal" with a link.
4. **Anthropic only.** GetFlashed's OpenAI option goes (no saved keys of either kind exist).

## Decisions

- Key at rest: `users.ai_key_enc` (Tidal schema version 3), base64(iv 12 | tag 16 | data), the format GetFlashed already uses. Encryption key: new env `TIDAL_DATA_KEY`, 64 hex characters, in `/etc/tidal.env` (made on CT 105 at deploy, never printed). Without it Tidal still starts; saving a key and `/internal/ai` answer 503 "AI isn't set up on this server."
- Saving a key checks it first with `GET /v1/models` (10 s). Keys must start `sk-ant-`. Errors: 400 "That doesn't look like an Anthropic key (they start with sk-ant-).", 400 "Anthropic refused that key.", 502 "Couldn't reach Anthropic to check the key. Try again."
- Models by tier, set in Tidal only: `strong` = `claude-sonnet-5-5` (Notes summaries, as today; env `TIDAL_AI_STRONG_MODEL`), `fast` = `claude-haiku-5-5` (GetFlashed explain and generate, was `claude-haiku-4-5`; env `TIDAL_AI_FAST_MODEL`). API version header `anthropic-version: 2026-10-21` (Notes' current value). Effort `low` for both (`output_config: { effort: 'low' }`), as Notes' summaries today. Strong-tier requests add the server-side refusal fallback (`anthropic-beta: server-side-fallback-2026-07-01`, `fallbacks: 'default'`).
- Raw `fetch` to the Messages API, as Notes does today: the servers have no runtime dependencies and keep none.
- `POST /internal/ai` body: `{ tier: 'fast' | 'strong', maxTokens: 1..16000, content: Part[] }`, where `Part` is `{ type: 'text', text }` or `{ type: 'image', mediaType: 'image/jpeg' | 'image/png', data: <base64> }`. At most 20 images, 12 MB body. One user message; Tidal adds nothing to the prompt.
- Answers: 200 `{ text }`; 409 `{ error: 'no_key' }`; 422 `{ error: 'refused' }` (refusal stop reason) or `{ error: 'too_long' }` (max_tokens); 429 `{ error: 'busy' }` (more than 60 calls an hour per account, all apps together); 502 `{ error: 'provider', message }` ("Anthropic refused your AI key. Check it in Tidal." on 401/403; "Anthropic is busy. Try again in a minute." on 429/529; "Anthropic didn't answer properly." otherwise); 503 not set up; 504 `{ error: 'timeout' }` after `TIDAL_AI_TIMEOUT_MS` (default 90000, under Cloudflare's 100 s cut). The key never appears in an answer, a log line or an error.
- Callers wait up to 95 s for `/internal/ai` (their usual Tidal timeouts are 8-10 s).
- Each app keeps its own limits (Notes 30 summaries an hour and one at a time; GetFlashed 30 an hour) and its own messages; it maps Tidal's answers to them.
- Notes and GetFlashed tell "Tidal said no" from "Tidal is down" as they do today; Tidal down gives "Tidal can't be reached right now."

## What goes

Notes: `ANTHROPIC_API_KEY`, `ANTHROPIC_API_URL`, `NOTES_SUMMARY_MODEL` and the admin-only check. GetFlashed: `PUT/DELETE /api/settings/api-key`, the key part of Settings, `ANTHROPIC_*`/`OPENAI_*` settings, and the OpenAI branch; its `api_key_enc`/`api_provider` columns are emptied by a migration (left in place, as its other dropped columns). Bench: the fake AI moves behind Tidal.

## Not in this

Choosing models per account, other providers, usage accounting or spending caps.
