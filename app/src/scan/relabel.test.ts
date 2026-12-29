import { describe, expect, it, vi } from 'vitest'
import type { Game } from '../game'
import { memoryStorage } from '../test/helpers'
import { changedHands, HAND_CAPTURES_KEY, handKey, relabelCaptures, rememberCaptures } from './relabel'

const game = (over: Partial<Game> = {}): Game => ({
  id: 'g1',
  phase: 'playing',
  target: 200,
  players: [
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Ben' },
  ],
  rounds: [{ a: { cards: ['n5', 'n9'], bust: false }, b: { cards: ['n2'], bust: false } }],
  current: { a: { cards: ['n12', 'plus4'], bust: false } },
  ...over,
})

describe('relabelling captures of a hand changed after its save', () => {
  it('finds hands whose cards or bust changed, by game, round and player', () => {
    const before = game()
    const after = game({
      rounds: [{ a: { cards: ['n5', 'n9', 'n9'], bust: true }, b: { cards: ['n2'], bust: false } }],
    })
    expect(changedHands(before, after)).toEqual([
      { hand: handKey('g1', 0, 'a'), saved: { cards: ['n5', 'n9', 'n9'], bust: true } },
    ])
  })

  it('ignores a first save, a round closing, the same cards in another order, and another game', () => {
    const before = game()
    // Ben saves this round's hand for the first time.
    expect(changedHands(before, game({ current: { ...before.current, b: { cards: ['n1'], bust: false } } }))).toEqual(
      [],
    )
    // The round closes: this round's hands become round 1, unchanged.
    expect(changedHands(before, game({ rounds: [...before.rounds, before.current], current: {} }))).toEqual([])
    expect(changedHands(before, game({ current: { a: { cards: ['plus4', 'n12'], bust: false } } }))).toEqual([])
    expect(changedHands(before, game({ id: 'g2' }))).toEqual([])
  })

  it('labels again the captures remembered for that hand, marked edited', () => {
    const storage = memoryStorage()
    rememberCaptures(storage, 'g1/0/a', ['c1', 'c2'])
    rememberCaptures(storage, 'g1/0/a', ['c2', 'c3'])
    rememberCaptures(storage, 'g1/0/b', ['c4'])
    expect(JSON.parse(storage.getItem(HAND_CAPTURES_KEY)!)['g1/0/a']).toEqual(['c1', 'c2', 'c3'])
    const update = vi.fn()
    expect(relabelCaptures(storage, 'g1/0/a', ['n5', 'n9', 'n9'], true, update)).toBe(3)
    expect(update).toHaveBeenCalledWith('c1', { label: { cards: ['n5', 'n9', 'n9'], bust: true }, edited: true })
    expect(update).not.toHaveBeenCalledWith('c4', expect.anything())
    expect(relabelCaptures(storage, 'g1/1/a', ['n1'], false, update)).toBe(0)
  })
})
