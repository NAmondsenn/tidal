import { expect, test } from 'vitest'
import { PASSWORD_RULE, newPasswordProblem } from './passwords'

test('the rule text is exactly the server’s', () => {
  expect(PASSWORD_RULE).toBe('Use at least 8 characters, with a capital letter, a number and a special character.')
})

test('a matching pair that follows the rule has no problem; a space counts as the special character', () => {
  expect(newPasswordProblem('Tide-pool7', 'Tide-pool7')).toBeNull()
  expect(newPasswordProblem('Tide pool 7', 'Tide pool 7')).toBeNull()
  expect(newPasswordProblem('Élan vital 9', 'Élan vital 9')).toBeNull()
})

test('differing boxes say so, before the rule is looked at', () => {
  expect(newPasswordProblem('Tide-pool7', 'Tide-pool8')).toBe("The passwords don't match.")
  expect(newPasswordProblem('weak', '')).toBe("The passwords don't match.")
})

test('each missing class gives the rule text', () => {
  for (const weak of ['tide-pool7', 'Tide-pools', 'Tidepool77']) expect(newPasswordProblem(weak, weak)).toBe(PASSWORD_RULE)
})

test('the length messages are the server’s', () => {
  expect(newPasswordProblem('Ab-1', 'Ab-1')).toBe('Use a password of at least 8 characters.')
  const long = 'Ab-1' + 'x'.repeat(200)
  expect(newPasswordProblem(long, long)).toBe('Use a password of at most 200 characters.')
})
