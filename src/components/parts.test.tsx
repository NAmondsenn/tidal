import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, useState, type ReactNode } from 'react'
import { Sheet } from './Sheet'
import { Alert } from './Alert'
import { Card } from './Card'
import { Stepper } from './Stepper'
import { Segmented } from './Segmented'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})
const show = (node: ReactNode) => act(async () => root.render(node))
const key = (k: string, target: EventTarget = document.body) =>
  act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })

function Opener({ withAlert = false }: { withAlert?: boolean }) {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  return (
    <div>
      <button id="opener" onClick={() => setOpen(true)}>Open</button>
      {open && (
        <Sheet title="Edit" left={<button id="cancel">Cancel</button>} right={<button id="done">Done</button>} onClose={() => setOpen(false)}>
          <input id="field" />
          {withAlert && <button id="ask" onClick={() => setAsking(true)}>Delete</button>}
          {asking && <Alert title="Delete it?" message="It cannot be undone." confirmLabel="Delete" danger onConfirm={() => { setAsking(false); setOpen(false) }} onCancel={() => setAsking(false)} />}
        </Sheet>
      )}
    </div>
  )
}

test('a sheet has a title, the two actions and a body, and takes focus', async () => {
  await show(<Opener />)
  const opener = host.querySelector<HTMLButtonElement>('#opener')!
  opener.focus()
  await act(async () => opener.click())
  const dialog = host.querySelector('[role="dialog"]')!
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(dialog.querySelector('h2')?.textContent).toBe('Edit')
  expect(dialog.getAttribute('aria-labelledby')).toBe(dialog.querySelector('h2')?.id)
  expect(dialog.contains(document.activeElement)).toBe(true)
  expect(dialog.querySelector('#cancel')).not.toBeNull()
  expect(dialog.querySelector('#done')).not.toBeNull()
})

test('Escape closes the sheet and focus goes back to the button that opened it', async () => {
  await show(<Opener />)
  const opener = host.querySelector<HTMLButtonElement>('#opener')!
  opener.focus()
  await act(async () => opener.click())
  await key('Escape')
  expect(host.querySelector('[role="dialog"]')).toBeNull()
  expect(document.activeElement).toBe(opener)
})

test('a click on the scrim closes it, a click inside does not', async () => {
  await show(<Opener />)
  await act(async () => host.querySelector<HTMLButtonElement>('#opener')!.click())
  await act(async () => host.querySelector<HTMLElement>('#field')!.click())
  expect(host.querySelector('[role="dialog"]')).not.toBeNull()
  await act(async () => host.querySelector<HTMLElement>('.scrim')!.click())
  expect(host.querySelector('[role="dialog"]')).toBeNull()
})

test('a field that took focus by itself keeps it', async () => {
  function Auto() {
    return <Sheet title="New" onClose={() => {}}><input id="name" autoFocus /></Sheet>
  }
  await show(<Auto />)
  expect(document.activeElement?.id).toBe('name')
})

test('an alert over a sheet: Escape closes only the alert, then the sheet', async () => {
  await show(<Opener withAlert />)
  const opener = host.querySelector<HTMLButtonElement>('#opener')!
  await act(async () => opener.click())
  const ask = host.querySelector<HTMLButtonElement>('#ask')!
  ask.focus()
  await act(async () => ask.click())
  expect(host.querySelector('[role="alertdialog"]')).not.toBeNull()
  await key('Escape')
  expect(host.querySelector('[role="alertdialog"]')).toBeNull()
  expect(host.querySelector('[role="dialog"]')).not.toBeNull()
  expect(document.activeElement).toBe(ask)
  await key('Escape')
  expect(host.querySelector('[role="dialog"]')).toBeNull()
})

test('an alert names the choice, confirms with its own label and cancels', async () => {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  await show(<Alert title="Clear all data?" message="Your subjects are kept." confirmLabel="Clear" danger onConfirm={onConfirm} onCancel={onCancel} />)
  const dialog = host.querySelector('[role="alertdialog"]')!
  expect(dialog.textContent).toContain('Clear all data?')
  expect(dialog.textContent).toContain('Your subjects are kept.')
  const buttons = [...dialog.querySelectorAll('button')]
  expect(buttons.map((b) => b.textContent)).toEqual(['Cancel', 'Clear'])
  expect(buttons[1].className).toContain('danger')
  expect(document.activeElement).toBe(buttons[0])
  await act(async () => buttons[1].click())
  expect(onConfirm).toHaveBeenCalledTimes(1)
  await act(async () => buttons[0].click())
  expect(onCancel).toHaveBeenCalledTimes(1)
  await key('Escape')
  expect(onCancel).toHaveBeenCalledTimes(2)
})

test('Card wraps the shared card class and passes a class and children through', async () => {
  await show(<Card className="mine" aria-label="Hello"><p>Inside</p></Card>)
  const card = host.firstElementChild!
  expect(card.className).toContain('card')
  expect(card.className).toContain('mine')
  expect(card.getAttribute('aria-label')).toBe('Hello')
  expect(card.textContent).toBe('Inside')
})

test('Stepper calls its two handlers and disables an end', async () => {
  const down = vi.fn()
  const up = vi.fn()
  await show(<Stepper decreaseLabel="Decrease goal" increaseLabel="Increase goal" onDecrease={down} onIncrease={up} canDecrease={false} />)
  const less = host.querySelector<HTMLButtonElement>('button[aria-label="Decrease goal"]')!
  const more = host.querySelector<HTMLButtonElement>('button[aria-label="Increase goal"]')!
  expect(less.disabled).toBe(true)
  await act(async () => more.click())
  expect(up).toHaveBeenCalledTimes(1)
  expect(down).not.toHaveBeenCalled()
})

test('Segmented marks the chosen option and reports a choice', async () => {
  const onChange = vi.fn()
  await show(<Segmented label="Theme" value="auto" options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Automatic' }]} onChange={onChange} />)
  const group = host.querySelector('[role="radiogroup"]')!
  expect(group.getAttribute('aria-label')).toBe('Theme')
  const radios = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
  expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
  await act(async () => radios[1].click())
  expect(onChange).toHaveBeenCalledWith('dark')
})
