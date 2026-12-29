import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import type { Detection } from './detect'
import {
  boxGap,
  describeRepeats,
  edgeDoubts,
  GROUP_GAP,
  handDetections,
  handResult,
  hiddenBlocker,
  hiddenCards,
  impossibleRepeats,
  LOCK_DOUBT_MS,
  LOCK_HOLD_MS,
  type LockTrack,
  lockBlockers,
  lockHold,
  mainGroup,
  repeatedNumbers,
  stableHand,
  stepLock,
} from './hand'

function det(cls: CardName, score = 0.9, box = { x1: 100, y1: 100, x2: 150, y2: 170 }): Detection {
  return { cls, score, box }
}

const FRAME = { w: 640, h: 384, edgeMargin: 4 }

describe('handDetections', () => {
  it('keeps cards at or over the threshold, one per class, in class order, without the back', () => {
    const hand = handDetections(
      [det('x2', 0.8), det('n7', 0.5), det('n3', 0.49), det('back', 0.99), det('n7', 0.7)],
      0.5,
    )
    expect(hand.map((d) => [d.cls, d.score])).toEqual([
      ['n7', 0.7],
      ['x2', 0.8],
    ])
  })
})

describe('handDetections with two boxes of a class', () => {
  // Cards 50 wide and 70 tall along a row.
  const at = (cls: CardName, x: number, score = 0.9, w = 50, h = 70) =>
    det(cls, score, { x1: x, y1: 100, x2: x + w, y2: 100 + h })

  it('keeps two clearly separate number cards of a class: a bust', () => {
    const hand = handDetections([at('n4', 0), at('n5', 60), at('n7', 120), at('n10', 180), at('n5', 240, 0.8)], 0.5)
    expect(hand.map((d) => d.cls)).toEqual(['n4', 'n5', 'n5', 'n7', 'n10'])
  })

  it('keeps one when the second only just reaches the threshold below it', () => {
    expect(handDetections([at('n5', 0), at('n5', 200, 0.45)], 0.5)).toHaveLength(1)
  })

  it('takes a box whose centre is under 0.4 card widths away as the same card', () => {
    expect(handDetections([at('n5', 0), at('n5', 15)], 0.5)).toHaveLength(1)
    // Half a card along: two cards, one lying over the other.
    expect(handDetections([at('n5', 0), at('n5', 25)], 0.5)).toHaveLength(2)
  })

  it('takes a small box almost wholly inside a card as that card', () => {
    expect(handDetections([at('n5', 0), at('n5', 25, 0.8, 20, 30)], 0.5)).toHaveLength(1)
  })

  it('keeps a partly hidden second card, however small its box', () => {
    expect(handDetections([at('n5', 0), at('n5', 200, 0.8, 30, 40)], 0.5)).toHaveLength(2)
  })

  it('wants both boxes at 0.6 or more for a second card', () => {
    expect(handDetections([at('n5', 0), at('n5', 200, 0.59)], 0.5)).toHaveLength(1)
    expect(handDetections([at('n5', 0), at('n5', 200, 0.6)], 0.5)).toHaveLength(2)
  })

  // The phone's two 10s, one lying over the lower part of the other (boxes as
  // captured at 17:31:56 and 17:32:11, in frame pixels).
  it.each([
    ['17:31:56', { x1: 225, y1: 447, x2: 619, y2: 836 }, 0.94, { x1: 422, y1: 701, x2: 667, y2: 976 }, 0.91],
    ['17:32:11', { x1: 470, y1: 435, x2: 821, y2: 778 }, 0.93, { x1: 437, y1: 630, x2: 761, y2: 902 }, 0.88],
  ])('keeps both stacked 10s of %s: a bust', (_, a, sa, b, sb) => {
    const hand = handDetections(
      [det('n10', sa, a), det('n10', sb, b), det('n9', 0.96, { x1: 611, y1: 717, x2: 992, y2: 1095 })],
      0.5,
    )
    expect(hand.map((d) => d.cls)).toEqual(['n9', 'n10', 'n10'])
    expect(
      handResult(
        hand.map((d) => d.cls),
        null,
      ).bust,
    ).toBe(true)
  })

  it('drops a second box that a stronger card of another class covers (a misread)', () => {
    expect(handDetections([at('n5', 0), at('n6', 200, 0.95), at('n5', 202, 0.7)], 0.5).map((d) => d.cls)).toEqual([
      'n5',
      'n6',
    ])
  })

  it('keeps one plus card or x2, and both of an action card', () => {
    expect(
      handDetections([at('plus4', 0), at('plus4', 200, 0.8), at('x2', 400), at('x2', 600)], 0.5).map((d) => d.cls),
    ).toEqual(['plus4', 'x2'])
    expect(handDetections([at('freeze', 0), at('freeze', 200, 0.8)], 0.5)).toHaveLength(2)
  })
})

