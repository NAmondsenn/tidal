// /api/me names the other study apps that have an address, so the page can link to them from the header.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startServer, NOTES_URL, FLASHCARDS_URL, BLANK_URL } from './helpers.mjs'

test('/api/me lists Notes, GetFlashed and Blank with their addresses, in that order', async () => {
  const t = await startServer()
  try {
    const me = await t.api('GET', '/me')
    assert.deepEqual(me.body.apps, [
      { id: 'notes', name: 'Notes', url: NOTES_URL },
      { id: 'flashcards', name: 'GetFlashed', url: FLASHCARDS_URL },
      { id: 'blank', name: 'Blank', url: BLANK_URL },
    ])
  } finally {
    await t.stop()
  }
})

test('an app with no address set is left out', async () => {
  const t = await startServer({ env: { TIDAL_BLANK_URL: '', TIDAL_BLANK_KEY: '' } })
  try {
    const me = await t.api('GET', '/me')
    assert.deepEqual(me.body.apps.map((a) => a.id), ['notes', 'flashcards'])
  } finally {
    await t.stop()
  }
})
