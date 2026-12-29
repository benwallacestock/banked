import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App, memoryRouter } from '../App'
import type { AppState } from '../game'
import { STORAGE_KEY, serialize } from '../storage'

export function memoryStorage(state?: AppState): Storage {
  const data = new Map<string, string>()
  if (state) data.set(STORAGE_KEY, serialize(state))
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  }
}

// The whole app at a path, with its game in memory.
export function renderApp(path = '/', state?: AppState) {
  const storage = memoryStorage(state)
  const router = memoryRouter(path)
  const user = userEvent.setup()
  const view = render(<App router={router} storage={storage} />)
  return { ...view, router, storage, user }
}

// The Entry header's second line as read: 'Total 0 · hand 1 of 2 · next Ben'.
export function headerLine(): string {
  const line = document.querySelector('header')?.querySelector('div.flex-wrap')
  return (line?.textContent ?? '').replace(/\s+/g, ' ').trim()
}