describe('busts', () => {
  it('names the repeated numbers', () => {
    expect(repeatedNumbers(['n4', 'n5', 'n7', 'n5', 'freeze', 'freeze'])).toEqual([{ value: 5, count: 2 }])
    expect(describeRepeats(repeatedNumbers(['n5', 'n5', 'n7', 'n7', 'n7']))).toBe('two 5s and three 7s')
  })

  it('reads two 5s as a bust scoring 0, which the player can overrule', () => {
    const cards = ['n4', 'n5', 'n5', 'n7', 'n10'] as const
    expect(handResult(cards, null)).toMatchObject({ bust: true, line: 'Bust: two 5s', score: { score: 0, bust: true } })
    // Taking out the misread 5 gives the score.
    expect(handResult(['n4', 'n5', 'n7', 'n10'], null)).toMatchObject({
      bust: false,
      line: '10 + 7 + 5 + 4 = 26',
      score: { score: 26 },
    })
    // Marking a hand bust that the scan read as clean.
    expect(handResult(['n4', 'n5'], true)).toMatchObject({ bust: true, line: 'Bust', score: { score: 0 } })
    // A repeat left in is a bust whatever the mark says.
    expect(handResult(cards, false).score).toMatchObject({ score: 0, bust: true })
  })
})

describe('lockBlockers', () => {
  it('allows a possible hand of confident cards clear of the edge', () => {
    expect(lockBlockers([det('n1'), det('n12'), det('plus4'), det('freeze')], 0.5, FRAME)).toEqual([])
  })

  it('needs at least one card', () => {
    expect(lockBlockers([], 0.5, FRAME)).toEqual(['No cards'])
  })

  it('refuses cards under the threshold', () => {
    expect(lockBlockers([det('n2', 0.4)], 0.5, FRAME)).toEqual(['Unsure of 2'])
  })

  it('refuses a card touching the edge', () => {
    expect(lockBlockers([det('n2'), det('n9', 0.9, { x1: 600, y1: 10, x2: 638, y2: 80 })], 0.5, FRAME)).toEqual([
      'At the edge: 9',
    ])
  })

  it('lets a bust lock: two of a number is a coherent reading', () => {
    expect(lockBlockers([det('n5'), det('n5', 0.8, { x1: 300, y1: 100, x2: 350, y2: 170 })], 0.5, FRAME)).toEqual([])
  })

  it('refuses a hand the rules do not allow', () => {
    const eight = (['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'] as const).map((c) => det(c))
    expect(lockBlockers(eight, 0.5, FRAME)).toEqual(['More than seven number cards: the round ends at seven.'])
  })
})

