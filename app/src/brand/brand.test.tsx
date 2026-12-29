import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { addSampleData } from '../sample'
import { renderApp } from '../test/helpers'
import { type Card, MARK, MARK_16, MARK_32, type MarkGeometry } from './mark'
import { displayLayout, lockupLayout } from './svg'
import { WORDMARK } from './wordmark'

afterEach(cleanup)

// The farthest any part of a card (with a margin round it) reaches from a point.
function reach(c: Card, margin: number, cx: number, cy: number): number {
  const [tl, tr, br, bl] = c.r
  const corners: [number, number, number][] = [
    [c.x + tl, c.y + tl, tl],
    [c.x + c.w - tr, c.y + tr, tr],
    [c.x + c.w - br, c.y + c.h - br, br],
    [c.x + bl, c.y + c.h - bl, bl],
  ]
  return Math.max(...corners.map(([x, y, r]) => Math.hypot(x - cx, y - cy) + r + margin))
}

const smallest = (g: MarkGeometry) =>
  Math.min(g.upper.counter.w, g.upper.counter.h, g.lower.counter.w, g.lower.counter.h) / g.grid

describe('the mark', () => {
  it('sits inside the maskable safe zone, gap and all', () => {
    expect(reach(MARK.lower.card, 0, 256, 256)).toBeLessThanOrEqual(204.8)
    expect(reach(MARK.upper.card, MARK.gap / 2, 256, 256)).toBeLessThanOrEqual(204.8)
  })

  it('keeps its counters open: at least 3px at 32, 2px at 16', () => {
    expect(smallest(MARK) * 32).toBeGreaterThanOrEqual(3)
    expect(smallest(MARK_32) * 32).toBeGreaterThanOrEqual(3)
    expect(smallest(MARK_16) * 16).toBeGreaterThanOrEqual(2)
    // The small marks sit on whole pixels.
    for (const g of [MARK_32, MARK_16])
      for (const c of [g.upper.card, g.upper.counter, g.lower.card, g.lower.counter])
        expect([c.x, c.y, c.w, c.h].every(Number.isInteger)).toBe(true)
  })

  it('draws the lower bowl a little wider and deeper, as a B', () => {
    expect(MARK.lower.card.w).toBeGreaterThan(MARK.upper.card.w)
    expect(MARK.lower.counter.w).toBeGreaterThan(MARK.upper.counter.w)
    expect(MARK.lower.card.x).toBe(MARK.upper.card.x)
  })

  it('has the word as outlines: the lockup the whole word, the display one the mark as its B', () => {
    expect(WORDMARK.letters.map((l) => l.char).join('')).toBe('Banked')
    expect(lockupLayout().letters).toHaveLength(6)
    expect(
      displayLayout()
        .letters.map((l) => l.char)
        .join(''),
    ).toBe('anked')
  })
})

describe('the logo in the app', () => {
  it('is Home’s title: the display lockup on a first launch, the lockup after', async () => {
    const { router } = renderApp('/history/players')
    await router.navigate('/')
    const first = await screen.findByRole('heading', { name: 'Banked' })
    expect(within(first).getByRole('img', { name: 'Banked' })).toBeTruthy()
    expect(screen.getByText('An unofficial score keeper for Flip 7')).toBeTruthy()
    const firstWidth = Number(within(first).getByRole('img').getAttribute('width'))
    cleanup()
    const view = renderApp('/history/players')
    addSampleData(view.storage)
    await view.router.navigate('/')
    const later = await screen.findByRole('heading', { name: 'Banked' })
    expect(within(later).getByRole('img', { name: 'Banked' })).toBeTruthy()
    expect(screen.queryByText('An unofficial score keeper for Flip 7')).toBeNull()
    expect(Number(within(later).getByRole('img').getAttribute('width'))).toBeLessThan(firstWidth)
  })

  it('has no logo options page any more', () => {
    const { router } = renderApp('/brand')
    expect(router.state.location.pathname).toBe('/brand')
    expect(screen.queryByRole('heading', { name: 'Logo options' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Logo options' })).toBeNull()
  })
})
