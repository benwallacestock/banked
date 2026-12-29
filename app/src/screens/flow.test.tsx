import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import { type AppState, type Hand, initialState, reducer, totals } from '../game'
import { load } from '../storage'
import { headerLine, renderApp } from '../test/helpers'

afterEach(cleanup)

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
  { id: 'c', name: 'Cy' },
]

function hand(...cards: CardName[]): Hand {
  return { cards, bust: false }
}

function started(hands: [string, Hand][] = [], camera = false): AppState {
  let state = reducer(initialState(), { type: 'begin', players, camera })
  for (const [playerId, h] of hands) state = reducer(state, { type: 'saveHand', playerId, hand: h })
  return state
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('a game from Home to Game over', () => {
  it('sets up players, taps in hands, finishes a round and ends at 200', async () => {
    const { user, storage, router } = renderApp('/')
    await user.click(button('Start a new game'))
    await user.type(screen.getByRole('combobox', { name: 'Player 1' }), 'Ana')
    await user.type(screen.getByRole('combobox', { name: 'Player 2' }), 'Ben')
    await user.click(screen.getByRole('radio', { name: 'Tapping cards' }))
    await user.click(button('Start game'))

    // The round's players; a tap opens a hand, saving comes back.
    expect(router.state.location.pathname).toBe('/round')
    await user.click(button(/^Ana, to enter/))
    expect(headerLine()).toBe('Total 0 · round 1 · 0 of 2 scored')
    expect((button('Save') as HTMLButtonElement).disabled).toBe(true)
    for (const key of ['12', '9', '7', '3', '×2', '+4', 'Second chance']) await user.click(button(key))
    expect(screen.getByText('66', { selector: 'div' })).toBeTruthy()
    expect(screen.getByText('31 ×2, +4 · 4 of 7 numbers')).toBeTruthy()
    await user.click(button('Save'))

    expect(router.state.location.pathname).toBe('/round')
    await user.click(button(/^Ben, to enter/))
    expect(headerLine()).toBe('Total 0 · round 1 · 1 of 2 scored, the last')
    expect(screen.getByText('Total would be', { exact: false }).textContent).toBe('Total would be 0')
    await user.click(button('5'))
    await user.click(button('Save, finish round'))

    expect(router.state.location.pathname).toBe('/round-done')
    expect(screen.getByRole('heading', { name: 'Round 1 done' })).toBeTruthy()
    expect(screen.getByText('Ana leads Ben by 61 and is 134 short of 200')).toBeTruthy()
    expect(load(storage).game.rounds).toHaveLength(1)

    // Seven numbers with the bonus, twice more, takes Ana past 200.
    for (let round = 2; round <= 4; round++) {
      await user.click(button(`Start round ${round}`))
      await user.click(button(/^Ana, to enter/))
      for (const key of ['12', '11', '10', '9', '8', '7', '6']) await user.click(button(key))
      expect(screen.getByText('Seven numbers: +15 bonus added')).toBeTruthy()
      await user.click(button('Save'))
      await user.click(button(/^Ben, to enter/))
      await user.click(button('1'))
      await user.click(button('Save, finish round'))
      if (router.state.location.pathname === '/game-over') break
    }
    expect(router.state.location.pathname).toBe('/game-over')
    expect(screen.getByRole('heading', { name: 'Ana wins with 222' })).toBeTruthy()
  })

  it('opens the player’s hands from the header once a round is done, and not before', async () => {
    expect(renderApp('/hand', started()).container.querySelector('header')!.querySelectorAll('button')).toHaveLength(1)
    cleanup()
    const { user, router } = renderApp(
      '/hand',
      started([
        ['a', hand('n4')],
        ['b', hand('n5')],
        ['c', hand('n6')],
      ]),
    )
    await user.click(button("All of Ana's hands"))
    expect(router.state.location.pathname).toBe('/hands/a')
    expect(screen.getByRole('heading', { name: "Ana's hands" })).toBeTruthy()
  })

  it('remembers the camera choice for the game', async () => {
    const { user, storage } = renderApp('/hand', started())
    expect(button('5').className).toContain('h-14')
    await user.click(button('Turn camera on'))
    expect(load(storage).camera).toBe(true)
    // The compact keypad: 36px keys, numbers in rows of seven, labels for screen readers only.
    expect(button('5').style.height).toBe('36px')
    expect(screen.getByText('Numbers').className).toBe('sr-only')
    await user.click(button('5'))
    await user.click(button('Save'))
    await user.click(button(/^Ben, to scan/))
    expect(button('Turn camera off')).toBeTruthy()
  })
})

describe('bust', () => {
  it('records a bust at once, and undo takes it back', async () => {
    const { user, storage } = renderApp('/hand', started([['a', hand('n4')]]))
    expect(screen.getByText('Ben', { selector: '.text-name' })).toBeTruthy()
    await user.click(button('9'))
    await user.click(button('Bust'))
    expect(screen.getByText('Ben bust')).toBeTruthy()
    expect(headerLine()).toBe('Total 0 · round 1 · 2 of 3 scored')
    expect((button('9') as HTMLButtonElement).disabled).toBe(true)
    expect(load(storage).game.current.b).toEqual({ cards: ['n9'], bust: true })

    await user.click(button('Undo bust'))
    expect(load(storage).game.current.b).toBeUndefined()
    expect((button('9') as HTMLButtonElement).disabled).toBe(false)
    expect(button('9').getAttribute('aria-pressed')).toBe('true')

    await user.click(button('Bust'))
    await user.click(button('Done'))
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeTruthy()
    expect(button('Ben, bust, total 0')).toBeTruthy()
  })

  it('on the last hand finishes the round, and Finish round shows it', async () => {
    const { user, router, storage } = renderApp(
      '/hand',
      started([
        ['a', hand('n4')],
        ['b', hand('n5')],
      ]),
    )
    await user.click(button('Bust'))
    expect(load(storage).game.rounds).toHaveLength(1)
    await user.click(button('Finish round'))
    expect(router.state.location.pathname).toBe('/round-done')
    const cy = screen.getByText('Cy').closest('li')!
    expect(within(cy).getByText('Bust')).toBeTruthy()
  })
})

describe('undo last', () => {
  it('reverts the most recent saved hand', async () => {
    const { user, storage } = renderApp(
      '/round',
      started([
        ['a', hand('n4')],
        ['b', hand('n5')],
      ]),
    )
    await user.click(button('Undo last'))
    expect(load(storage).game.current).toEqual({ a: hand('n4') })
    expect(button(/^Ben, to enter/)).toBeTruthy()
  })

  it('is off with nothing to undo', () => {
    renderApp('/round', started())
    expect((button('Undo last') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('changing a hand', () => {
  it('reopens a finished round and recalculates the totals on save', async () => {
    const { user, storage, router } = renderApp(
      '/round-done',
      started([
        ['a', hand('n4')],
        ['b', hand('n5')],
        ['c', hand('n6')],
      ]),
    )
    // Round done's rows open the round's hands.
    await user.click(button('Ben, +5 this round, total 5'))
    expect(headerLine()).toContain('round 1 · changing a saved hand')
    expect(button('5').getAttribute('aria-pressed')).toBe('true')
    await user.click(button('12'))
    await user.click(button('Save changes'))
    expect(router.state.location.pathname).toBe('/round-done')
    expect(totals(load(storage).game).b).toBe(17)
    expect(button('Ben, +17 this round, total 17, leads')).toBeTruthy()
  })

  it('reopens any round through the player’s hands, from the list button on their hand', async () => {
    const { user, storage, router } = renderApp(
      '/round',
      started([
        ['a', hand('n4')],
        ['b', hand('n5')],
        ['c', hand('n6')],
      ]),
    )
    await user.click(button(/^Ben, to enter/))
    await user.click(button("All of Ben's hands"))
    expect(screen.getByRole('heading', { name: "Ben's hands" })).toBeTruthy()
    await user.click(button(/Round 1/))
    await user.click(button('12'))
    await user.click(button('Save changes'))
    expect(router.state.location.pathname).toBe('/hands/b')
    expect(totals(load(storage).game).b).toBe(17)
    expect(screen.getByText('17', { selector: 'div' })).toBeTruthy()
  })
})

describe('Home', () => {
  it('continues a saved game, and asks before starting a new one', async () => {
    const { user, router } = renderApp('/', started([['a', hand('n12')]]))
    expect(screen.getByText((_, el) => el?.textContent === 'Round 1 · Ana leads on 12')).toBeTruthy()
    // The lead figure is banked points: green.
    expect(screen.getByText('12', { selector: 'span' }).className).toContain('text-ok')
    expect(screen.getByText('Ana leads on 12. Two hands still to score this round.')).toBeTruthy()
    await user.click(button('Start a new game'))
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    await user.click(button('Keep playing'))
    expect(router.state.location.pathname).toBe('/')
    await user.click(button('Start a new game'))
    await user.click(button('Start new game'))
    expect(router.state.location.pathname).toBe('/setup')
    // A new game starts with empty seats; only Rematch fills them.
    expect((screen.getByRole('combobox', { name: 'Player 1' }) as HTMLInputElement).value).toBe('')
    await user.click(button('Start game'))
    expect(router.state.location.pathname).toBe('/round')
  })

  it('continues at the round’s players', async () => {
    const { user, router } = renderApp('/', started([['a', hand('n12')]]))
    await user.click(button('Continue game'))
    expect(router.state.location.pathname).toBe('/round')
    expect(screen.getByText('1 of 3 scored · first to 200')).toBeTruthy()
  })
})

describe('ending a game by hand', () => {
  it('asks first, then shows the result', async () => {
    const { user, router } = renderApp('/round', started([['a', hand('n12')]]))
    await user.click(button('End game'))
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Finish now and save the result' }),
    )
    expect(router.state.location.pathname).toBe('/game-over')
    expect(screen.getByRole('heading', { name: 'Ana wins with 12' })).toBeTruthy()
    expect(screen.getByText('Game over · 1 round · 3 players')).toBeTruthy()
  })

  it('starts a rematch with the same players', async () => {
    const { user, storage } = renderApp('/game-over', reducer(started([['a', hand('n12')]]), { type: 'endGame' }))
    await user.click(button('Rematch'))
    const game = load(storage).game
    expect(game.phase).toBe('playing')
    expect(game.players.map((p) => p.name)).toEqual(['Ana', 'Ben', 'Cy'])
    expect(game.current).toEqual({})
  })
})

describe('leaving Game over', () => {
  const over = () => reducer(started([['a', hand('n12')]]), { type: 'endGame' })

  it('Rematch goes straight to the new game’s first round, in the same mode', async () => {
    const { user, router, storage } = renderApp('/game-over', over())
    await user.click(button('Rematch'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/round'))
    expect(screen.queryByRole('button', { name: 'Continue game' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeTruthy()
    expect(button(/^Ana, to enter/)).toBeTruthy()
    expect(load(storage).game).toMatchObject({ phase: 'playing', rounds: [], current: {} })
  })

  it('Rematch keeps the entry mode of the game just played', async () => {
    for (const camera of [true, false]) {
      const state = reducer(over(), { type: 'setCamera', on: camera })
      const { user, router, storage } = renderApp('/game-over', state)
      await user.click(button('Rematch'))
      await waitFor(() => expect(router.state.location.pathname).toBe('/round'))
      expect(load(storage).camera).toBe(camera)
      cleanup()
    }
  })

  it('New game opens Setup', async () => {
    const { user, router } = renderApp('/game-over', over())
    await user.click(button('New game'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/setup'))
  })
})

describe('changing a hand from Game over', () => {
  // Ana 151 + 52 = 203 wins; Ben 151 + 10 = 161.
  const big = hand('n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'n6', 'x2', 'plus10')
  function over(): AppState {
    return started([
      ['a', big],
      ['b', big],
      ['c', hand('n1')],
      ['a', hand('n12', 'n11', 'n10', 'n9', 'plus10')],
      ['b', hand('n10')],
      ['c', hand('n1')],
    ])
  }

  async function openRound2(user: ReturnType<typeof renderApp>['user'], name: RegExp) {
    expect(screen.getByRole('heading', { name: 'Ana wins with 203' })).toBeTruthy()
    await user.click(button('Change a hand'))
    // The last round's players, in seating order.
    expect(screen.getByText('Tap a player to change one of their hands')).toBeTruthy()
    expect(screen.getByText('Shown: round 2, the last')).toBeTruthy()
    await user.click(button(name))
    await user.click(button(/Round 2/))
    expect(headerLine()).toContain('round 2 · changing a saved hand')
  }

  it('shows the result again, recalculated, when someone is still on 200', async () => {
    const { user, router } = renderApp('/game-over', over())
    await openRound2(user, /^Ben,/)
    for (const key of ['12', '11', '9', '8', '+10', '+8']) await user.click(button(key))
    await user.click(button('Save changes'))
    expect(router.state.location.pathname).toBe('/game-over')
    expect(screen.getByRole('heading', { name: 'Ben wins with 219' })).toBeTruthy()
  })

  it('carries on at Round done when nobody is on 200 any longer', async () => {
    const { user, router, storage } = renderApp('/game-over', over())
    await openRound2(user, /^Ana,/)
    // A number key goes one, two, off: two taps take a card out.
    for (const key of ['11', '10', '9']) {
      await user.click(button(key))
      await user.click(button(`${key}, two, bust`))
    }
    await user.click(button('+10'))
    await user.click(button('Save changes'))
    expect(router.state.location.pathname).toBe('/round-done')
    expect(screen.getByRole('heading', { name: 'Round 2 done' })).toBeTruthy()
    expect(totals(load(storage).game).a).toBe(163)
    await user.click(button('Start round 3'))
    expect(screen.getByRole('heading', { name: 'Round 3' })).toBeTruthy()
  })
})

describe('the winning score', () => {
  it('is set in Setup as Play to, whole numbers 50 to 1000, and used through the game', async () => {
    const { user, storage, router } = renderApp('/setup')
    expect(button('Start game')).toBeTruthy()
    // Closed, the rules read in one line.
    expect(button(/Game rules\s*First to 200 · seven-number bonus 15/)).toBeTruthy()
    await user.click(button(/Game rules/))
    const playTo = screen.getByRole('spinbutton', { name: 'Play to' }) as HTMLInputElement
    expect(playTo.value).toBe('200')
    await user.clear(playTo)
    await user.type(playTo, '40')
    expect(screen.getByText('A whole number from 50 to 1000')).toBeTruthy()
    expect((button('Start game') as HTMLButtonElement).disabled).toBe(true)
    await user.clear(playTo)
    await user.type(playTo, '60')
    await user.click(screen.getByRole('radio', { name: 'Tapping cards' }))
    await user.click(button('Start game'))
    expect(load(storage).game.target).toBe(60)

    // Player 1 scores 42, player 2 scores 1: round done, 18 short of 60.
    await user.click(button(/^Player 1, to enter/))
    for (const key of ['12', '11', '10', '9']) await user.click(button(key))
    await user.click(button('Save'))
    await user.click(button(/^Player 2, to enter/))
    await user.click(button('1'))
    await user.click(button('Save, finish round'))
    expect(screen.getByText('Player 1 leads Player 2 by 41 and is 18 short of 60')).toBeTruthy()

    // 42 + 20 passes 60 at the end of round 2.
    await user.click(button('Start round 2'))
    await user.click(button(/^Player 1, to enter/))
    for (const key of ['12', '8']) await user.click(button(key))
    await user.click(button('Save'))
    await user.click(button(/^Player 2, to enter/))
    await user.click(button('1'))
    await user.click(button('Save, finish round'))
    expect(router.state.location.pathname).toBe('/game-over')
    expect(screen.getByRole('heading', { name: 'Player 1 wins with 62' })).toBeTruthy()
  })

  it('shows the target on the round screen and the chart, and keeps it for a rematch', async () => {
    let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 150 })
    expect(state.game.target).toBe(150)
    const big = hand('n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'n6', 'x2', 'plus10')
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n5') })
    renderApp('/round', state)
    expect(screen.getByText('1 of 3 scored · first to 150')).toBeTruthy()
    expect(screen.getByText('Ana leads Ben by 5 and is 145 short of 150')).toBeTruthy()
    for (const [playerId, h] of [
      ['b', big],
      ['c', hand('n1')],
    ] as const)
      state = reducer(state, { type: 'saveHand', playerId, hand: h })
    cleanup()
    const over = renderApp('/game-over', state)
    expect(screen.getByRole('heading', { name: 'Ben wins with 151' })).toBeTruthy()
    expect(document.querySelector('svg text')?.textContent).toBe('150')
    await over.user.click(button('Rematch'))
    expect(load(over.storage).game.target).toBe(150)
  })
})