describe('stepLock', () => {
  const hand = [det('n4'), det('n9')]

  function run(frames: { t: number; cards?: Detection[]; ok?: boolean }[]) {
    let track: LockTrack | null = null
    return frames.map(({ t, cards = hand, ok = true }) => {
      const step = stepLock(track, cards, ok, t)
      track = step.track
      return step.locked
    })
  }

  it('locks once the same cards have held for half a second, four results at 8 a second', () => {
    expect(LOCK_HOLD_MS).toBe(500)
    expect(run([{ t: 0 }, { t: 125 }, { t: 250 }, { t: 375 }, { t: 500 }])).toEqual([false, false, false, false, true])
  })

  it('counts time, not results, so a slow phone waits no longer', () => {
    // Three results a second.
    expect(run([{ t: 0 }, { t: 333 }, { t: 667 }])).toEqual([false, false, true])
  })

  it('holds a possible bust, or a reading with a card waved on, for a second', () => {
    expect(lockHold(['n4', 'n9'], false)).toBe(LOCK_HOLD_MS)
    expect(lockHold(['n4', 'n4', 'n9'], false)).toBe(LOCK_DOUBT_MS)
    expect(lockHold(['n4', 'n9'], true)).toBe(LOCK_DOUBT_MS)
    let track: LockTrack | null = null
    const locked = [0, 250, 500, 750, 1000].map((t) => {
      const step = stepLock(track, [det('n4'), det('n4')], true, t, LOCK_DOUBT_MS)
      track = step.track
      return step.locked
    })
    expect(locked).toEqual([false, false, false, false, true])
  })

  it('starts again when the cards change', () => {
    expect(
      run([
        { t: 0 },
        { t: 400 },
        { t: 450, cards: [det('n4')] },
        { t: 700, cards: [det('n4')] },
        { t: 950, cards: [det('n4')] },
      ]),
    ).toEqual([false, false, false, false, true])
  })

  it('starts again after a frame that may not lock', () => {
    expect(run([{ t: 0 }, { t: 400 }, { t: 450, ok: false }, { t: 600 }, { t: 900 }, { t: 1100 }])).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ])
  })

  it('needs two results, not just the time', () => {
    expect(run([{ t: 0 }])).toEqual([false])
    expect(run([{ t: 0 }, { t: 2000 }])).toEqual([false, true])
  })

  it('reports progress towards the lock', () => {
    const first = stepLock(null, hand, true, 0)
    expect(stepLock(first.track, hand, true, LOCK_HOLD_MS / 4).progress).toBeCloseTo(0.25)
  })
})

