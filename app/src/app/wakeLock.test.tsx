import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type AppState, initialState, reducer } from '../game'
import { renderApp } from '../test/helpers'
import { KEEP_SCREEN_ON_KEY } from './wakeLock'

// The Screen Wake Lock API, stood in for: each request gives a sentinel the
// browser can release (as it does when the page is hidden).
class Sentinel extends EventTarget {
  released = false
  release = vi.fn(async () => {
    this.released = true
    this.dispatchEvent(new Event('release'))
  })
}
const locks: Sentinel[] = []
const request = vi.fn(async () => {
  const s = new Sentinel()
  locks.push(s)
  return s
})
const held = () => locks.filter((s) => !s.released).length

let visibility: DocumentVisibilityState = 'visible'

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const playing = (): AppState => reducer(initialState(), { type: 'begin', players, camera: false })

beforeEach(() => {
  locks.length = 0
  request.mockClear()
  visibility = 'visible'
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true })
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(navigator, 'wakeLock')
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('keeping the screen on', () => {
  it('holds a wake lock on the entry screen in tap mode, and asks again when the page comes back', async () => {
    renderApp('/hand', playing())
    await waitFor(() => expect(held()).toBe(1))
    expect(request).toHaveBeenCalledWith('screen')
    // Hidden: the browser lets it go. Back: it is asked for again.
    act(() => {
      visibility = 'hidden'
      for (const s of locks) void s.release()
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(held()).toBe(0)
    act(() => {
      visibility = 'visible'
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(held()).toBe(1))
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('keeps it through the round and a player’s hands, and lets it go on Home', async () => {
    let state = playing()
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: { cards: ['n3'], bust: false } })
    state = reducer(state, { type: 'saveHand', playerId: 'b', hand: { cards: ['n4'], bust: false } })
    const { user, router } = renderApp('/round', state)
    await waitFor(() => expect(held()).toBe(1))
    await user.click(screen.getByRole('button', { name: /^Ana, to enter/ }))
    await user.click(screen.getByRole('button', { name: "All of Ana's hands" }))
    expect(screen.getByRole('heading', { name: "Ana's hands" })).toBeTruthy()
    expect(held()).toBe(1)
    await act(() => router.navigate('/'))
    expect(screen.getByRole('button', { name: /Continue/ })).toBeTruthy()
    await waitFor(() => expect(held()).toBe(0))
  })

  it('holds nothing on Game over', async () => {
    let state = playing()
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: { cards: ['n12'], bust: false } })
    state = reducer(state, { type: 'endGame' } as never)
    renderApp('/game-over', state)
    await act(async () => undefined)
    expect(request).not.toHaveBeenCalled()
  })

  it('is a setting on the device: turned off from the round’s app bar, the lock goes and stays gone', async () => {
    const { user, storage } = renderApp('/round', playing())
    await waitFor(() => expect(held()).toBe(1))
    // One control on the round: the icon toggle, not Setup's row.
    expect(screen.queryByRole('checkbox', { name: 'Keep screen on' })).toBeNull()
    const toggle = screen.getByRole('button', { name: 'Keep screen on' })
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    // The states differ in shape and fill, not only in colour: a sun (a
    // solid disc) while on, a crescent moon (an outline, no disc) while it
    // may sleep.
    expect(toggle.querySelector('circle[fill="currentColor"]')).toBeTruthy()
    await user.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(toggle.querySelector('circle')).toBeNull()
    expect(toggle.querySelector('[fill="currentColor"]')).toBeNull()
    expect(storage.getItem(KEEP_SCREEN_ON_KEY)).toBe('off')
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Screen can sleep'))
    await waitFor(() => expect(held()).toBe(0))
    await user.click(screen.getByRole('button', { name: /^Ana, to enter/ }))
    await act(async () => undefined)
    expect(held()).toBe(0)
  })

  it('turns back on from the same button, and says so', async () => {
    const { user, storage } = renderApp('/round', playing())
    const toggle = screen.getByRole('button', { name: 'Keep screen on' })
    await user.click(toggle)
    await user.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(storage.getItem(KEEP_SCREEN_ON_KEY)).toBeNull()
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Screen stays on'))
    await waitFor(() => expect(held()).toBe(1))
  })

  it('is not on Round done, and is a row with its line in Setup', () => {
    let state = playing()
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: { cards: ['n3'], bust: false } })
    state = reducer(state, { type: 'saveHand', playerId: 'b', hand: { cards: ['n4'], bust: false } })
    renderApp('/round-done', state)
    expect(screen.getByRole('heading', { name: 'Round 1 done' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Keep screen on' })).toBeNull()
    cleanup()
    renderApp('/setup')
    const box = screen.getByRole('checkbox', { name: 'Keep screen on' }) as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(screen.queryByRole('button', { name: 'Keep screen on' })).toBeNull()
    expect(screen.getByText('The phone stays awake while a game is on. It uses more battery.')).toBeTruthy()
  })

  it('shows the setting disabled where the browser has no wake lock, and says why', () => {
    Reflect.deleteProperty(navigator, 'wakeLock')
    renderApp('/round', playing())
    const toggle = screen.getByRole('button', { name: 'Keep screen on' }) as HTMLButtonElement
    expect(toggle.disabled).toBe(true)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(toggle.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(toggle.getAttribute('aria-describedby')!)?.textContent).toBe(
      'This browser cannot keep the screen on.',
    )
    cleanup()
    renderApp('/setup')
    const box = screen.getByRole('checkbox', { name: 'Keep screen on' }) as HTMLInputElement
    expect(box.disabled).toBe(true)
    expect(screen.getByText('This browser cannot keep the screen on.')).toBeTruthy()
  })
})
