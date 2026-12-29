import { describe, expect, it } from 'vitest'
import {
  CHART,
  chartDescription,
  chartGeometry,
  FAINT,
  LABEL_GAP,
  LABEL_MAX,
  LABEL_MIN,
  LOOKS,
  labelColour,
  markerPath,
  placeLabels,
  roundTicks,
} from './chart'
import type { GameStats } from './stats'

function stats(totalsByRound: Record<string, number[]>): GameStats {
  const ids = Object.keys(totalsByRound)
  const ranked = ids
    .map((id) => ({ player: { id, name: id.toUpperCase() }, total: totalsByRound[id]!.at(-1)! }))
    .sort((a, b) => b.total - a.total)
  return {
    totalsByRound,
    ranked,
    biggest: undefined,
    boldest: undefined,
    busts: 0,
    hands: 0,
    leadChanges: 0,
    rounds: totalsByRound[ids[0]!]!.length,
    target: 200,
    sevens: [],
    comeback: undefined,
    longestLead: undefined,
    players: {},
  }
}

describe('the running-totals chart', () => {
  it('matches the artboard for the sample game', () => {
    const g = chartGeometry(
      stats({
        maya: [41, 41, 118, 184, 206],
        lena: [36, 76, 105, 163, 193],
        priya: [52, 71, 108, 131, 172],
        sam: [1, 2, 3, 4, 5],
      }),
    )
    expect(g.lines.map((l) => [l.name, l.look.colour, l.look.marker])).toEqual([
      ['MAYA', 'ok', 'circle'],
      ['LENA', 'text', 'square'],
      ['PRIYA', 'chart-sky', 'triangle'],
      ['SAM', 'chart-orange', 'diamond'],
    ])
    expect(g.lines[0]!.points).toEqual([
      [24, 121.7],
      [88, 121.7],
      [152, 68.6],
      [216, 23],
      [280, 7.9],
    ])
    expect(g.targetY).toBe(12)
    expect(g.rounds.map((r) => r.label)).toEqual(['R1', 'R2', 'R3', 'R4', 'R5'])
  })

  it('keeps a high total inside the frame and thins the round labels', () => {
    const long = Array.from({ length: 20 }, (_, i) => (i + 1) * 15)
    const g = chartGeometry(stats({ a: long, b: long.map((v) => v - 10) }))
    expect(Math.min(...g.lines[0]!.points.map(([, y]) => y))).toBe(6)
    expect(g.rounds.length).toBeLessThanOrEqual(11)
    expect(g.rounds.at(-1)!.label).toBe('R20')
  })

  it('places a one-round game in the middle', () => {
    const g = chartGeometry(stats({ a: [210], b: [5] }))
    expect(g.lines[0]!.points).toEqual([[152, 6]])
  })

  it('describes the finish of each line', () => {
    const g = chartGeometry(stats({ a: [210], b: [5] }))
    expect(chartDescription(g.lines)).toBe('Running totals by round: A finishes on 210, B finishes on 5')
  })
})

describe('the lines', () => {
  const field = (n: number, total = (p: number) => 100 + p * 7) => {
    const totals: Record<string, number[]> = {}
    for (let p = 0; p < n; p++) totals[`p${p}`] = [total(p) - 50, total(p)]
    return chartGeometry(stats(totals))
  }

  it('give each of eight players a look of their own, never told apart by colour alone', () => {
    const g = field(8)
    expect(g.lines).toHaveLength(8)
    expect(g.lines.map((l) => [l.look.colour, l.look.marker])).toEqual([
      ['ok', 'circle'],
      ['text', 'square'],
      ['chart-sky', 'triangle'],
      ['chart-orange', 'diamond'],
      ['chart-pink', 'circle'],
      ['chart-yellow', 'triangle'],
      ['chart-violet', 'square'],
      ['muted', 'diamond'],
    ])
    expect(new Set(g.lines.map((l) => l.look.colour)).size).toBe(8)
    expect(g.lines.every((l) => !l.look.faint && l.look.marker)).toBe(true)
    // Neighbouring places, and the colours that come closest, differ in marker.
    const marker = (colour: string) => g.lines.find((l) => l.look.colour === colour)!.look.marker
    expect(g.lines.slice(1).every((l, i) => l.look.marker !== g.lines[i]!.look.marker)).toBe(true)
    expect(marker('chart-sky')).not.toBe(marker('chart-violet'))
    expect(marker('chart-pink')).not.toBe(marker('muted'))
    // The winner is the brand green, the only line in it.
    expect(g.lines[0]!.look.colour).toBe('ok')
    expect(g.lines.filter((l) => l.look.colour === 'ok')).toHaveLength(1)
  })

  it('draw the ninth to twelfth faint, each still named at its end', () => {
    const g = field(12)
    expect(g.lines.slice(0, 8).map((l) => l.look)).toEqual(LOOKS)
    expect(g.lines.slice(8).every((l) => l.look === FAINT)).toBe(true)
    expect(g.lines.slice(8).map(labelColour)).toEqual(['muted', 'muted', 'muted', 'muted'])
    expect(g.legend).toBe(false)
  })

  it('give a shared win green to each winner, each keeping its own marker', () => {
    const g = chartGeometry(stats({ a: [100, 210], b: [120, 210], c: [50, 90] }))
    expect(g.lines.map((l) => [l.won, l.look.colour, l.look.marker])).toEqual([
      [true, 'ok', 'circle'],
      [true, 'ok', 'square'],
      [false, 'chart-sky', 'triangle'],
    ])
  })

  it('key the scores instead of naming line ends past twelve players', () => {
    expect(field(13).legend).toBe(true)
  })

  it('end in markers of one size: a circle, a square, a triangle and a diamond', () => {
    expect(markerPath('square', 10, 10, 2)).toBe('M8.2 8.2h3.6v3.6h-3.6Z')
    expect(markerPath('diamond', 10, 10, 2)).toBe('M10 7.5L12.5 10L10 12.5L7.5 10Z')
    expect(markerPath('circle', 10, 10, 2)).toMatch(/^M8 10a2 2/)
    expect(markerPath('triangle', 10, 10, 2)).toMatch(/^M10 7.6L/)
  })
})

