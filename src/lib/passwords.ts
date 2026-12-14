/** The rule for a new password, word for word as the server's (server/passwords.mjs) gives it. */
export const PASSWORD_RULE = 'Use at least 8 characters, with a capital letter, a number and a special character.'

/**
 * What is wrong with a new password and its confirm box, or null when it can be sent: the boxes differ, or the password
 * breaks the server's rule (length, then a capital letter, a number and a special character: anything that is not a letter or
 * a digit, a space too). Only new passwords are checked; existing ones keep working.
 */
export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password !== confirm) return "The passwords don't match."
  if (password.length < 8) return 'Use a password of at least 8 characters.'
  if (password.length > 200) return 'Use a password of at most 200 characters.'
  if (!/\p{Lu}/u.test(password) || !/\p{Nd}/u.test(password) || !/[^\p{L}\p{Nd}]/u.test(password)) return PASSWORD_RULE
  return null
}
