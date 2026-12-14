import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from './App'
import { resetStoreForTests } from './lib/store'
import { NEW_JOURNEY } from './lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  resetStoreForTests()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

test('while it finds out who is signed in, the page shows just the brand', async () => {
  fetchMock.mockReturnValue(new Promise(() => {}))
  await act(async () => root.render(<App />))
  expect(host.textContent).toBe('Tidal')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toBe('/api/me')
})

test('signed out, the page is the front page', async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/me') return reply(401, { error: 'Sign in first.' })
    if (url === '/api/preview') return reply(200, { preview: { totalSecs: 0, todaySecs: 0, goalSecs: 7200, week: { start: '2026-12-07', days: [0, 0, 0, 0, 0, 0, 0], goalDays: 0 }, streakDays: 0, weeksActive: 0 }, journey: NEW_JOURNEY, generatedAt: 0 })
    return reply(200, { google: false })
  })
  await act(async () => root.render(<App />))
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  expect(host.querySelector('h1')?.textContent).toBe('Tidal')
  expect(host.textContent).toContain('Track your own study')
})
