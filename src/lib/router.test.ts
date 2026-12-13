import { afterEach, expect, test } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act, createElement } from 'react'
import { navigate, redirect, usePath } from './router'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Show() {
  return createElement('p', null, usePath())
}

async function mount() {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(createElement(Show)))
  return { host, unmount: async () => { await act(async () => root.unmount()); host.remove() } }
}

afterEach(() => window.history.replaceState(null, '', '/'))

test('usePath reads the current path and follows navigate', async () => {
  const view = await mount()
  expect(view.host.textContent).toBe('/')
  await act(async () => navigate('/stats'))
  expect(window.location.pathname).toBe('/stats')
  expect(view.host.textContent).toBe('/stats')
  await act(async () => navigate('/settings'))
  expect(view.host.textContent).toBe('/settings')
  await view.unmount()
})

test('the back button changes the path the page shows', async () => {
  const view = await mount()
  await act(async () => navigate('/exams'))
  await act(async () => {
    window.history.replaceState(null, '', '/map')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(view.host.textContent).toBe('/map')
  await view.unmount()
})

test('a path the page does not have, or one with a trailing slash, reads as the nearest path it does have', async () => {
  window.history.replaceState(null, '', '/stats/')
  let view = await mount()
  expect(view.host.textContent).toBe('/stats')
  await view.unmount()
  window.history.replaceState(null, '', '/nowhere')
  view = await mount()
  expect(view.host.textContent).toBe('/')
  await view.unmount()
})

test('navigating to the path the page is on adds no history entry', () => {
  window.history.replaceState(null, '', '/admin')
  const before = window.history.length
  navigate('/admin')
  expect(window.history.length).toBe(before)
})

test('redirect replaces the entry instead of adding one', async () => {
  const view = await mount()
  const before = window.history.length
  await act(async () => redirect('/exams'))
  expect(window.location.pathname).toBe('/exams')
  expect(window.history.length).toBe(before)
  expect(view.host.textContent).toBe('/exams')
  await view.unmount()
})
