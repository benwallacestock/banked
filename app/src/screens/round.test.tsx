import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import { type AppState, type Hand, initialState, reducer } from '../game'
import { load } from '../storage'
import { headerLine, renderApp } from '../test/helpers'

afterEach(cleanup)

const NAMES = ['Ana', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ida', 'Jon', 'Kim', 'Lou']

function started(count: number, hands: [string, Hand][] = []): AppState {
  const players = NAMES.slice(0, count).map((name) => ({ id: name.toLowerCase(), name }))
  let state = reducer(initialState(), { type: 'begin', players, camera: false })
  for (const [playerId, h] of hands) state = reducer(state, { type: 'saveHand', playerId, hand: h })
  return state
}

const hand = (...cards: CardName[]): Hand => ({ cards, bust: false })
const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('the round screen', () => {
  it('shows every player in seating order with this round’s state and their total', () => {
    renderApp(
      '/round',
      started(3, [
        ['ben', hand('n12', 'n4')],
        ['cy', { cards: ['n5', 'n5'], bust: true }],
      ]),
    )
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeTruthy()
    expect(screen.getByText('2 of 3 scored · first to 200')).toBeTruthy()
    const rows = within(screen.getByRole('list')).getAllByRole('button')
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Ana, to enter, total 0',
      'Ben, +16 this round, total 16, leads',
      'Cy, bust, total 0',
    ])
    // Still to score: a raised tile, the thing to do.
    expect(rows[0]!.className.split(' ')).toContain('bg-surface')
    expect(rows[1]!.className.split(' ')).not.toContain('bg-surface')
    expect(within(rows[1]!).getByText('+16').parentElement!.className).toContain('text-ok')
    expect(within(rows[2]!).getByText('Bust').parentElement!.className).toContain('text-danger')
  })

  it('marks the leader, and says under the title by how much and how far from the target', () => {
    renderApp(
      '/round',
      started(3, [
        ['ben', hand('n12', 'n4')],
        ['ana', hand('n9')],
      ]),
    )
    expect(screen.getByText('2 of 3 scored · first to 200')).toBeTruthy()
    expect(screen.getByText('Ben leads Ana by 7 and is 184 short of 200')).toBeTruthy()
    const rows = within(screen.getByRole('list')).getAllByRole('button')
    expect(rows.map((r) => within(r).queryByText('Leads') !== null)).toEqual([false, true, false])
  })

  it('names no leader before anyone has a point, and a shared lead as shared', () => {
    renderApp('/round', started(3, [['ana', { cards: ['n4', 'n4'], bust: true }]]))
    expect(screen.queryByText('Leads')).toBeNull()
    expect(screen.queryByText(/lead/)).toBeNull()
    cleanup()
    renderApp(
      '/round',
      started(3, [
        ['ana', hand('n5')],
        ['cy', hand('n5')],
      ]),
    )
    expect(screen.getByText('Ana and Cy share the lead on 5')).toBeTruthy()
    expect(screen.getAllByText('Leads')).toHaveLength(2)
  })

  it('says to tap a player as they go out, before anyone is scored', () => {
    renderApp('/round', started(4))
    expect(
      screen.getByText('Tap a player when they are out of the round to enter their hand · first to 200'),
    ).toBeTruthy()
  })

  it('scores players in any order, coming back to it after each save', async () => {
    const { user, router, storage } = renderApp('/round', started(4))
    await user.click(button('Cy, to enter, total 0'))
    expect(router.state.location.search).toBe('?player=cy')
    expect(headerLine()).toBe('Total 0 · round 1 · 0 of 4 scored')
    await user.click(button('7'))
    await user.click(button('Save'))
    expect(router.state.location.pathname).toBe('/round')
    expect(load(storage).game.current.cy).toEqual(hand('n7'))
    await user.click(button('Ana, to enter, total 0'))
    await user.click(button('Bust'))
    await user.click(button('Done'))
    expect(router.state.location.pathname).toBe('/round')
    expect(screen.getByText('2 of 4 scored · first to 200')).toBeTruthy()
  })

  it('closes the round on its last save', async () => {
    const { user, router, storage } = renderApp(
      '/round',
      started(3, [
        ['ana', hand('n3')],
        ['cy', hand('n9')],
      ]),
    )
    await user.click(button('Ben, to enter, total 0'))
    expect(headerLine()).toContain('2 of 3 scored, the last')
    await user.click(button('5'))
    await user.click(button('Save, finish round'))
    expect(router.state.location.pathname).toBe('/round-done')
    expect(screen.getByRole('heading', { name: 'Round 1 done' })).toBeTruthy()
    expect(load(storage).game.rounds).toHaveLength(1)
    await user.click(button('Start round 2'))
    expect(router.state.location.pathname).toBe('/round')
    expect(screen.getByRole('heading', { name: 'Round 2' })).toBeTruthy()
  })

  it('opens a scored player’s hand to change it, and comes back', async () => {
    const { user, router, storage } = renderApp('/round', started(3, [['ben', hand('n12', 'n4')]]))
    await user.click(button('Ben, +16 this round, total 16, leads'))
    expect(button('12').getAttribute('aria-pressed')).toBe('true')
    await user.click(button('6'))
    await user.click(button('Save changes'))
    expect(router.state.location.pathname).toBe('/round')
    expect(load(storage).game.current.ben).toEqual(hand('n4', 'n6', 'n12'))
  })

  it('keeps a hand’s unsaved keys when going back to the round and in again', async () => {
    const { user } = renderApp('/round', started(3))
    await user.click(button('Ben, to enter, total 0'))
    await user.click(button('9'))
    await user.click(button('Back to the round'))
    await user.click(button('Cy, to enter, total 0'))
    expect(button('9').getAttribute('aria-pressed')).toBe('false')
    await user.click(button('Back to the round'))
    await user.click(button('Ben, to enter, total 0'))
    expect(button('9').getAttribute('aria-pressed')).toBe('true')
  })

  it('comes back as it was after a reload mid-round', () => {
    const state = started(4, [
      ['dee', hand('n8')],
      ['ana', { cards: ['n2', 'n2'], bust: true }],
    ])
    renderApp('/round', state)
    expect(screen.getByText('2 of 4 scored · first to 200')).toBeTruthy()
    expect(button('Dee, +8 this round, total 8, leads')).toBeTruthy()
    expect(button('Ben, to enter, total 0')).toBeTruthy()
  })

  it('lets a finished round’s hands be changed from Round done', async () => {
    const { user, router, storage } = renderApp(
      '/round-done',
      started(2, [
        ['ana', hand('n3')],
        ['ben', hand('n5')],
      ]),
    )
    await user.click(button('Ana, +3 this round, total 3'))
    expect(router.state.location.search).toBe('?player=ana&round=1')
    await user.click(button('6'))
    await user.click(button('Save changes'))
    expect(load(storage).game.rounds[0]!.ana).toEqual(hand('n3', 'n6'))
  })

  it('fits 2 and 12 players, scrolling past about 8', () => {
    renderApp('/round', started(2))
    expect(within(screen.getByRole('list')).getAllByRole('button')).toHaveLength(2)
    cleanup()
    renderApp('/round', started(12))
    const rows = within(screen.getByRole('list')).getAllByRole('button')
    expect(rows).toHaveLength(12)
    for (const row of rows) expect(row.className).toContain('min-h-16')
  })
})