describe('the main group', () => {
  // Cards 60 wide and 90 tall, at (x, y) top left.
  const card = (cls: CardName, x: number, y: number, score = 0.9) =>
    det(cls, score, { x1: x, y1: y, x2: x + 60, y2: y + 90 })
  const centre = { x: 300, y: 300 }
  const names = (cards: Detection[]) => cards.map((c) => c.cls)

  it('measures the gap between boxes, 0 when they touch or overlap', () => {
    const a = { x1: 0, y1: 0, x2: 10, y2: 10 }
    expect(boxGap(a, { x1: 5, y1: 5, x2: 20, y2: 20 })).toBe(0)
    expect(boxGap(a, { x1: 13, y1: 0, x2: 20, y2: 10 })).toBe(3)
    expect(boxGap(a, { x1: 13, y1: 14, x2: 20, y2: 20 })).toBe(5)
  })

  it('leaves out a draw pile apart from the hand', () => {
    // An overlapped hand around the centre, a pile two card widths below it.
    const hand = [card('n4', 220, 250), card('n5', 260, 260), card('n6', 300, 255), card('n7', 340, 250)]
    const pile = [card('n5', 260, 340 + 2 * 60), card('n10', 270, 350 + 2 * 60)]
    const { kept, left } = mainGroup([...hand, ...pile], centre)
    expect(names(kept)).toEqual(['n4', 'n5', 'n6', 'n7'])
    expect(names(left)).toEqual(['n5', 'n10'])
  })

  it('keeps a spread row with gaps under a card width as one group', () => {
    const row = ['n1', 'n2', 'n3', 'n4', 'n5'].map((c, i) => card(c as CardName, 100 + i * (60 + 50), 255))
    expect(mainGroup(row, centre).left).toEqual([])
  })

  // A column of cards, each overlapping the one above (60 wide, 90 tall, 60 apart).
  const column = (classes: CardName[], x = 270, top = 100) => classes.map((c, i) => card(c, x, top + i * 60))

  it('leaves out a card more than half a card from a tight hand', () => {
    const hand = column(['n1', 'n2', 'n3', 'n4'])
    expect(names(mainGroup([...hand, card('n9', 330 + 60 * GROUP_GAP + 6, 200)], centre).left)).toEqual(['n9'])
    expect(names(mainGroup([...hand, card('n9', 330 + 60 * GROUP_GAP - 6, 200)], centre).left)).toEqual([])
  })

  it('keeps a spread row with even gaps of 0.8 card together, scaling with its spacing', () => {
    const row = ['n1', 'n2', 'n3', 'n4', 'n5'].map((c, i) => card(c as CardName, 20 + i * (60 + 48), 255))
    expect(mainGroup(row, centre).left).toEqual([])
  })

  it('asks a card cut by the edge of the picture for a closer link', () => {
    const frame = { w: 600, h: 600, edgeMargin: 2 }
    const hand = column(['n1', 'n2', 'n3', 'n4'], 270, 200)
    // 0.45 of a card away: in from the middle of the table, out at the edge.
    expect(mainGroup([...hand, card('n9', 330 + 27, 250)], centre, { frame }).left).toEqual([])
    expect(
      names(
        mainGroup(
          [...hand, card('n9', 540, 250)].map((c, i) => (i === 4 ? { ...c, box: { ...c.box, x1: 357, x2: 600 } } : c)),
          centre,
          { frame },
        ).left,
      ),
    ).toEqual(['n9'])
    // The top card of a column cut by the top edge, 0.31 of a card above the next (as at 18:07:33).
    const top = { ...card('n8', 270, 0), box: { x1: 270, y1: 0, x2: 330, y2: 81 } }
    expect(mainGroup([top, ...column(['n1', 'n2', 'n3'], 270, 100)], centre, { frame }).left).toEqual([])
  })

  it('keeps a card that was in the hand until it is well apart, so shake does not flip it', () => {
    const hand = column(['n1', 'n2', 'n3', 'n4'])
    const near = card('n9', 330 + 36, 200) // 0.6 of a card
    expect(names(mainGroup([...hand, near], centre).left)).toEqual(['n9'])
    expect(mainGroup([...hand, near], centre, { member: () => true }).left).toEqual([])
    const far = card('n9', 330 + 42, 200) // 0.7: past 0.5 × 1.3
    expect(names(mainGroup([...hand, far], centre, { member: () => true }).left)).toEqual(['n9'])
  })

  it('takes the largest group, the one nearer the centre if two are as large', () => {
    const near = [card('n1', 280, 260)]
    const far = [card('n2', 20, 20), card('n3', 60, 20), card('n4', 100, 20)]
    expect(names(mainGroup([...far, ...near], centre).kept)).toEqual(['n2', 'n3', 'n4'])
    const nearer = [card('n1', 200, 255), card('n2', 240, 255)]
    const further = [card('n3', 480, 255), card('n4', 520, 255)]
    expect(names(mainGroup([...further, ...nearer], centre).kept)).toEqual(['n1', 'n2'])
  })

  it('reads the hand from counted cards: the group, then the hand rules', () => {
    // As in the phone's captures: the real x2, and a weaker x2 read on the +2.
    const hand = [
      card('n4', 220, 250),
      card('n5', 260, 260),
      card('n7', 300, 255),
      card('plus2', 340, 250),
      card('x2', 400, 250),
      card('x2', 342, 252, 0.6),
    ]
    const pile = [card('n5', 260, 480), card('n10', 270, 490)]
    const read = stableHand([...hand, ...pile, card('back', 500, 500)], { w: 600, h: 600 })
    // The pile's 5 and 10 are left out, so no bust; the x2 on the +2 is a misread.
    expect(names(read.hand)).toEqual(['n4', 'n5', 'n7', 'plus2', 'x2'])
    expect(names(read.left)).toEqual(['n5', 'n10'])
  })
})

