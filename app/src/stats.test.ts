import { describe, expect, it } from 'vitest'
import type { CardName } from './cards'
import { chartGeometry } from './chart'
import { countsOf, handFromCounts } from './entry'
import { type AppState, type Hand, initialState, reducer } from './game'
import { loadHistory, recordGame } from './history'
import { playerRecords } from './playerStats'
import { bustHolding, gameStats } from './stats'
import { highlights } from './summary'
import { memoryStorage } from './test/helpers'

function hand(...cards: CardName[]): Hand {
  return { cards, bust: false }
}
const bust: Hand = { cards: ['n4'], bust: true }

function play(rounds: Record<string, Hand>[], end = false): AppState {
  let state = reducer(initialState(), {
    type: 'begin',
    players: [
      { id: 'a', name: 'Ana' },
      { id: 'b', name: 'Ben' },
      { id: 'c', name: 'Cy' },
    ],
    camera: false,
  })
  for (const round of rounds) {
    for (const [playerId, h] of Object.entries(round)) state = reducer(state, { type: 'saveHand', playerId, hand: h })
  }
  return end ? reducer(state, { type: 'endGame' }) : state
}

describe('game stats', () => {
  it('keeps running totals by round and ranks the final totals', () => {
    const stats = gameStats(
      play([
        { a: hand('n5'), b: hand('n10'), c: bust },
        { a: hand('n12'), b: bust, c: hand('n3') },
      ]).game,
    )
    expect(stats.totalsByRound).toEqual({ a: [5, 17], b: [10, 10], c: [0, 3] })
    expect(stats.ranked.map((r) => [r.player.id, r.total])).toEqual([
      ['a', 17],
      ['b', 10],
      ['c', 3],
    ])
    expect(stats.rounds).toBe(2)
  })

  it('finds the biggest round, the earliest on a tie', () => {
    const stats = gameStats(
      play([
        { a: hand('n5'), b: hand('n12', 'x2'), c: bust },
        { a: hand('n12', 'n10', 'plus2'), b: bust, c: hand('n3') },
      ]).game,
    )
    expect(stats.biggest).toMatchObject({ player: { id: 'b' }, score: 24, round: 1 })
  })

  it('counts busts out of all hands', () => {
    const stats = gameStats(
      play([
        { a: hand('n5'), b: hand('n10'), c: bust },
        { a: bust, b: bust, c: hand('n3') },
      ]).game,
    )
    expect(stats.busts).toBe(3)
    expect(stats.hands).toBe(6)
  })

  it('counts changes of the sole leader, not ties', () => {
    const stats = gameStats(
      play([
        { a: hand('n10'), b: hand('n5'), c: hand('n1') }, // a leads
        { a: hand('n0'), b: hand('n5'), c: hand('n1') }, // a and b tie: no change
        { a: hand('n0'), b: hand('n1'), c: hand('n1') }, // b leads: 1
        { a: hand('n5'), b: hand('n0'), c: hand('n1') }, // a leads: 2
      ]).game,
    )
    expect(stats.leadChanges).toBe(2)
  })

  it('counts the partial round of a game ended by hand', () => {
    const state = play([{ a: hand('n5'), b: hand('n10'), c: bust }, { a: hand('n12') }], true)
    const stats = gameStats(state.game)
    expect(stats.rounds).toBe(2)
    expect(stats.totalsByRound.a).toEqual([5, 17])
    expect(stats.totalsByRound.b).toEqual([10, 10])
    expect(stats.hands).toBe(4)
  })

  it('has no biggest round when nobody scored', () => {
    const stats = gameStats(play([{ a: bust, b: bust, c: hand('n0') }]).game)
    expect(stats.biggest).toBeUndefined()
    expect(stats.leadChanges).toBe(0)
  })

  it('finds the boldest bust: the most on the table before the second copy', () => {
    // Ana busts on a second 10 holding 12 + 10 + 4 and +6 (32); Ben busts
    // holding 9; Cy's quick bust kept no cards and does not count.
    const stats = gameStats(
      play([
        {
          a: { cards: ['n4', 'n10', 'n10', 'n12', 'plus6'], bust: true },
          b: { cards: ['n9', 'n9'], bust: true },
          c: { cards: [], bust: true },
        },
      ]).game,
    )
    expect(stats.boldest).toMatchObject({ player: { name: 'Ana' }, holding: 32, round: 1 })
    expect(bustHolding({ cards: [], bust: true })).toBeNull()
    expect(bustHolding({ cards: ['n9'], bust: false })).toBeNull()
    // A quick bust with cards kept counts what it held.
    expect(bustHolding({ cards: ['n9', 'x2'], bust: true })).toBe(18)
  })

  it('counts the busts of Bust the rest as ordinary busts, holding nothing', () => {
    const state = reducer(play([{ a: hand('n7') }]), { type: 'bustRest' })
    const stats = gameStats(state.game)
    expect(state.game.rounds[0]).toEqual({ a: hand('n7'), b: { cards: [], bust: true }, c: { cards: [], bust: true } })
    expect(stats.busts).toBe(2)
    expect(stats.players.b).toMatchObject({ busts: 1, hands: 1 })
    expect(stats.boldest).toBeUndefined()
  })

  it('makes nothing up for a game whose only round everyone bust', () => {
    const state = reducer(reducer(play([]), { type: 'bustRest' }), { type: 'endGame' })
    const stats = gameStats(state.game)
    expect(stats).toMatchObject({ rounds: 1, busts: 3, hands: 3, leadChanges: 0 })
    expect(stats.biggest).toBeUndefined()
    expect(stats.boldest).toBeUndefined()
    expect(stats.comeback).toBeUndefined()
    expect(stats.longestLead).toBeUndefined()
    expect(stats.players.a).toMatchObject({ best: 0, average: 0, busts: 1, hands: 1 })
    expect(highlights(stats)).toEqual([{ label: 'Busts', value: '3 of 3 hands' }])
    // The chart: every line on 0, nothing off the scale.
    const geometry = chartGeometry(stats)
    const numbers = (v: unknown): number[] =>
      typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : []
    expect(numbers(geometry).length).toBeGreaterThan(0)
    expect(numbers(geometry).every(Number.isFinite)).toBe(true)
    // Each player's page: a game, a bust in every hand, no division by nothing.
    const storage = memoryStorage()
    recordGame(storage, state.game)
    const ana = playerRecords(loadHistory(storage)).find((r) => r.name === 'Ana')!
    expect(ana).toMatchObject({ games: 1, hands: 1, busts: 1, bustRate: 100, average: 0, best: undefined })
  })

  it('has no boldest bust without busts that kept cards', () => {
    expect(gameStats(play([{ a: hand('n4'), b: bust, c: { cards: [], bust: true } }]).game).boldest?.player.name).toBe(
      'Ben',
    )
    expect(
      gameStats(play([{ a: hand('n4'), b: { cards: [], bust: true }, c: hand('n1') }]).game).boldest,
    ).toBeUndefined()
  })
})

