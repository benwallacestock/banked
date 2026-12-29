import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { APP_NAME, TAGLINE } from '../appName'
import { type AppState, type Hand, initialState, reducer } from '../game'
import { recordGame } from '../history'
import { addSampleData } from '../sample'
import { renderApp } from '../test/helpers'
import { HOW_IT_WORKS, INTRO } from './Home'

afterEach(cleanup)

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
  { id: 'c', name: 'Cy' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })
const button = (name: string | RegExp) => screen.getByRole('button', { name })

// Ana 33, Ben bust, Cy 1: Ana wins to 30.
function finished(): AppState {
  let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id: 'g1', at: 1 })
  state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
  state = reducer(state, { type: 'saveHand', playerId: 'b', hand: { cards: ['n9', 'n9'], bust: true } })
  return reducer(state, { type: 'saveHand', playerId: 'c', hand: hand('n1') })
}

async function homeWith(record: (storage: Storage) => void, state?: AppState) {
  const view = renderApp('/history/players', state)
  record(view.storage)
  await view.router.navigate('/')
  await screen.findByText('Works offline. Scores are saved on this device only.')
  return view
}

describe('Home', () => {
  it('says what the app does and how on a first launch', () => {
    renderApp('/')
    expect(screen.getByRole('heading', { name: APP_NAME, level: 1 })).toBeTruthy()
    expect(screen.getByText(INTRO)).toBeTruthy()
    expect(screen.getByText(TAGLINE)).toBeTruthy()
    for (const line of HOW_IT_WORKS) expect(screen.getByText(line)).toBeTruthy()
    expect(button('Start a new game')).toBeTruthy()
    expect(screen.queryByText('Past games')).toBeNull()
    expect(screen.queryByRole('button', { name: /Play again/ })).toBeNull()
  })

  it('lists past games newest first, each opening its result, with Player stats under the figures', async () => {
    const { user, router } = await homeWith((s) => recordGame(s, finished().game, Date.UTC(2026, 11, 14)))
    expect(screen.queryByText(INTRO)).toBeNull()
    const row = button(/Ana won with 33/)
    expect(within(row).getByText('3 players · 1 round · Cy 1')).toBeTruthy()
    expect(within(row).getByText('14 Dec')).toBeTruthy()
    // The figures are plain; the button under them opens the stats.
    expect(screen.getByText('Hands scored').closest('button')).toBeNull()
    await user.click(button('Player stats'))
    expect(router.state.location.pathname).toBe('/history/players')
    await user.click(button('Back to home'))
    await user.click(button(/Ana won with 33/))
    expect(router.state.location.pathname).toBe('/history/g1')
  })

  it('opens a just-finished game on Game over, where Rematch is', async () => {
    const state = finished()
    const { user, router } = await homeWith((s) => recordGame(s, state.game, 1), state)
    await user.click(button(/Ana won with 33/))
    expect(router.state.location.pathname).toBe('/game-over')
  })

  it('has no Play again, and Setup no Same as last game: autocomplete and Rematch cover it', async () => {
    const { user, router } = await homeWith((s) => recordGame(s, finished().game, 1))
    expect(screen.queryByRole('button', { name: /Play again/ })).toBeNull()
    await user.click(button('Start a new game'))
    expect(router.state.location.pathname).toBe('/setup')
    expect(screen.queryByRole('button', { name: /Same as last game/ })).toBeNull()
    // Add player is a standard secondary button, solid border, full width.
    const add = button('Add player')
    expect(add.className).toContain('border-border')
    expect(add.className).not.toContain('dashed')
    expect(add.className).toContain('w-full')
  })

  it('groups a long list of past games by month', async () => {
    await homeWith((s) => {
      addSampleData(s, Date.UTC(2026, 11, 20))
      for (let i = 0; i < 4; i++) recordGame(s, { ...finished().game, id: `real-${i}` }, Date.UTC(2026, 11, 1 + i))
    })
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'December 2026',
      'November 2026',
    ])
    expect(screen.getAllByRole('button', { name: /won with|shared the win/ })).toHaveLength(12)
  })
})