describe('a second copy of a number apart from the hand', () => {
  const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 })
  // The model's input is 640 wide for 1800 of the region: 4 input pixels are 11 here.
  const region = { w: 1080, h: 1800, edgeMargin: 11 }
  const names = (cards: Detection[]) => cards.map((c) => c.cls)

  // 18:08:27: a column 8 +2 9 5 4 10 with the x2 beside it, and another 10
  // lying at the left edge 0.73 of a card from the hand.
  const hand = [
    det('n4', 0.93, box(508, 808, 830, 1077)),
    det('n5', 0.94, box(470, 707, 777, 925)),
    det('n8', 0.95, box(279, 154, 601, 419)),
    det('n9', 0.94, box(385, 543, 708, 828)),
    det('n10', 0.96, box(578, 966, 885, 1208)),
    det('plus2', 0.9, box(387, 338, 711, 603)),
    det('x2', 0.87, box(690, 406, 993, 736)),
  ]
  const stray = det('n10', 0.97, box(1, 1117, 320, 1383))

  it('leaves out the 10 at the edge, wherever the shake put it (0.73 to 1.03 of a card away), and nearer', () => {
    // 0, 40 and 80 pixels nearer: 0.73, 0.58 and 0.43 of a card away.
    for (const dx of [0, 40, 80]) {
      const moved = { ...stray, box: { ...stray.box, x2: stray.box.x2 + dx } }
      const read = stableHand([...hand, moved], region)
      expect(names(read.hand)).toEqual(['n4', 'n5', 'n8', 'n9', 'n10', 'plus2', 'x2'])
      expect(read.left).toEqual([moved])
      expect(handResult(names(read.hand), null).bust).toBe(false)
      // Not dropped silently: the screen names the copy and offers to count it.
      expect(read.apartCopies).toEqual([moved])
    }
  })

  it('counts a second copy the ordinary group takes in: a bust', () => {
    // The same 10 off the edge, 0.45 of a card from the hand, within the group's half a card.
    const near = det('n10', 0.97, box(110, 1117, 430, 1383))
    const read = stableHand([...hand, near], region)
    expect(names(read.hand)).toEqual(['n4', 'n5', 'n8', 'n9', 'n10', 'n10', 'plus2', 'x2'])
    expect(handResult(names(read.hand), null).bust).toBe(true)
    expect(read.apartCopies).toEqual([])
  })

  // 22:13:21 on 18 December: +2, 6 and a second 6 set 0.49 of a card below
  // in a column, all read at 0.96 or better (in the region's pixels: the
  // region starts 60 down the frame). It locked as +8.
  const column = [
    det('plus2', 0.97, box(383, 247, 829, 630)),
    det('n6', 0.97, box(451, 633, 876, 968)),
    det('n6', 0.98, box(396, 1133, 831, 1467)),
  ]

  it('locks the column of 22:13:21 as the bust it was', () => {
    const read = stableHand(column, region)
    expect(names(read.hand)).toEqual(['n6', 'n6', 'plus2'])
    expect(handResult(names(read.hand), null)).toMatchObject({ bust: true, line: 'Bust: two 6s' })
  })

  it('lets a Second chance in the hand cover that 6 instead', () => {
    const read = stableHand([...column, det('second_chance', 0.95, box(840, 640, 1060, 960))], region)
    expect(names(read.hand)).toEqual(['n6', 'n6', 'plus2', 'second_chance'])
    expect(handResult(names(read.hand), null)).toMatchObject({ bust: false, score: { score: 8, covered: [6] } })
  })

  it('leaves out a second 6 beyond the group, but names it', () => {
    // 0.7 of a card below: apart, as any card there would be.
    const far = det('n6', 0.98, box(396, 1203, 831, 1537))
    const read = stableHand([...column.slice(0, 2), far], region)
    expect(names(read.hand)).toEqual(['n6', 'plus2'])
    expect(handResult(names(read.hand), null).bust).toBe(false)
    expect(read.apartCopies).toEqual([far])
  })

  it('names only copies of numbers in the hand, not other strays', () => {
    const stray9 = det('n9', 0.98, box(396, 1203, 831, 1537))
    expect(stableHand([...column.slice(0, 2), stray9], region).apartCopies).toEqual([])
  })

  it('keeps a copy touching the hand at the edge, and holds the lock until the player steps back', () => {
    const touching = det('n10', 0.97, box(1, 1010, 520, 1250))
    const read = stableHand([...hand, touching], region)
    expect(handResult(names(read.hand), null).bust).toBe(true)
    expect(lockBlockers(read.hand, 0.5, region)).toContain('At the edge: 10')
  })

  it('still calls the bust of 18:07:22, both 10s in the column', () => {
    const bust = [
      det('n4', 0.94, box(452, 1128, 796, 1368)),
      det('n5', 0.93, box(455, 940, 821, 1184)),
      det('n8', 0.96, box(389, 48, 764, 345)),
      det('n9', 0.93, box(442, 819, 785, 1065)),
      det('n10', 0.95, box(431, 1288, 794, 1587)),
      det('n10', 0.94, box(421, 670, 770, 926)),
      det('plus2', 0.91, box(452, 301, 797, 498)),
      det('x2', 0.95, box(451, 478, 783, 688)),
    ]
    const read = stableHand(bust, region)
    expect(names(read.hand)).toEqual(['n4', 'n5', 'n8', 'n9', 'n10', 'n10', 'plus2', 'x2'])
    expect(handResult(names(read.hand), null).bust).toBe(true)
  })

  it('keeps a bust in a spread row, whose gaps are the hand spacing', () => {
    const row = (['n1', 'n5', 'n3', 'n5'] as CardName[]).map((c, i) =>
      det(c, 0.9, box(100 + i * 84, 400, 160 + i * 84, 490)),
    )
    expect(handResult(names(stableHand(row, region).hand), null).bust).toBe(true)
  })
})

