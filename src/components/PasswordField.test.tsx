import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, useState } from 'react'
import { PasswordField } from './PasswordField'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const seen = vi.fn()

function Harness() {
  const [value, setValue] = useState('')
  return <PasswordField id="pw" label="Password" autoComplete="current-password" value={value} onChange={(v) => { seen(v); setValue(v) }} />
}

beforeEach(async () => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  seen.mockClear()
  await act(async () => root.render(<Harness />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

const input = () => host.querySelector<HTMLInputElement>('#pw')!
const toggle = () => host.querySelector<HTMLButtonElement>('button')!

test('it is a labelled password field with the autocomplete it was given', () => {
  expect(input().type).toBe('password')
  expect(input().getAttribute('autocomplete')).toBe('current-password')
  expect(host.querySelector('label')?.getAttribute('for')).toBe('pw')
  expect(host.querySelector('label')?.textContent).toBe('Password')
})

test('typing reports the new value', () => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    set.call(input(), 'secret')
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(seen).toHaveBeenCalledWith('secret')
  expect(input().value).toBe('secret')
})

test('Show and Hide switch the type and the aria, and keep the focus in the field', async () => {
  expect(toggle().textContent).toBe('Show')
  expect(toggle().getAttribute('aria-label')).toBe('Show password')
  expect(toggle().getAttribute('aria-pressed')).toBe('false')
  await act(async () => { toggle().click() })
  expect(input().type).toBe('text')
  expect(toggle().textContent).toBe('Hide')
  expect(toggle().getAttribute('aria-label')).toBe('Hide password')
  expect(toggle().getAttribute('aria-pressed')).toBe('true')
  expect(document.activeElement).toBe(input())
  await act(async () => { toggle().click() })
  expect(input().type).toBe('password')
  expect(toggle().getAttribute('aria-pressed')).toBe('false')
})