describe('Round done', () => {
  it('has Undo last: undoing the round’s last hand reopens the round', async () => {
    const { user, router, storage } = renderApp('/round', started(2, [['ana', hand('n3')]]))
    await user.click(button('Ben, to enter, total 0'))
    await user.click(button('5'))
    await user.click(button('Save, finish round'))
    expect(router.state.location.pathname).toBe('/round-done')
    await user.click(button('Undo last'))
    expect(router.state.location.pathname).toBe('/round')
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeTruthy()
    expect(load(storage).game.current).toEqual({ ana: hand('n3') })
  })

  it('stays when the undo is of a hand changed there', async () => {
    const { user, router, storage } = renderApp(
      '/round-done',
      started(2, [
        ['ana', hand('n3')],
        ['ben', hand('n5')],
      ]),
    )
    await user.click(button('Ana, +3 this round, total 3'))
    await user.click(button('6'))
    await user.click(button('Save changes'))
    await user.click(button('Undo last'))
    expect(router.state.location.pathname).toBe('/round-done')
    expect(load(storage).game.rounds[0]!.ana).toEqual(hand('n3'))
  })
})

describe('Bust the rest', () => {
  it('busts everyone still to score, after asking once, and closes the round', async () => {
    const { user, router, storage } = renderApp('/round', started(4, [['ben', hand('n10')]]))
    await user.click(button('Bust the rest'))
    const dialog = screen.getByRole('alertdialog', { name: 'Bust Ana, Cy and Dee?' })
    await user.click(within(dialog).getByRole('button', { name: 'Bust them' }))
    expect(router.state.location.pathname).toBe('/round-done')
    const round = load(storage).game.rounds[0]!
    expect(round.ana).toEqual({ cards: [], bust: true })
    expect(round.dee).toEqual({ cards: [], bust: true })
    expect(round.ben).toEqual(hand('n10'))
  })

  it('is one step for undo', async () => {
    const { user, storage } = renderApp('/round', started(3, [['ben', hand('n10')]]))
    await user.click(button('Bust the rest'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Bust them' }))
    await user.click(button('Start round 2'))
    // Undo on the next round's screen takes the whole of it back.
    await user.click(button('Undo last'))
    const game = load(storage).game
    expect(game.rounds).toHaveLength(0)
    expect(game.current).toEqual({ ben: hand('n10') })
  })

  it('goes to the result when it leaves someone on the target', async () => {
    const players = NAMES.slice(0, 3).map((name) => ({ id: name.toLowerCase(), name }))
    let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 50 })
    state = reducer(state, { type: 'saveHand', playerId: 'ben', hand: hand('n12', 'n11', 'n10', 'n9', 'plus8') })
    const { user, router } = renderApp('/round', state)
    await user.click(button('Bust the rest'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Bust them' }))
    expect(router.state.location.pathname).toBe('/game-over')
    expect(screen.getByRole('heading', { name: 'Ben wins with 50' })).toBeTruthy()
  })

  it('is offered from the start of the round as Bust everyone, naming everyone', async () => {
    const { user, router, storage } = renderApp('/round', started(3))
    expect(screen.queryByRole('button', { name: 'Bust the rest' })).toBeNull()
    await user.click(button('Bust everyone'))
    const dialog = screen.getByRole('alertdialog', { name: 'Bust Ana, Ben and Cy?' })
    await user.click(within(dialog).getByRole('button', { name: 'Bust them' }))
    expect(router.state.location.pathname).toBe('/round-done')
    const game = load(storage).game
    expect(game.rounds[0]).toEqual({
      ana: { cards: [], bust: true },
      ben: { cards: [], bust: true },
      cy: { cards: [], bust: true },
    })
    // Round done names no leader on 0.
    expect(screen.getByText('Nobody has a point yet')).toBeTruthy()
    expect(screen.queryByText(/share the lead/)).toBeNull()
    await user.click(button('Undo last'))
    expect(router.state.location.pathname).toBe('/round')
    expect(load(storage).game.rounds).toHaveLength(0)
    expect(load(storage).game.current).toEqual({})
  })

  it('names every player of a big table, as Bust the rest does', async () => {
    const { user } = renderApp('/round', started(12))
    await user.click(button('Bust everyone'))
    expect(
      screen.getByRole('alertdialog', {
        name: 'Bust Ana, Ben, Cy, Dee, Eve, Fay, Gus, Hal, Ida, Jon, Kim and Lou?',
      }),
    ).toBeTruthy()
  })

  it('turns to Bust the rest once someone is scored, and goes once nobody is left to score', () => {
    renderApp('/round', started(3, [['ben', hand('n10')]]))
    expect(screen.queryByRole('button', { name: 'Bust everyone' })).toBeNull()
    expect(button('Bust the rest')).toBeTruthy()
    cleanup()
    renderApp(
      '/round',
      started(3, [
        ['ben', hand('n10')],
        ['ana', hand('n2')],
      ]),
    )
    expect(button('Bust the rest')).toBeTruthy()
    cleanup()
    renderApp(
      '/round-done',
      started(2, [
        ['ben', hand('n10')],
        ['ana', hand('n2')],
      ]),
    )
    expect(screen.queryByRole('button', { name: /^Bust / })).toBeNull()
  })

  it('keeps to the quiet bust style, never the primary action', () => {
    renderApp('/round', started(3))
    const bust = button('Bust everyone').className.split(' ')
    // Outlined on the page's own background, as Bust the rest always was:
    // the filled button is the primary action's.
    expect(bust).toContain('bg-transparent')
    expect(bust).toContain('self-start')
    expect(bust).not.toContain('bg-text')
  })
})