describe('the lock on a steady hand with a stray coming and going', () => {
  it('locks after half a second however the stray and a faint box change', () => {
    const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 })
    const region = { w: 1080, h: 1800, edgeMargin: 11 }
    const hand = [
      det('n4', 0.93, box(508, 808, 830, 1077)),
      det('n5', 0.94, box(470, 707, 777, 925)),
      det('n10', 0.96, box(578, 966, 885, 1208)),
    ]
    const stray = (dx: number) => det('n10', 0.97, box(1, 1117, 320 + dx, 1383))
    let track: LockTrack | null = null
    const locked: boolean[] = []
    for (let i = 0; i < 6; i++) {
      // The stray at the edge moves with the shake, and is sometimes not seen.
      const seen = i % 2 === 0 ? [...hand, stray(i * 20)] : hand
      const { hand: read } = stableHand(seen, region)
      const step = stepLock(
        track,
        read,
        lockBlockers(read, 0, region).length === 0,
        i * 125,
        lockHold(
          read.map((d) => d.cls),
          false,
        ),
      )
      track = step.track
      locked.push(step.locked)
    }
    expect(locked).toEqual([false, false, false, false, true, true])
  })
})

describe('readings that cannot be right', () => {
  const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 })

  it('holds the lock on two cards in different places read as one +2 (18:08:30: the x2 read as +2)', () => {
    const cards = [
      det('n8', 0.96, box(272, 298, 601, 556)),
      det('plus2', 0.93, box(365, 502, 680, 748)),
      det('plus2', 0.86, box(654, 601, 974, 938)),
    ]
    expect(impossibleRepeats(cards)).toEqual(['Two cards read as +2'])
    // Two numbers may repeat (a bust), and one card read twice on one spot is one card.
    expect(impossibleRepeats([det('n5', 0.9, box(0, 0, 60, 90)), det('n5', 0.9, box(200, 0, 260, 90))])).toEqual([])
    expect(impossibleRepeats([det('x2', 0.9, box(0, 0, 60, 90)), det('x2', 0.7, box(5, 3, 64, 92))])).toEqual([])
  })

  it('holds a reading longer when a faint card cut by the edge lies on the hand', () => {
    const frame = { w: 1080, h: 1800, edgeMargin: 11 }
    const hand = [det('n0', 0.86, box(178, 369, 468, 772))]
    expect(edgeDoubts(hand, [det('x2', 0.34, box(0, 457, 234, 864))], frame)).toHaveLength(1)
    expect(lockHold(['n0'], false, edgeDoubts(hand, [det('x2', 0.34, box(0, 457, 234, 864))], frame))).toBe(
      LOCK_DOUBT_MS,
    )
    expect(edgeDoubts(hand, [det('x2', 0.34, box(500, 457, 734, 864))], frame)).toEqual([])
  })
})