describe('a hand whose pair a Second chance covers', () => {
  // As the keys or the scan save it.
  const covered = handFromCounts(countsOf(['n3', 'n7', 'n8', 'n9', 'n10', 'n11', 'n12', 'n12', 'second_chance']))

  it('is no bust in the game stats or the boldest bust, and scores as the number once', () => {
    expect(covered.bust).toBe(false)
    const state = play([{ a: covered, b: hand('n5'), c: hand('n2') }], true)
    const stats = gameStats(state.game)
    expect(stats.busts).toBe(0)
    expect(stats.boldest).toBeUndefined()
    expect(bustHolding(covered)).toBeNull()
    expect(stats.totalsByRound.a).toEqual([75])
  })

  it("is no bust in a player's record", () => {
    const storage = memoryStorage()
    recordGame(storage, play([{ a: covered, b: hand('n5'), c: hand('n2') }], true).game, 1)
    const ana = playerRecords(loadHistory(storage)).find((r) => r.name === 'Ana')
    expect(ana).toMatchObject({ busts: 0, hands: 1, average: 75 })
    expect(ana?.handScores).toEqual([{ score: 75, bust: false }])
  })

  it('stays a bust when it was saved marked as one, as the old rule saved it', () => {
    const marked = { ...covered, bust: true }
    const stats = gameStats(play([{ a: marked, b: hand('n5'), c: hand('n2') }], true).game)
    expect(stats.busts).toBe(1)
    expect(stats.totalsByRound.a).toEqual([0])
  })
})
