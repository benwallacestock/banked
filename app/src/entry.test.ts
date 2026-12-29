import { describe, expect, it } from 'vitest'
import type { CardName } from './cards'
import {
  bustingPair,
  canSave,
  countsOf,
  describeCards,
  describeCovered,
  handFromCounts,
  KEY_GROUPS,
  keyLabel,
  working,
} from './entry'

describe('the keypad', () => {
  it('has numbers 0 to 12, five bonus cards with ×2, and the three action cards', () => {
    expect(KEY_GROUPS.map((g) => g.cards.map(keyLabel))).toEqual([
      ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
      ['+2', '+4', '+6', '+8', '+10', '×2'],
      ['Freeze', 'Flip three', 'Second chance'],
    ])
  })

  it('turns the keys that are on into a hand in class order', () => {
    expect(
      handFromCounts(
        new Map<CardName, number>([
          ['x2', 1],
          ['n12', 1],
          ['n3', 1],
        ]),
      ),
    ).toEqual({ cards: ['n3', 'n12', 'x2'], bust: false })
    expect(handFromCounts(new Map<CardName, number>([['n5', 1]]), true).bust).toBe(true)
  })
})

describe('the working line', () => {
  it('reads as in the design', () => {
    expect(working(['n12', 'n9', 'n7', 'n3', 'x2', 'plus4', 'second_chance'])).toBe('31 ×2, +4 · 4 of 7 numbers')
    expect(working(['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'])).toBe('28, +15 bonus · 7 of 7 numbers')
  })

  it('says when nothing is picked, or nothing scores', () => {
    expect(working([])).toBe('No cards picked yet')
    expect(working(['freeze'])).toBe('No points · 0 of 7 numbers')
    expect(working(['plus6', 'plus2'])).toBe('+6, +2 · 0 of 7 numbers')
    expect(working(['x2'])).toBe('0 ×2 · 0 of 7 numbers')
  })

  it('flags more numbers than a hand can hold', () => {
    const eight: CardName[] = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7']
    expect(working(eight)).toBe('8 numbers, a hand stops at 7')
    expect(canSave(eight)).toBe(false)
    expect(canSave(eight.slice(1))).toBe(true)
    expect(canSave([])).toBe(false)
  })
})

describe('describing a saved hand', () => {
  it('lists numbers, ×2, plus cards and action cards in the design order', () => {
    expect(describeCards(['n3', 'second_chance', 'plus4', 'n12', 'x2', 'n9', 'n7'])).toBe(
      '12 · 9 · 7 · 3 · ×2 · +4 · Second chance',
    )
    expect(describeCards(['plus2', 'n8', 'plus10', 'plus8'])).toBe('8 · +10 · +8 · +2')
  })
})

describe('a Second chance on the keys', () => {
  it('saves a covered pair as a scored hand, and the Bust button as a bust', () => {
    const counts = countsOf(['n12', 'n12', 'n9', 'second_chance'])
    expect(handFromCounts(counts)).toEqual({ cards: ['n9', 'n12', 'n12', 'second_chance'], bust: false })
    expect(handFromCounts(counts, true).bust).toBe(true)
    expect(handFromCounts(countsOf(['n12', 'n12', 'n9'])).bust).toBe(true)
  })

  it('names the pair only when it busts', () => {
    expect(bustingPair(['n12', 'n12', 'n9'])).toBe('n12')
    expect(bustingPair(['n12', 'n12', 'n9', 'second_chance'])).toBeNull()
  })

  it('says what the Second chance covers', () => {
    expect(describeCovered([])).toBe('')
    expect(describeCovered([12])).toBe('Second chance covers the second 12')
    expect(describeCovered([12, 9])).toBe('Second chances cover the second 12 and the second 9')
    expect(describeCovered([12, 12])).toBe('Second chances cover the second and third 12')
  })

  it('works out the covered hand with each number once', () => {
    expect(working(['n3', 'n7', 'n8', 'n9', 'n10', 'n11', 'n12', 'n12', 'second_chance'])).toBe(
      '60, +15 bonus · 7 of 7 numbers',
    )
  })
})