describe('cards partly hidden', () => {
  const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 })
  // 17:32:11: the hand as read, and the x2 mostly under the 10s at 0.30.
  const hand = [
    det('n4', 0.93, box(587, 861, 812, 1176)),
    det('n5', 0.95, box(322, 894, 659, 1256)),
    det('n8', 0.95, box(220, 674, 550, 1034)),
    det('n9', 0.96, box(702, 671, 1058, 1006)),
    det('n10', 0.93, box(470, 435, 821, 778)),
    det('n10', 0.88, box(437, 630, 761, 902)),
    det('plus2', 0.9, box(221, 364, 530, 696)),
    det('second_chance', 0.92, box(711, 449, 1032, 780)),
  ]
  const x2 = det('x2', 0.3, box(511, 333, 741, 540))

  it('flags an unsure card lying on the hand', () => {
    expect(hiddenCards(hand, [x2])).toEqual([x2])
    expect(hiddenBlocker(1)).toBe('One card is partly hidden: spread it so its number shows')
    expect(hiddenBlocker(2)).toBe('2 cards are partly hidden: spread them so their numbers show')
  })

  it('flags both x2 reads of 17:31:56 under its 10s', () => {
    const h = [det('n10', 0.94, box(225, 447, 619, 836)), det('n10', 0.91, box(422, 701, 667, 976))]
    const reads = [det('x2', 0.4, box(406, 383, 701, 716)), det('x2', 0.35, box(142, 383, 416, 686))]
    expect(hiddenCards(h, reads)).toHaveLength(2)
  })

  it('ignores one cut by the edge of the picture: it is cut off, not hidden', () => {
    const frame = { w: 1080, h: 1800, edgeMargin: 11 }
    expect(hiddenCards(hand, [det('freeze', 0.44, box(928, 560, 1079, 853))], frame)).toEqual([])
    expect(hiddenCards(hand, [x2], frame)).toEqual([x2])
  })

  it('ignores one away from the hand, such as the game box at the edge of the picture', () => {
    expect(hiddenCards(hand, [det('n4', 0.37, box(966, 63, 1081, 310))])).toEqual([])
  })

  it('ignores a misread of a hand card of another class', () => {
    expect(hiddenCards(hand, [det('plus4', 0.4, box(225, 370, 530, 690))])).toEqual([])
  })

  it('ignores a hand card of its own class seen again, and a second plus card or x2', () => {
    expect(hiddenCards(hand, [det('n9', 0.3, box(710, 680, 1050, 1000))])).toEqual([])
    expect(hiddenCards([...hand, det('x2', 0.9, box(900, 300, 1060, 450))], [x2])).toEqual([])
    // A second number card, though, may be a bust.
    expect(hiddenCards(hand, [det('n9', 0.3, box(900, 1000, 1060, 1250))])).toHaveLength(1)
  })
})
