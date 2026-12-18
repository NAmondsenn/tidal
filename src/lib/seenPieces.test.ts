import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { clearSeen, readSeen, writeSeen } from './seenPieces'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('what an account last saw comes back as written', () => {
  expect(readSeen('u1')).toBeNull()
  writeSeen('u1', { island: 3, upgrades: 12 })
  expect(readSeen('u1')).toMatchObject({ island: 3, upgrades: 12 })
  writeSeen('u1', { island: 3, upgrades: 13 })
  expect(readSeen('u1')).toMatchObject({ island: 3, upgrades: 13 })
  expect(JSON.parse(localStorage.getItem('tidal_seen_pieces')!)).toEqual({ u1: { island: 3, upgrades: 13, at: expect.any(Number) } })
})

test('two accounts on one browser are kept apart, and clearing one leaves the other', () => {
  writeSeen('u1', { island: 3, upgrades: 12 })
  writeSeen('u2', { island: 0, upgrades: 5 })
  expect(readSeen('u1')).toMatchObject({ island: 3, upgrades: 12 })
  expect(readSeen('u2')).toMatchObject({ island: 0, upgrades: 5 })
  clearSeen('u1')
  expect(readSeen('u1')).toBeNull()
  expect(readSeen('u2')).toMatchObject({ island: 0, upgrades: 5 })
})

test('bad JSON or a record of the wrong shape reads as nothing, and a write puts things right', () => {
  localStorage.setItem('tidal_seen_pieces', '{not json')
  expect(readSeen('u1')).toBeNull()
  writeSeen('u1', { island: 1, upgrades: 2 })
  expect(readSeen('u1')).toMatchObject({ island: 1, upgrades: 2 })
  localStorage.setItem('tidal_seen_pieces', JSON.stringify({ u1: { island: 'x', upgrades: 2 }, u2: [1, 2], u3: { island: 1.5, upgrades: 2 } }))
  expect(readSeen('u1')).toBeNull()
  expect(readSeen('u2')).toBeNull()
  expect(readSeen('u3')).toBeNull()
  localStorage.setItem('tidal_seen_pieces', '[1,2]')
  expect(readSeen('u1')).toBeNull()
})

test('blocked storage reads as nothing and a write or clear does not throw', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  expect(readSeen('u1')).toBeNull()
  expect(() => writeSeen('u1', { island: 1, upgrades: 2 })).not.toThrow()
  expect(() => clearSeen('u1')).not.toThrow()
})

test('a write keeps when it was made, which reads back with it', () => {
  const before = Date.now()
  writeSeen('u1', { island: 3, upgrades: 12 })
  const at = readSeen('u1')?.at
  expect(at).toBeGreaterThanOrEqual(before)
  expect(at).toBeLessThanOrEqual(Date.now())
})
