import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type AppState, type Hand, initialState, reducer } from '../game'
import { loadHistory, recordGame } from '../history'
import { renderApp } from '../test/helpers'

afterEach(cleanup)

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })
const button = (name: string | RegExp) => screen.getByRole('button', { name })

// Round 1 to 50: Ana has 33 saved, Ben's hand still to enter.
function lastHand(): AppState {
  const state = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id: 'g1', at: 1 })
  return reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
}

describe('game history', () => {
  it('keeps a game when it ends, and opens it read only from Home', async () => {
    const { user, storage, router } = renderApp('/hand?player=b', lastHand())
    await user.click(button('8'))
    await user.click(button('Save, finish round'))
    expect(router.state.location.pathname).toBe('/game-over')
    expect(loadHistory(storage).map((g) => g.id)).toEqual(['g1'])

    await router.navigate('/')
    await screen.findByText('Works offline. Scores are saved on this device only.')
    // The game just played opens on Game over; Home is where the history is.
    expect(button(/Ana won with 33/)).toBeTruthy()
    await router.navigate('/history/g1')
    expect(await screen.findByRole('heading', { name: 'Ana wins with 33' })).toBeTruthy()
    // Read only: no way to change it or play on, but it can be shared.
    expect(screen.queryByRole('button', { name: 'Change a hand' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Rematch' })).toBeNull()
    expect(button('Share result as an image')).toBeTruthy()
  })

  it('takes a game out again when an undo means it has not ended', async () => {
    const { user, storage, router } = renderApp('/hand?player=b', lastHand())
    await user.click(button('8'))
    await user.click(button('Save, finish round'))
    expect(loadHistory(storage)).toHaveLength(1)
    // Game over's Change a hand has Undo last, for the hand that won it.
    await user.click(await screen.findByRole('button', { name: 'Change a hand' }))
    await user.click(screen.getByRole('button', { name: 'Undo last' }))
    expect(loadHistory(storage)).toEqual([])
    // Back at the round that hand was saved in, to score it again.
    expect(router.state.location.pathname).toBe('/round')
    expect(screen.getByRole('button', { name: /^Ben, to enter/ })).toBeTruthy()
  })

  it('deletes a game after asking', async () => {
    const { user, storage, router } = renderApp('/history/players')
    const done = reducer(lastHand(), { type: 'saveHand', playerId: 'b', hand: hand('n8') })
    recordGame(storage, done.game, Date.UTC(2026, 11, 14))
    await router.navigate('/')
    await user.click(await screen.findByRole('button', { name: /Ana won with 33/ }))
    await user.click(button('Delete game'))
    const dialog = screen.getByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(loadHistory(storage)).toHaveLength(1)
    await user.click(button('Delete game'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete game' }))
    expect(loadHistory(storage)).toEqual([])
    // Back on Home, its list empty again.
    expect(router.state.location.pathname).toBe('/')
    expect(await screen.findByText('Works offline. Scores are saved on this device only.')).toBeTruthy()
    expect(screen.queryByText('Past games')).toBeNull()
  })

  it('shows each player’s record', async () => {
    const { user, storage, router } = renderApp('/history/players')
    const done = reducer(lastHand(), { type: 'saveHand', playerId: 'b', hand: hand('n8') })
    recordGame(storage, done.game, 1)
    await router.navigate('/')
    await user.click(await screen.findByRole('button', { name: 'Player stats' }))
    expect(screen.getByRole('heading', { name: 'Player stats' })).toBeTruthy()
    // In the flow at the end of the list, not pinned over it.
    expect(button('Export all data').closest('.overflow-y-auto')).not.toBeNull()
    // One row per player: games and wins, and the average hand.
    const ana = button(/^Ana/)
    expect(within(ana).getByText('1 game · 1 win')).toBeTruthy()
    expect(within(ana).getByText('average hand 33')).toBeTruthy()
    expect(within(button(/^Ben/)).getByText('1 game · 0 wins')).toBeTruthy()
    await user.click(ana)
    expect(screen.getByRole('heading', { name: 'Ana' })).toBeTruthy()
    expect(screen.getByText('12 · 11 · 10')).toBeTruthy()
  })

  it('names the boldest bust on the result and in the player records', async () => {
    const { storage, router } = renderApp('/')
    let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id: 'g2', at: 1 })
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
    state = reducer(state, {
      type: 'saveHand',
      playerId: 'b',
      hand: { cards: ['n7', 'n9', 'n9', 'plus4'], bust: true },
    })
    recordGame(storage, state.game, 1)
    await router.navigate('/history/g2')
    const row = (await screen.findByText('Boldest bust')).parentElement!
    expect(within(row).getByText('Ben, bust holding 20')).toBeTruthy()
    await router.navigate('/players/n-ben')
    await screen.findByRole('heading', { name: 'Ben' })
    const boldest = screen.getByText('Boldest bust').parentElement!
    expect(within(boldest).getByText('20')).toBeTruthy()
  })

  it('opens Player stats from Home once a game has finished, and goes back there', async () => {
    // A game in progress and no finished game yet: nothing to open.
    renderApp('/', lastHand())
    await screen.findByText('Works offline. Scores are saved on this device only.')
    expect(screen.queryByRole('button', { name: 'Player stats' })).toBeNull()
    cleanup()
    const { user, storage, router } = renderApp('/history/players')
    recordGame(storage, reducer(lastHand(), { type: 'saveHand', playerId: 'b', hand: hand('n8') }).game, 1)
    await router.navigate('/')
    await screen.findByText('Works offline. Scores are saved on this device only.')
    await user.click(button('Player stats'))
    expect(router.state.location.pathname).toBe('/history/players')
    await user.click(button('Back to home'))
    expect(router.state.location.pathname).toBe('/')
  })

  it('sends the old History address Home', async () => {
    const { router } = renderApp('/history')
    expect(router.state.location.pathname).toBe('/')
  })
})
