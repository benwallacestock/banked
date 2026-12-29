import { readFileSync } from 'node:fs'
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type AppState, type Hand, initialState, reducer } from '../game'
import { renderApp } from '../test/helpers'

afterEach(cleanup)

// Tests run from app/.
const css = readFileSync('src/index.css', 'utf8')

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
  { id: 'c', name: 'Cy' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })

// Round 2 of a game to 200: Ana leads; this round Ana has banked 12 and
// Ben busted; Cy is still to score.
function playing(): AppState {
  let s = reducer(initialState(), { type: 'begin', players, camera: false })
  s = reducer(s, { type: 'saveHand', playerId: 'a', hand: hand('n10', 'n9') })
  s = reducer(s, { type: 'saveHand', playerId: 'b', hand: hand('n4') })
  s = reducer(s, { type: 'saveHand', playerId: 'c', hand: hand('n2') })
  s = reducer(s, { type: 'saveHand', playerId: 'a', hand: hand('n12') })
  return reducer(s, { type: 'saveHand', playerId: 'b', hand: { cards: ['n3', 'n3'], bust: true } })
}

describe('green means banked', () => {
  it('marks saved hands on the round screen, but not a bust', () => {
    renderApp('/round', playing())
    const ana = screen.getByRole('button', { name: /^Ana, \+12 this round/ })
    expect(within(ana).getByText('+12').parentElement!.className).toContain('text-ok')
    expect(ana.querySelector('svg')).not.toBeNull()
    const ben = screen.getByRole('button', { name: /^Ben, bust/ })
    expect(within(ben).getByText('Bust').parentElement!.className).toContain('text-danger')
  })

  it('marks the leader on the round screen: their total green, and Leads by the name', () => {
    renderApp('/round', playing())
    const ana = screen.getByRole('button', { name: 'Ana, +12 this round, total 31, leads' })
    expect(within(ana).getByText('Leads').className).toContain('text-ok')
    expect(within(ana).getByText('31').className).toContain('text-ok')
    const ben = screen.getByRole('button', { name: 'Ben, bust, total 4' })
    expect(within(ben).queryByText('Leads')).toBeNull()
    expect(within(ben).getByText('4').className).not.toContain('text-ok')
  })

  it('shows the round’s banked scores in green on Round done', async () => {
    const done = reducer(playing(), { type: 'saveHand', playerId: 'c', hand: hand('n5') })
    renderApp('/round-done', done)
    const plus = await screen.findByText('+12')
    expect(plus.parentElement!.className).toContain('text-ok')
    expect(screen.getByText('Bust').parentElement!.className).toContain('text-danger')
  })

  it('draws the winner’s line and name in green on Game over', () => {
    let s = reducer(initialState(), { type: 'begin', players, camera: false, target: 30 })
    s = reducer(s, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
    s = reducer(s, { type: 'saveHand', playerId: 'b', hand: hand('n4') })
    s = reducer(s, { type: 'saveHand', playerId: 'c', hand: hand('n2') })
    renderApp('/game-over', s)
    const chart = screen.getByRole('img', { name: /^Running totals/ })
    expect(within(chart).getByText('Ana 33').getAttribute('style')).toContain('var(--color-ok)')
    // A one-round game: each line is its end marker, the winner's drawn last (on top).
    const marker = [...chart.querySelectorAll('path[style]')].at(-1)
    expect(marker?.getAttribute('style')).toContain('fill: var(--color-ok)')
    expect(within(chart).getByText('Ben 4').getAttribute('style')).not.toContain('var(--color-ok)')
  })

  it('rings focus in green, one ring everywhere', () => {
    expect(css).toMatch(/:focus-visible \{\s*outline: 2px solid var\(--color-ok\)/)
    // No control turns the ring off for itself.
    expect(css).not.toContain('outline: none')
  })
})
