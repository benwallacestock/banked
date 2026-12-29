import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import { BADGE_HEIGHT, badgeWidth, markKind, marksFor, markText, spread } from './marks'
import type { Track } from './tracks'

function track(id: number, cls: CardName, x: number, y: number): Track {
  return {
    id,
    cls,
    box: { x1: x - 30, y1: y - 45, x2: x + 30, y2: y + 45 },
    x,
    y,
    w: 60,
    score: 0.9,
    votes: { [cls]: 0.9 },
    on: true,
    unsure: false,
    misses: 0,
    streak: 0,
    doubt: 0,
    since: 0,
    read: cls,
    clsSince: Number.NEGATIVE_INFINITY,
    wavering: false,
  }
}

describe('card marks', () => {
  it('maps each card to its state', () => {
    expect(markKind('hand', 'n10', false)).toBe('settled')
    expect(markKind('hand', 'plus8', true)).toBe('checking')
    expect(markKind('hand', 'freeze', false)).toBe('action')
    // An action card still settling is checked like any other.
    expect(markKind('hand', 'freeze', true)).toBe('checking')
    expect(markKind('hidden', 'x2', false)).toBe('hidden')
    expect(markKind('left', 'n10', false)).toBe('left')
  })

  it('writes the value, a short word for actions, a ? when hidden, nothing when left out', () => {
    expect(markText('settled', 'n10')).toBe('10')
    expect(markText('checking', 'plus8')).toBe('+8')
    expect(markText('settled', 'x2')).toBe('×2')
    expect(markText('action', 'second_chance')).toBe('2nd')
    expect(markText('action', 'flip_three')).toBe('Flip 3')
    expect(markText('hidden', 'x2')).toBe('×2?')
    expect(markText('left', 'n10')).toBe('')
  })

  it('reads the hand, hidden and left-out tracks, and shows a frozen hand as locked', () => {
    const reading = {
      hand: [track(1, 'n10', 100, 100), track(2, 'plus8', 100, 200), track(3, 'freeze', 200, 100)],
      hidden: [track(4, 'x2', 200, 200)],
      left: [track(5, 'n3', 300, 300)],
    }
    const settling = (t: Track) => t.cls === 'plus8'
    const live = marksFor(reading, (t) => t, settling, false, 0.5)
    expect(live.map((m) => [m.id, m.kind, m.text])).toEqual([
      [5, 'left', ''],
      [4, 'hidden', '×2?'],
      [1, 'settled', '10'],
      [2, 'checking', '+8'],
      [3, 'action', 'Freeze'],
    ])
    // In CSS pixels.
    expect(live[2]).toMatchObject({ x: 50, y: 50, w: 30, h: 45 })
    const locked = marksFor(reading, (t) => t, settling, true, 0.5)
    expect(locked.find((m) => m.id === 2)?.kind).toBe('settled')
  })

  it('draws each mark at the eased position of its track', () => {
    const t = track(1, 'n10', 100, 100)
    const eased = { ...t, x: 110, y: 90 }
    const [m] = marksFor(
      { hand: [t], hidden: [], left: [] },
      () => eased,
      () => false,
      false,
      1,
    )
    expect(m).toMatchObject({ x: 110, y: 90 })
  })

  it('moves two overlapping badges apart along the line between them, just enough', () => {
    const size = () => ({ w: 30, h: BADGE_HEIGHT })
    // One 8px below and 6px right of the other.
    const [a, b] = spread(
      [
        { id: 1, x: 100, y: 100 },
        { id: 2, x: 106, y: 108 },
      ],
      size,
    )
    // Clear vertically by the 2px gap, and no further.
    expect(b!.y - a!.y).toBeCloseTo(BADGE_HEIGHT + 2)
    // Along the line: the sideways shift keeps the 6:8 slope.
    expect((b!.x - a!.x) / (b!.y - a!.y)).toBeCloseTo(6 / 8)
    // Each moved half.
    expect(100 - a!.y).toBeCloseTo(b!.y - 108)
  })

  it('never moves a badge more than half its size from its card', () => {
    const size = () => ({ w: 30, h: BADGE_HEIGHT })
    // A tight column: centres 8px apart.
    const at = [
      { id: 2, x: 100, y: 108 },
      { id: 1, x: 100, y: 100 },
      { id: 3, x: 100, y: 116 },
    ]
    const out = spread(at, size)
    for (const m of out) {
      const home = at.find((h) => h.id === m.id)!
      expect(Math.abs(m.y - home.y)).toBeLessThanOrEqual(BADGE_HEIGHT / 2 + 0.01)
      expect(Math.abs(m.x - home.x)).toBeLessThanOrEqual(15.01)
    }
    // In order, and further apart than they were.
    expect(out.map((m) => m.id)).toEqual([1, 2, 3])
    expect(out[0]!.y).toBeLessThan(100)
    expect(out[2]!.y).toBeGreaterThan(116)
  })

  it('parts badges on one centre vertically, and leaves badges already apart alone', () => {
    const size = () => ({ w: 30, h: BADGE_HEIGHT })
    const [a, b] = spread(
      [
        { id: 1, x: 50, y: 50 },
        { id: 2, x: 50, y: 50 },
      ],
      size,
    )
    expect(a!.x).toBe(50)
    expect(a!.y).toBeLessThan(b!.y)
    expect(
      spread(
        [
          { id: 1, x: 0, y: 0 },
          { id: 2, x: 0, y: 40 },
        ],
        size,
      ).map((m) => m.y),
    ).toEqual([0, 40])
  })

  it('sizes a badge for its text and tick', () => {
    const measure = (s: string) => s.length * 7
    expect(badgeWidth({ kind: 'settled', text: '10' }, measure)).toBeGreaterThan(
      badgeWidth({ kind: 'checking', text: '10' }, measure),
    )
  })
})
