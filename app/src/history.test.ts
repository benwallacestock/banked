import { describe, expect, it } from 'vitest'
import { type Game, type Hand, initialState, reducer } from './game'
import {
  decodeHand,
  deleteGame,
  encodeHand,
  findGame,
  HISTORY_KEY,
  loadHistory,
  recordGame,
  unrecordGame,
} from './history'
import { playerRecords } from './playerStats'
import { memoryStorage } from './test/helpers'

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })

// A game played to 50 and won by Ana in two rounds.
function finished(id = 'g1', names = players): Game {
  let state = reducer(initialState(), { type: 'begin', players: names, camera: false, target: 50, id, at: 1 })
  const save = (playerId: string, h: Hand) => {
    state = reducer(state, { type: 'saveHand', playerId, hand: h })
  }
  save(names[0]!.id, hand('n12', 'n11', 'n10'))
  save(names[1]!.id, { cards: ['n4', 'n9', 'n9'], bust: true })
  save(names[0]!.id, hand('n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'))
  save(names[1]!.id, hand('n8', 'plus4'))
  return state.game
}

describe('the history', () => {
  it('writes hands compactly and reads them back', () => {
    expect(encodeHand({ cards: ['n4', 'n10', 'n10'], bust: true })).toBe('!n4 n10 n10')
    expect(decodeHand('!n4 n10 n10')).toEqual({ cards: ['n4', 'n10', 'n10'], bust: true })
    expect(decodeHand('!')).toEqual({ cards: [], bust: true })
    expect(decodeHand('n99')).toBeNull()
  })

  it('keeps finished games, most recent first, and reads each back whole', () => {
    const storage = memoryStorage()
    const one = finished('g1')
    recordGame(storage, one, 100)
    recordGame(storage, finished('g2'), 200)
    expect(loadHistory(storage).map((g) => g.id)).toEqual(['g2', 'g1'])
    expect(findGame(storage, 'g1')).toEqual({ id: 'g1', finishedAt: 100, game: one })
  })

  it('updates a game changed after it ended, keeping when it ended, and takes it out when it has not ended', () => {
    const storage = memoryStorage()
    const game = finished()
    recordGame(storage, game, 100)
    const changed = { ...game, players: [{ id: 'a', name: 'Anna' }, game.players[1]!] }
    recordGame(storage, changed, 300)
    expect(loadHistory(storage)).toEqual([{ id: 'g1', finishedAt: 100, game: changed }])
    unrecordGame(storage, 'g1')
    expect(loadHistory(storage)).toEqual([])
    // Ending again puts it back.
    recordGame(storage, game, 400)
    expect(loadHistory(storage)).toHaveLength(1)
  })

  it('does not put back a game the player deleted', () => {
    const storage = memoryStorage()
    recordGame(storage, finished(), 100)
    deleteGame(storage, 'g1')
    expect(loadHistory(storage)).toEqual([])
    expect(recordGame(storage, finished(), 200)).toBe(false)
    expect(loadHistory(storage)).toEqual([])
  })

  it('reads nothing from broken data, and leaves out a game it cannot read', () => {
    const storage = memoryStorage()
    storage.setItem(HISTORY_KEY, '{broken')
    expect(loadHistory(storage)).toEqual([])
    recordGame(storage, finished('g1'), 100)
    const data = JSON.parse(storage.getItem(HISTORY_KEY)!)
    data.games.push({ id: 'bad', finishedAt: 1, game: { players: [], rounds: [{ a: 'n99' }], target: 50 } })
    storage.setItem(HISTORY_KEY, JSON.stringify(data))
    expect(loadHistory(storage).map((g) => g.id)).toEqual(['g1'])
  })

  it('copes with a few hundred games', () => {
    const storage = memoryStorage()
    const big = finished()
    for (let i = 0; i < 300; i++) recordGame(storage, { ...big, id: `g${i}` }, i)
    expect(loadHistory(storage)).toHaveLength(300)
    // Well under the 5MB a browser gives a site.
    expect(storage.getItem(HISTORY_KEY)!.length).toBeLessThan(1_000_000)
  })
})

describe('player records', () => {
  it('counts games, wins, average and best hand, bust rate and seven bonuses by name', () => {
    const storage = memoryStorage()
    recordGame(storage, finished('g1'), 100)
    // The same people in another game, Ana's name in other case.
    recordGame(
      storage,
      finished('g2', [
        { id: 'x', name: 'ana' },
        { id: 'y', name: 'Ben' },
      ]),
      200,
    )
    const [ana, ben] = playerRecords(loadHistory(storage))
    expect(ana).toMatchObject({
      name: 'ana',
      games: 2,
      wins: 2,
      hands: 4,
      average: 35,
      busts: 0,
      bustRate: 0,
      sevens: 2,
    })
    expect(ana?.best).toEqual({ score: 36, cards: ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'] })
    expect(ben).toMatchObject({
      name: 'Ben',
      games: 2,
      wins: 0,
      hands: 4,
      average: 6,
      busts: 2,
      bustRate: 50,
      sevens: 0,
    })
    expect(ben?.best).toEqual({ score: 12, cards: ['n8', 'plus4'] })
  })
})
