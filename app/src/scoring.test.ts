import { describe, expect, it } from 'vitest'
import { CARD_CLASSES, CARDS } from './cards'
import { describeScore, scoreHand } from './scoring'

describe('card classes', () => {
  it('follows the order and ids in docs/classes.md', () => {
    expect(CARD_CLASSES).toHaveLength(23)
    expect(CARDS.n0.id).toBe(0)
    expect(CARDS.n12.id).toBe(12)
    expect(CARDS.plus2.id).toBe(13)
    expect(CARDS.plus10.id).toBe(17)
    expect(CARDS.x2.id).toBe(18)
    expect(CARDS.freeze.id).toBe(19)
    expect(CARDS.flip_three.id).toBe(20)
    expect(CARDS.second_chance.id).toBe(21)
    expect(CARDS.back.id).toBe(22)
  })
})

describe('scoreHand', () => {
  it('scores an empty hand as 0', () => {
    const result = scoreHand([])
    expect(result.score).toBe(0)
    expect(result.valid).toBe(true)
  })

  it('adds the number cards', () => {
    const result = scoreHand(['n3', 'n12', 'n7'])
    expect(result.score).toBe(22)
    expect(result.breakdown.numbers).toEqual([12, 7, 3])
    expect(result.breakdown.numberTotal).toBe(22)
    expect(result.breakdown.doubled).toBe(false)
  })

  it('counts the 0 card as worth nothing', () => {
    expect(scoreHand(['n0']).score).toBe(0)
    expect(scoreHand(['n0', 'n5']).score).toBe(5)
  })

  it('counts the 0 card towards seven different numbers', () => {
    const result = scoreHand(['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'])
    expect(result.breakdown.numberTotal).toBe(21)
    expect(result.breakdown.sevenCardBonus).toBe(15)
    expect(result.score).toBe(36)
  })

  it('adds plus cards after the numbers', () => {
    const result = scoreHand(['n9', 'plus4', 'plus10'])
    expect(result.score).toBe(23)
    expect(result.breakdown.plus).toEqual([10, 4])
    expect(result.breakdown.plusTotal).toBe(14)
  })

  it('doubles only the number total with x2, not the plus cards', () => {
    const result = scoreHand(['n10', 'n5', 'x2', 'plus6', 'plus2'])
    expect(result.breakdown.numberTotal).toBe(15)
    expect(result.breakdown.doubled).toBe(true)
    expect(result.breakdown.numberTotalAfterDouble).toBe(30)
    expect(result.breakdown.plusTotal).toBe(8)
    expect(result.score).toBe(38)
  })

  it('does not double the seven-card bonus', () => {
    const hand = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'x2', 'plus8']
    const result = scoreHand(hand)
    // (28 × 2) + 8 + 15
    expect(result.score).toBe(79)
  })

  it('adds 15 for seven different number cards', () => {
    const result = scoreHand(['n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'n6'])
    expect(result.breakdown.sevenCardBonus).toBe(15)
    expect(result.score).toBe(63 + 15)
  })

  it('gives no bonus for six number cards', () => {
    const result = scoreHand(['n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'plus2'])
    expect(result.breakdown.sevenCardBonus).toBe(0)
    expect(result.score).toBe(57 + 2)
  })

  it('scores a hand of only plus cards', () => {
    const result = scoreHand(['plus2', 'plus4', 'plus6', 'plus8', 'plus10'])
    expect(result.score).toBe(30)
    expect(result.breakdown.numberTotal).toBe(0)
    expect(result.valid).toBe(true)
  })

  it('scores x2 with only plus cards as the plus cards alone', () => {
    const result = scoreHand(['x2', 'plus10'])
    expect(result.breakdown.doubled).toBe(true)
    expect(result.score).toBe(10)
  })

  it('scores action cards and card backs as nothing', () => {
    const result = scoreHand(['n4', 'freeze', 'flip_three', 'second_chance', 'back'])
    expect(result.score).toBe(4)
    expect(result.valid).toBe(true)
  })

  it('scores a bust as 0 whatever the cards', () => {
    const result = scoreHand(['n12', 'n11', 'x2', 'plus10'], { bust: true })
    expect(result.score).toBe(0)
    expect(result.bust).toBe(true)
    // The breakdown still describes the cards, for later summaries.
    expect(result.breakdown.numberTotal).toBe(23)
  })

  it('scores two of a number as a bust, 0, with no bonus', () => {
    const result = scoreHand(['n7', 'n7', 'n3', 'plus4'])
    expect(result).toMatchObject({ score: 0, bust: true, valid: true })
    const seven = scoreHand(['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n6'])
    expect(seven).toMatchObject({ score: 0, bust: true })
    expect(seven.breakdown.sevenCardBonus).toBe(0)
    // Distinct numbers count for the bonus.
    expect(scoreHand(['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6']).breakdown.sevenCardBonus).toBe(15)
  })

  it('flags more than seven number cards', () => {
    const result = scoreHand(['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'])
    expect(result.valid).toBe(false)
    expect(result.problems[0]).toMatch(/More than seven/)
  })

  it('flags unknown card names', () => {
    const result = scoreHand(['n13', 'n2'])
    expect(result.valid).toBe(false)
    expect(result.problems).toEqual(['Unknown card "n13".'])
    expect(result.score).toBe(2)
  })

  it('does not depend on card order', () => {
    const a = scoreHand(['plus4', 'x2', 'n8', 'n1'])
    const b = scoreHand(['n1', 'n8', 'plus4', 'x2'])
    expect(a).toEqual(b)
    expect(a.score).toBe(22)
  })
})

describe('describeScore', () => {
  it('shows the sum, the doubling, the plus cards and the bonus', () => {
    const hand = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'x2', 'plus8']
    expect(describeScore(scoreHand(hand))).toBe('(7 + 6 + 5 + 4 + 3 + 2 + 1) ×2 = 56, +8, +15 for seven')
  })

  it('handles single cards, empty hands and busts', () => {
    expect(describeScore(scoreHand(['n9']))).toBe('9')
    expect(describeScore(scoreHand(['n9', 'x2']))).toBe('9 ×2 = 18')
    expect(describeScore(scoreHand([]))).toBe('No scoring cards')
    expect(describeScore(scoreHand(['plus2', 'plus4']))).toBe('+4, +2')
    expect(describeScore(scoreHand(['n9'], { bust: true }))).toBe('Bust')
  })
})

describe('a Second chance', () => {
  const sc = 'second_chance'
  it('covers a pair: no bust, the number counted once', () => {
    const r = scoreHand(['n12', 'n12', 'n9', sc])
    expect(r).toMatchObject({ bust: false, score: 21, covered: [12] })
    expect(describeScore(r)).toBe('12 + 9 = 21')
  })

  it('does nothing without one: a pair is a bust', () => {
    expect(scoreHand(['n12', 'n12', 'n9'])).toMatchObject({ bust: true, score: 0, covered: [] })
  })

  it('covers one extra copy each: two pairs need two', () => {
    expect(scoreHand(['n12', 'n12', 'n9', 'n9', sc])).toMatchObject({ bust: true, score: 0 })
    expect(scoreHand(['n12', 'n12', 'n9', 'n9', sc, sc])).toMatchObject({ bust: false, score: 21, covered: [12, 9] })
  })

  it('counts three of a number as two extra copies', () => {
    expect(scoreHand(['n12', 'n12', 'n12', sc])).toMatchObject({ bust: true, score: 0 })
    expect(scoreHand(['n12', 'n12', 'n12', sc, sc])).toMatchObject({ bust: false, score: 12, covered: [12, 12] })
  })

  it('gives the bonus for seven different numbers beside a covered pair: the game that found it', () => {
    // 3, 7, 8, 9, 10, 11, 12 and a second 12 under a Second chance: 60 + 15.
    const r = scoreHand(['n3', 'n7', 'n8', 'n9', 'n10', 'n11', 'n12', 'n12', sc])
    expect(r).toMatchObject({ bust: false, score: 75, covered: [12] })
    expect(r.breakdown.sevenCardBonus).toBe(15)
    expect(r.breakdown.numbers).toEqual([12, 11, 10, 9, 8, 7, 3])
  })

  it('keeps the ×2 and plus cards as for any hand', () => {
    expect(scoreHand(['n10', 'n10', 'n5', 'x2', 'plus4', sc]).score).toBe(34)
  })

  it('never overrides the Bust button', () => {
    expect(scoreHand(['n12', 'n12', 'n9', sc], { bust: true })).toMatchObject({ bust: true, score: 0, covered: [] })
  })
})
