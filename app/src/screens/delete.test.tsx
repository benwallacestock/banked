import { act, cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type AppState, type Hand, initialState, reducer } from '../game'
import { loadHistory, recordGame } from '../history'
import { loadNames, rememberNames } from '../names'
import { playerRecords } from '../playerStats'
import { load } from '../storage'
import { renderApp } from '../test/helpers'

afterEach(cleanup)

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })

// One round played of a game to 200.
function playing(id = 'g1'): AppState {
  let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 200, id, at: 1 })
  state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11') })
  return reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n3') })
}

// A finished game: Ana 33 to Ben 1, to 30.
function finished(id: string) {
  let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id, at: 1 })
  state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
  return reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n1') }).game
}

describe('ending a game in progress', () => {
  it('can still finish now and save the result', async () => {
    const view = renderApp('/round', playing())
    await view.user.click(screen.getByRole('button', { name: 'End game' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'End the game now?' })
    await view.user.click(within(dialog).getByRole('button', { name: 'Finish now and save the result' }))
    expect(await screen.findByRole('heading', { name: /Ana wins/ })).toBeTruthy()
    expect(loadHistory(view.storage).map((g) => g.id)).toEqual(['g1'])
  })

  it('can discard it, after asking, leaving no history, no stats and nothing to undo', async () => {
    const view = renderApp('/round', playing())
    await view.user.click(screen.getByRole('button', { name: 'End game' }))
    await view.user.click(await screen.findByRole('button', { name: 'Discard this game' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Discard this game?' })
    expect(within(confirm).getByText('Nothing is saved.')).toBeTruthy()
    await view.user.click(within(confirm).getByRole('button', { name: 'Discard' }))
    await screen.findByRole('button', { name: 'Start a new game' })
    expect(screen.queryByRole('button', { name: 'Continue game' })).toBeNull()
    expect(view.router.state.location.pathname).toBe('/')
    expect(loadHistory(view.storage)).toEqual([])
    expect(playerRecords(loadHistory(view.storage))).toEqual([])
    const saved = load(view.storage)
    expect(saved.game.phase).toBe('setup')
    expect(saved.past).toEqual([])
  })

  it('keeps the game when the discard is not confirmed', async () => {
    const view = renderApp('/round-done', playing())
    await view.user.click(screen.getByRole('button', { name: 'End game' }))
    await view.user.click(await screen.findByRole('button', { name: 'Discard this game' }))
    await view.user.click(await screen.findByRole('button', { name: 'Keep it' }))
    expect(load(view.storage).game.phase).toBe('playing')
    expect(view.router.state.location.pathname).toBe('/round-done')
  })
})

describe("deleting from Home's list", () => {
  async function home() {
    const view = renderApp('/history/players')
    rememberNames(view.storage, ['Ana', 'Ben'])
    recordGame(view.storage, finished('g1'), 1)
    recordGame(view.storage, finished('g2'), 2)
    await act(() => view.router.navigate('/'))
    await screen.findByText('Works offline. Scores are saved on this device only.')
    return view
  }
  const games = () => screen.getByText('Games').nextElementSibling?.textContent

  it('puts a Delete button on each row in Edit, and takes them away with Done', async () => {
    const view = await home()
    expect(screen.queryAllByRole('button', { name: /^Delete / })).toHaveLength(0)
    await view.user.click(screen.getByRole('button', { name: 'Edit' }))
    const deletes = screen.getAllByRole('button', { name: /^Delete Ana won with 33/ })
    expect(deletes).toHaveLength(2)
    for (const d of deletes) expect(d.className).toMatch(/h-12/)
    await view.user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryAllByRole('button', { name: /^Delete / })).toHaveLength(0)
  })

  it('asks first, then deletes the game and updates the figures and stats at once', async () => {
    const view = await home()
    expect(games()).toBe('2')
    await view.user.click(screen.getByRole('button', { name: 'Edit' }))
    await view.user.click(screen.getAllByRole('button', { name: /^Delete / })[0]!)
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete this game?' })
    await view.user.click(within(confirm).getByRole('button', { name: 'Keep it' }))
    expect(loadHistory(view.storage)).toHaveLength(2)

    await view.user.click(screen.getAllByRole('button', { name: /^Delete / })[0]!)
    await view.user.click(
      within(await screen.findByRole('alertdialog', { name: 'Delete this game?' })).getByRole('button', {
        name: 'Delete game',
      }),
    )
    expect(loadHistory(view.storage)).toHaveLength(1)
    expect(games()).toBe('1')
    expect(playerRecords(loadHistory(view.storage)).find((r) => r.name === 'Ana')?.games).toBe(1)
  })

  it('keeps the players as remembered names when their last game goes', async () => {
    const view = await home()
    await view.user.click(screen.getByRole('button', { name: 'Edit' }))
    for (let i = 0; i < 2; i++) {
      await view.user.click(screen.getAllByRole('button', { name: /^Delete / })[0]!)
      await view.user.click(
        within(await screen.findByRole('alertdialog', { name: 'Delete this game?' })).getByRole('button', {
          name: 'Delete game',
        }),
      )
    }
    expect(loadHistory(view.storage)).toEqual([])
    expect(loadNames(view.storage)).toEqual(expect.arrayContaining(['Ana', 'Ben']))
  })
})
