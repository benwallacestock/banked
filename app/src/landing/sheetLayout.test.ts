import { describe, expect, it } from 'vitest'
import {
  DATE_ROW,
  FOOT,
  GAME_GAP,
  GAP,
  HEAD,
  LABEL_ROW,
  MAX_PLAYERS,
  MIN_COLUMN,
  MIN_PLAYERS,
  MIN_ROUNDS,
  MIN_ROW,
  NAME_ROW,
  ROUND_COLUMN,
  sheetLayout,
} from './sheetLayout'

const ALL = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i)

describe('sheetLayout', () => {
  it('picks these layouts', () => {
    const table = ALL.map((p) => {
      const l = sheetLayout(p)
      return `${p} ${l.orientation} ${l.across}x${l.down} ${l.rounds} rounds, ${l.column.toFixed(1)} by ${l.row.toFixed(1)}mm`
    })
    expect(table).toEqual([
      '2 landscape 4x1 15 rounds, 12.8 by 9.6mm',
      '3 landscape 3x1 15 rounds, 12.2 by 9.6mm',
      '4 landscape 2x1 15 rounds, 14.7 by 9.6mm',
      '5 landscape 2x1 15 rounds, 11.8 by 9.6mm',
      '6 portrait 1x1 15 rounds, 15.1 by 12.0mm',
      '7 portrait 1x1 15 rounds, 12.9 by 12.0mm',
      '8 landscape 1x1 15 rounds, 15.6 by 9.6mm',
      '9 landscape 1x1 15 rounds, 13.9 by 9.6mm',
      '10 landscape 1x1 15 rounds, 12.5 by 9.6mm',
      '11 landscape 1x1 15 rounds, 11.4 by 9.6mm',
      '12 landscape 1x1 15 rounds, 10.4 by 9.6mm',
    ])
  })

  it.each(ALL)('keeps %i players writable, on the page', (players) => {
    const l = sheetLayout(players)
    expect(l.players).toBe(players)
    expect(l.games).toBe(l.across * l.down)
    expect(l.column).toBeGreaterThanOrEqual(MIN_COLUMN)
    expect(l.row).toBeGreaterThanOrEqual(MIN_ROW)
    expect(l.rounds).toBeGreaterThanOrEqual(MIN_ROUNDS)
    const gameWidth = ROUND_COLUMN + 2 * players * l.column
    expect(l.across * gameWidth + (l.across - 1) * GAME_GAP).toBeLessThanOrEqual(l.width + 1e-9)
    const gameHeight = DATE_ROW + NAME_ROW + LABEL_ROW + l.rounds * l.row
    const used = HEAD + FOOT + 2 * GAP + l.down * gameHeight + (l.down - 1) * GAME_GAP
    expect(used).toBeLessThanOrEqual(l.height + 1e-9)
  })

  it('gives four players two games on a page, and eight one game in landscape', () => {
    expect(sheetLayout(4)).toMatchObject({ games: 2, orientation: 'landscape' })
    expect(sheetLayout(8)).toMatchObject({ games: 1, orientation: 'landscape' })
  })

  it('keeps the player count in range', () => {
    expect(sheetLayout(1).players).toBe(MIN_PLAYERS)
    expect(sheetLayout(40).players).toBe(MAX_PLAYERS)
  })
})
