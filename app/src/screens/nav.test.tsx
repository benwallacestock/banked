import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type AppState, type Hand, initialState, reducer } from '../game'
import { recordGame } from '../history'
import { load } from '../storage'
import { renderApp } from '../test/helpers'

// Each screen's way back: the on-screen back button and the browser's (or
// Android's) back go to the same place, and never into a finished game's
// entry screens or a hand already saved.

afterEach(cleanup)

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const OFFLINE = 'Works offline. Scores are saved on this device only.'

function playing(): AppState {
  return reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id: 'g1' })
}

function render(state?: AppState) {
  const view = renderApp('/', state)
  // The browser's back.
  const browserBack = () => act(() => view.router.navigate(-1))
  const path = () => view.router.state.location.pathname + view.router.state.location.search
  return { ...view, browserBack, path }
}

describe('back', () => {
  it('Setup goes Home, and keeps the names typed for coming straight back', async () => {
    const { user, path, browserBack } = render()
    await user.click(button('Start a new game'))
    await user.type(screen.getByRole('combobox', { name: 'Player 1' }), 'Dee')
    await user.click(button('Back to home'))
    expect(path()).toBe('/')
    await user.click(button('Start a new game'))
    expect((screen.getByRole('combobox', { name: 'Player 1' }) as HTMLInputElement).value).toBe('Dee')
    await browserBack()
    expect(path()).toBe('/')
  })

  it('a started game goes Home, not back to Setup', async () => {
    const { user, path, browserBack } = render()
    await user.click(button('Start a new game'))
    await user.click(screen.getByRole('radio', { name: 'Tapping cards' }))
    await user.click(button('Start game'))
    expect(path()).toBe('/round')
    await browserBack()
    expect(path()).toBe('/')
  })

  it('a hand opens on top of the round: saving or back returns to it, and back from the round goes Home', async () => {
    const { user, path, browserBack } = render(playing())
    await user.click(button('Continue game'))
    expect(path()).toBe('/round')
    await user.click(button(/^Ana, to enter/))
    expect(path()).toBe('/hand?player=a')
    await user.click(button('7'))
    await user.click(button('Save'))
    expect(path()).toBe('/round')
    // Never back to the hand just saved.
    await user.click(button(/^Ben, to enter/))
    await browserBack()
    expect(path()).toBe('/round')
    await user.click(button(/^Ben, to enter/))
    await user.click(button('Back to the round'))
    expect(path()).toBe('/round')
    await browserBack()
    expect(path()).toBe('/')
    expect(screen.getByText(OFFLINE)).toBeTruthy()
  })

  it('Home from a hand is two backs, and leaves the game for later', async () => {
    const { user, path, storage } = render(playing())
    await user.click(button('Continue game'))
    await user.click(button(/^Ana, to enter/))
    await user.click(button('Back to the round'))
    await user.click(button('Back to home'))
    expect(path()).toBe('/')
    expect(button('Continue game')).toBeTruthy()
    expect(load(storage).game.phase).toBe('playing')
  })

  it('/standings, from an old link or history, goes to the round, or the result once the game is over', async () => {
    const view = render(playing())
    await act(() => view.router.navigate('/standings'))
    expect(view.path()).toBe('/round')
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeTruthy()
    cleanup()
    const won = reducer(lastRound(), { type: 'saveHand', playerId: 'b', hand: hand('n3') })
    const after = render(won)
    await act(() => after.router.navigate('/standings?pick'))
    expect(after.path()).toBe('/game-over')
  })

  it('a player’s hands open from the list button on their hand: back to the hand, then the round', async () => {
    let state = playing()
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n3') })
    state = reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n4') })
    const { user, path, browserBack } = render(state)
    await user.click(button('Continue game'))
    await user.click(button(/^Ben, to enter/))
    await user.click(button("All of Ben's hands"))
    expect(path()).toBe('/hands/b')
    await user.click(button('Back'))
    expect(path()).toBe('/hand?player=b')
    await user.click(button('Back to the round'))
    expect(path()).toBe('/round')
    await browserBack()
    expect(path()).toBe('/')
  })

  it('a changed hand goes back to its list, which goes back to the hand it was opened from', async () => {
    let state = playing()
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n3') })
    state = reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n4') })
    const { user, path, browserBack } = render(state)
    // Round 1 is done: Continue opens round 2.
    await user.click(button('Continue game'))
    expect(path()).toBe('/round')
    await user.click(button(/^Ana, to enter/))
    await user.click(button("All of Ana's hands"))
    await user.click(button(/Round 1/))
    expect(path()).toBe('/hand?player=a&round=1')
    // Opened from the list: no list button, the back button goes there.
    expect(screen.queryByRole('button', { name: "All of Ana's hands" })).toBeNull()
    await user.click(button('5'))
    await user.click(button('Save changes'))
    expect(path()).toBe('/hands/a')
    await browserBack()
    expect(path()).toBe('/hand?player=a')
    await browserBack()
    expect(path()).toBe('/round')
  })

  it('after Game over, back goes Home, not into the finished game', async () => {
    const { user, path, browserBack } = render(playing())
    await user.click(button('Continue game'))
    await user.click(button(/^Ana, to enter/))
    await user.click(button('12'))
    await user.click(button('11'))
    await user.click(button('10'))
    await user.click(button('Save'))
    await user.click(button(/^Ben, to enter/))
    await user.click(button('3'))
    await user.click(button('Save, finish round'))
    expect(path()).toBe('/game-over')
    await browserBack()
    expect(path()).toBe('/')
    await user.click(button(/Ana won with 33/))
    expect(path()).toBe('/game-over')
    await user.click(button('Back to home'))
    expect(path()).toBe('/')
  })

  it('a hand changed from Game over that reopens the game lands on Round done, whose back goes Home', async () => {
    let state = playing()
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
    state = reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n3') })
    const { user, path, browserBack } = render(state)
    await user.click(button(/Ana won with 33/))
    await user.click(button('Change a hand'))
    expect(path()).toBe('/round-done')
    await user.click(button(/^Ana,/))
    expect(path()).toBe('/hands/a')
    await user.click(button(/Round 1/))
    // Ana's 33 becomes 12: nobody is on 30.
    for (const k of ['11', '10']) {
      await user.click(button(k))
      await user.click(button(`${k}, two, bust`))
    }
    await user.click(button('Save changes'))
    expect(path()).toBe('/round-done')
    await browserBack()
    expect(path()).toBe('/')
    await user.click(button('Continue game'))
    expect(path()).toBe('/round')
  })

  it('Game over’s Change a hand goes back to the result, by its back button or See the result', async () => {
    const won = reducer(lastRound(), { type: 'saveHand', playerId: 'b', hand: hand('n3') })
    const { user, path, browserBack } = render(won)
    await user.click(button(/Ana won with 33/))
    await user.click(button('Change a hand'))
    expect(screen.getByRole('heading', { name: 'Change a hand' })).toBeTruthy()
    await user.click(button('Back to the result'))
    expect(path()).toBe('/game-over')
    await user.click(button('Change a hand'))
    await user.click(button('See the result'))
    expect(path()).toBe('/game-over')
    await browserBack()
    expect(path()).toBe('/')
  })

  it('Round done goes Home', async () => {
    let state = playing()
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n3') })
    const { user, path } = render(state)
    await user.click(button('Continue game'))
    await user.click(button(/^Ben, to enter/))
    await user.click(button('4'))
    await user.click(button('Save, finish round'))
    expect(path()).toBe('/round-done')
    await user.click(button('Back to home'))
    expect(path()).toBe('/')
  })

  it('a past game and Player stats go back Home', async () => {
    const view = render()
    recordGame(view.storage, reducer(lastRound(), { type: 'saveHand', playerId: 'b', hand: hand('n3') }).game, 1)
    await act(() => view.router.navigate('/history/players'))
    await act(() => view.router.navigate(-1))
    const { user, path, browserBack } = view
    await screen.findByText(OFFLINE)
    await user.click(button(/Ana won with 33/))
    expect(path()).toBe('/history/g1')
    await user.click(button('Back to home'))
    expect(path()).toBe('/')
    await user.click(button('Player stats'))
    await user.click(button('Back to home'))
    expect(path()).toBe('/')
    await user.click(button('Player stats'))
    await browserBack()
    expect(path()).toBe('/')
  })
})

function lastRound(): AppState {
  return reducer(playing(), { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
}
