import { expect, test } from 'vitest'
import { APP_NAMES } from './connect'

test('the apps that sign in through Tidal are named once, in the order they are listed everywhere', () => {
  expect(Object.keys(APP_NAMES)).toEqual(['notes', 'flashcards', 'blank'])
  expect(Object.values(APP_NAMES)).toEqual(['Notes', 'GetFlashed', 'Blank'])
})