describe('the labels at the right of the chart', () => {
  const apart = (ys: number[]) => ys.every((y, i) => ys.slice(i + 1).every((z) => Math.abs(y - z) >= LABEL_GAP - 0.05))
  const inside = (ys: number[]) => ys.every((y) => y >= LABEL_MIN && y <= LABEL_MAX)

  it('sit at their own lines when the lines end far apart: 208 against 3', () => {
    const g = chartGeometry(stats({ ben: [40, 90, 150, 208], roo: [0, 3, 3, 3] }))
    expect(g.labels.map((l) => l.y)).toEqual(g.lines.map((l) => l.points.at(-1)![1]))
    expect(g.labels.every((l) => !l.leader)).toBe(true)
    // Roo's label is at the bottom, by her line, not under Ben's at the top.
    expect(g.labels[1]!.y).toBeGreaterThan(140)
  })

  it('stack two lines tied at the end, the first ranked above, each still by the end', () => {
    const g = chartGeometry(stats({ a: [50, 120], b: [80, 120] }))
    const [a, b] = g.labels
    expect(b!.y - a!.y).toBeCloseTo(LABEL_GAP)
    expect((a!.y + b!.y) / 2).toBeCloseTo(a!.endY)
    expect(g.labels.every((l) => !l.leader)).toBe(true)
  })

  it('spread a cluster of four within a few points, in order, inside the chart', () => {
    const placed = placeLabels([60, 62, 63, 65])
    expect(apart(placed)).toBe(true)
    expect(inside(placed)).toBe(true)
    expect([...placed].sort((x, y) => x - y)).toEqual(placed)
    // Around the cluster's own middle.
    expect(placed.reduce((s, y) => s + y, 0) / 4).toBeCloseTo(62.5)
  })

  it('keep a player on 0 at the bottom, pushing the others up rather than below the chart', () => {
    expect(placeLabels([CHART.base])).toEqual([CHART.base])
    const placed = placeLabels([CHART.base - 2, CHART.base, CHART.base])
    expect(inside(placed)).toBe(true)
    expect(apart(placed)).toBe(true)
    expect(placed[2]).toBe(CHART.base)
  })

  it('keep near the top inside the chart too', () => {
    const placed = placeLabels([0, 1, 2])
    expect(placed[0]).toBe(LABEL_MIN)
    expect(apart(placed)).toBe(true)
  })

  it('label all twelve lines when they end together, none overlapping', () => {
    const totals: Record<string, number[]> = {}
    for (let p = 0; p < 12; p++) totals[`p${p}`] = [100 + p, 200 + p]
    const g = chartGeometry(stats(totals))
    expect(g.lines).toHaveLength(12)
    const ys = g.labels.map((l) => l.y)
    expect(apart(ys)).toBe(true)
    expect(inside(ys)).toBe(true)
    expect(g.lines.slice(0, 3).map((l) => l.name)).toEqual(['P11', 'P10', 'P9'])
  })
})

describe('the round labels', () => {
  it('always show the last round, never crowded by the regular one before it', () => {
    expect(roundTicks(10, 2)).toEqual([0, 2, 4, 6, 9])
    expect(roundTicks(20, 3)).toEqual([0, 3, 6, 9, 12, 15, 19])
    expect(roundTicks(5, 1)).toEqual([0, 1, 2, 3, 4])
    expect(roundTicks(1, 1)).toEqual([0])
    expect(roundTicks(3, 1)).toEqual([0, 1, 2])
  })
})
