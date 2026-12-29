import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type AppState, type Hand, initialState, reducer } from '../game'
import { renderApp } from '../test/helpers'

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const button = (name: string) => screen.getByRole('button', { name, exact: true } as never)
const started = (): AppState => reducer(initialState(), { type: 'begin', players, camera: false })
const vibrate = vi.fn()

beforeEach(() => {
  vibrate.mockClear()
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function tapSeven(user: ReturnType<typeof renderApp>['user']) {
  for (const k of ['0', '1', '2', '3', '4', '5', '6']) await user.click(button(k))
}

describe('the seven-number moment', () => {
  it('plays once when the seventh number goes on, with a haptic tick', async () => {
    const { user } = renderApp('/hand', started())
    await tapSeven(user)
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('confetti')).toBeTruthy()
    // The seven lit keys run, left to right.
    const run = [...document.querySelectorAll('.seven-run')].map((k) => k.textContent)
    expect(run).toEqual(['0', '1', '2', '3', '4', '5', '6'])
    expect(screen.getByText('Seven numbers: +15 bonus added').className).toContain('seven-banner')
    // A key off and on again does not play it twice.
    await user.click(button('6'))
    await user.click(button('6, two, bust'))
    await user.click(button('6'))
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('is over after a moment, leaving everything as it was', async () => {
    const { user } = renderApp('/hand', started())
    await tapSeven(user)
    await new Promise((resolve) => setTimeout(resolve, 1300))
    expect(screen.queryByTestId('confetti')).toBeNull()
    expect(document.querySelectorAll('.seven-run')).toHaveLength(0)
    expect(document.querySelector('[data-score]')?.textContent).toBe('36')
  })

  it('does not play on reopening a saved hand with seven numbers', async () => {
    const seven: Hand = { cards: ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'], bust: false }
    const state = reducer(started(), { type: 'saveHand', playerId: 'a', hand: seven })
    renderApp('/hand?player=a', state)
    expect(screen.getByText('Seven numbers: +15 bonus added')).toBeTruthy()
    expect(vibrate).not.toHaveBeenCalled()
    expect(screen.queryByTestId('confetti')).toBeNull()
  })

  it('moves nothing with reduced motion: the keys and banner just turn ok', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('reduce'),
        addEventListener() {},
        removeEventListener() {},
      })),
    )
    const { user } = renderApp('/hand', started())
    await tapSeven(user)
    expect(screen.queryByTestId('confetti')).toBeNull()
    expect(document.querySelector('.seven-pop')).toBeNull()
    // The keys and banner still take the ok colour (index.css, reduced motion).
    expect(document.querySelectorAll('.seven-run')).toHaveLength(7)
    expect(screen.getByText('Seven numbers: +15 bonus added').className).toContain('seven-banner')
  })
})
