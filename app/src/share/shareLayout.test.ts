import { describe, expect, it } from 'vitest'
import type { Highlight } from '../summary'
import { SHARE_BOTTOM, SHARE_INNER, shareLabelSize, shareLayout } from './shareImage'

// The header as drawn: the date line and an 84px title.
const HEADER = 52 + 88
const best: Highlight = {
  label: 'Biggest round',
  value: 'Roo, 64 in round 7',
  cards: ['n12', 'n11', 'n9', 'plus4', 'x2'],
}
const others: Highlight[] = [
  { label: 'Boldest bust', value: 'Ben, bust holding 41' },
  { label: 'Comeback', value: 'Roo was 48 behind after round 3' },
  { label: 'Longest lead', value: 'Roo, 5 rounds running' },
  { label: 'Lead changes', value: '3' },
  { label: 'Busts', value: '10 of 20 hands' },
]
const all = [best, ...others]

describe('the share image layout', () => {
  it('gives two players detailed rows, the best hand with its cards, and more highlights', () => {
    const l = shareLayout(2, all, HEADER)
    expect(l.rows).toMatchObject({ mode: 'detailed', columns: 2, count: 1 })
    expect(l.wide).toBe(true)
    expect(l.tiles[0]).toBe(best)
    expect(l.tiles.length).toBeGreaterThanOrEqual(3)
    expect(l.chartHeight).toBe(473)
    expect(l.bottom).toBeLessThanOrEqual(SHARE_BOTTOM)
  })

  it('fills the frame for a short game with little to say, sharing the space out', () => {
    const l = shareLayout(2, [best], HEADER)
    expect(l.tiles).toEqual([best])
    expect(l.gap).toBeGreaterThan(40)
    // Not stacked from the top with the bottom third empty.
    expect(l.bottom).toBeGreaterThan(SHARE_BOTTOM - 260)
    expect(l.bottom).toBeLessThanOrEqual(SHARE_BOTTOM)
  })

  it('keeps detailed rows, in two columns, for five and six players', () => {
    expect(shareLayout(6, all, HEADER).rows).toMatchObject({ mode: 'detailed', columns: 2, count: 3 })
    expect(shareLayout(4, all, HEADER).rows).toMatchObject({ mode: 'detailed', columns: 1, count: 4 })
  })

  it('gives twelve players the room, and drops the highlights that no longer fit', () => {
    const l = shareLayout(12, all, HEADER)
    expect(l.rows).toMatchObject({ mode: 'compact', columns: 2, count: 6 })
    expect(l.tiles.length).toBeLessThan(all.length)
    expect(l.chartHeight).toBeGreaterThanOrEqual(260)
    expect(l.bottom).toBeLessThanOrEqual(SHARE_BOTTOM)
  })

  it('shows no highlight block at all when nothing happened worth naming', () => {
    const l = shareLayout(3, [], HEADER)
    expect(l.tiles).toEqual([])
    expect(l.bottom).toBeLessThanOrEqual(SHARE_BOTTOM)
  })

  it('ends just above the lockup for any number of players, the spare height shared evenly', () => {
    for (let n = 2; n <= 12; n++)
      for (const notes of [all, [best], []]) {
        const l = shareLayout(n, notes, HEADER)
        expect(l.bottom).toBeLessThanOrEqual(SHARE_BOTTOM)
        // At most a pixel a gap is left over from the even share.
        expect(l.bottom).toBeGreaterThan(SHARE_BOTTOM - 4)
      }
  })
})

describe('a short game for four with a seven-number hand', () => {
  // The render of 19 December: 4 players, 3 rounds, the biggest round a
  // seven-number hand (2 8 0 1 3 4 5, 38). The summary named Seven numbers;
  // the layout left it out, the chart at its old 340 minimum taking the room.
  const notes: Highlight[] = [
    { label: 'Biggest round', value: 'Ben, 38 in round 1', cards: ['n2', 'n8', 'n0', 'n1', 'n3', 'n4', 'n5'] },
    { label: 'Boldest bust', value: 'Maya, bust holding 31' },
    { label: 'Seven numbers', value: 'Ben in round 1' },
    { label: 'Busts', value: '5 of 12 hands' },
  ]

  it('fits the seven numbers beside the boldest bust, under the best hand', () => {
    const l = shareLayout(4, notes, HEADER)
    expect(l.tiles.map((t) => t.label)).toEqual(['Biggest round', 'Boldest bust', 'Seven numbers'])
    expect(l.bottom).toBeLessThanOrEqual(SHARE_BOTTOM)
  })

  it('names every line at its end up to eight players, and keys the scores for twelve', () => {
    const fits = (players: number) =>
      shareLabelSize(players, SHARE_INNER, shareLayout(players, all, HEADER).chartHeight) !== null
    expect([2, 4, 6, 8].map(fits)).toEqual([true, true, true, true])
    expect(fits(12)).toBe(false)
    // Full size when there is room; smaller, not overlapping, when the chart is short.
    expect(shareLabelSize(3, SHARE_INNER, 473)!.size).toBeCloseTo((11 * SHARE_INNER) / 350)
    const eight = shareLabelSize(8, SHARE_INNER, 300)
    expect(eight === null || eight.gap * 7 <= 300).toBe(true)
  })
})
