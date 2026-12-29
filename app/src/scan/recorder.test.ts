import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import { captureScore, HandCaptures, showsHand } from './recorder'

describe('which hand a capture belongs to', () => {
  const first: CardName[] = ['n1', 'n6', 'n8', 'n9', 'n10', 'n11', 'n12', 'plus4', 'plus6', 'plus8', 'second_chance']
  const second: CardName[] = ['n5', 'n8', 'n9', 'n10', 'x2']

  it('tells a frame of the hand just saved', () => {
    // 19:46:38: the previous hand, partly in view.
    expect(showsHand(['n1', 'n6', 'n8', 'n10', 'n11', 'second_chance'], first)).toBe(true)
    // 19:43:16: one card of it.
    expect(showsHand(['n12'], ['n0', 'n8', 'n9', 'n10', 'n12'])).toBe(true)
    expect(showsHand(second, first)).toBe(false)
    expect(showsHand([], first)).toBe(false)
  })

  it('labels each hand with its own captures, and leaves a stale sample unlabelled', () => {
    const hand = new HandCaptures()
    hand.add('a1', 'sample', first)
    hand.add('a2', 'lock', first)
    expect(hand.saved(first)).toEqual(['a1', 'a2'])
    hand.newHand()
    // The camera still shows the first hand.
    hand.add('b0', 'sample', ['n1', 'n6', 'n8', 'n10', 'n11', 'second_chance'])
    hand.add('b1', 'sample', ['n5', 'n8', 'x2'])
    hand.add('b2', 'lock', second)
    expect(hand.saved(second)).toEqual(['b1', 'b2'])
  })

  it('stops leaving samples out once the camera has moved on', () => {
    const hand = new HandCaptures()
    hand.saved(first)
    hand.newHand()
    hand.add('c1', 'sample', ['n5', 'x2'])
    hand.add('c2', 'sample', ['n8', 'n9', 'n10'])
    expect(hand.saved(second)).toEqual(['c1', 'c2'])
  })

  it('does not hold back samples after moving between players without saving', () => {
    const hand = new HandCaptures()
    hand.add('d1', 'sample', first)
    hand.newHand()
    hand.add('d2', 'sample', first)
    expect(hand.saved(first)).toEqual(['d2'])
  })
})

describe("a capture's bust and score", () => {
  it('follows the Second chance rule, with every card seen kept', () => {
    expect(captureScore(['n12', 'n12', 'n9', 'second_chance'])).toEqual({ bust: false, score: 21 })
    expect(captureScore(['n12', 'n12', 'n9'])).toEqual({ bust: true, score: 0 })
  })
})
