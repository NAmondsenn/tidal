/**
 * Each account's Anthropic key, kept in users.ai_key_enc as base64(iv 12 | tag 16 | ciphertext), AES-256-GCM, under the
 * server's TIDAL_DATA_KEY. A key is only ever read here to be used; nothing in this file logs or returns it to a browser.
 */
import crypto from 'node:crypto'

export function encryptSecret(dataKey, text) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', dataKey, iv)
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64')
}

/** The text, or null when this blob does not decrypt under this key (another key, damage, or not a blob at all). */
export function decryptSecret(dataKey, blob) {
  try {
    const buf = Buffer.from(String(blob), 'base64')
    if (buf.length < 28) return null
    const decipher = crypto.createDecipheriv('aes-256-gcm', dataKey, buf.subarray(0, 12))
    decipher.setAuthTag(buf.subarray(12, 28))
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

export function saveAiKey(db, dataKey, userId, key) {
  db.prepare('UPDATE users SET ai_key_enc = ? WHERE id = ?').run(encryptSecret(dataKey, key), userId)
}

/** The account's key, or null when none is saved or it no longer decrypts. */
export function readAiKey(db, dataKey, userId) {
  const row = db.prepare('SELECT ai_key_enc FROM users WHERE id = ?').get(userId)
  return row?.ai_key_enc ? decryptSecret(dataKey, row.ai_key_enc) : null
}

export function removeAiKey(db, userId) {
  db.prepare('UPDATE users SET ai_key_enc = NULL WHERE id = ?').run(userId)
}

export function hasAiKey(db, userId) {
  return Boolean(db.prepare('SELECT ai_key_enc FROM users WHERE id = ?').get(userId)?.ai_key_enc)
}
