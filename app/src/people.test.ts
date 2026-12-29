import { describe, expect, it } from 'vitest'
import { type AppState, type Hand, initialState, type Player, reducer } from './game'
import { HISTORY_KEY, loadHistory, recordGame } from './history'
import { personOf } from './identity'
import { loadPeople, NAMES_KEY, rememberPeople } from './names'
import { knownPeople, mergePeople, migratePeople, otherNamed, renamePerson } from './people'
import { playerRecords } from './playerStats'
import { addSampleData, removeSampleData } from './sample'
import { memoryStorage } from './test/helpers'

const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })

// A game to 30 that the first player wins in one round.
function finished(players: Player[], id: string): AppState {
  let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id, at: 1 })
  state = reducer(state, { type: 'saveHand', playerId: players[0]!.id, hand: hand('n12', 'n11', 'n10') })
  for (const p of players.slice(1)) state = reducer(state, { type: 'saveHand', playerId: p.id, hand: hand('n3') })
  return state
}

describe('people across games', () => {
  it('migrates version 1 names and history: the same name, any case, is one person', () => {
    const storage = memoryStorage()
    storage.setItem(
      NAMES_KEY,
      JSON.stringify({
        version: 1,
        names: [
          { name: 'Maya', at: 2 },
          { name: 'Tom', at: 1 },
        ],
      }),
    )
    const g = finished(
      [
        { id: 'a', name: 'MAYA ' },
        { id: 'b', name: 'Jon' },
      ],
      'g1',
    ).game
    storage.setItem(
      HISTORY_KEY,
      JSON.stringify({
        version: 1,
        deleted: [],
        games: [
          {
            id: 'g1',
            finishedAt: 5,
            game: { ...g, rounds: g.rounds.map(() => ({ a: 'n12 n11 n10', b: 'n3' })) },
          },
        ],
      }),
    )
    migratePeople(storage)
    expect(JSON.parse(storage.getItem(NAMES_KEY)!).version).toBe(2)
    expect(JSON.parse(storage.getItem(HISTORY_KEY)!).version).toBe(2)
    expect(loadPeople(storage)).toEqual([
      { id: 'n-maya', name: 'Maya' },
      { id: 'n-tom', name: 'Tom' },
    ])
    expect(loadHistory(storage)[0]!.game.players.map((p) => p.person)).toEqual(['n-maya', 'n-jon'])
    // One Maya in the records, under the remembered and the played name.
    expect(playerRecords(loadHistory(storage)).map((r) => r.id)).toEqual(['n-maya', 'n-jon'])
  })

  it('renames a person everywhere: names, every finished game, and the game in progress', () => {
    const storage = memoryStorage()
    const ana = { id: 'a', name: 'Ana', person: 'p-ana' }
    const ben = { id: 'b', name: 'Ben', person: 'p-ben' }
    recordGame(storage, finished([ana, ben], 'g1').game, 1)
    recordGame(storage, finished([ben, ana], 'g2').game, 2)
    rememberPeople(storage, [
      { id: 'p-ana', name: 'Ana' },
      { id: 'p-ben', name: 'Ben' },
    ])
    renamePerson(storage, 'p-ana', 'Anna')
    expect(loadPeople(storage).map((p) => p.name)).toEqual(['Anna', 'Ben'])
    expect(loadHistory(storage).flatMap((g) => g.game.players.map((p) => p.name))).toEqual([
      'Ben',
      'Anna',
      'Anna',
      'Ben',
    ])
    const record = playerRecords(loadHistory(storage)).find((r) => r.id === 'p-ana')!
    expect([record.name, record.games]).toEqual(['Anna', 2])
    // The game in progress, and its undo steps, follow without an undo step of their own.
    let playing = reducer(initialState(), { type: 'begin', players: [ana, ben], camera: false })
    playing = reducer(playing, { type: 'saveHand', playerId: 'a', hand: hand('n4') })
    const renamed = reducer(playing, { type: 'renamePerson', person: 'p-ana', name: 'Anna' })
    expect(renamed.game.players.map((p) => p.name)).toEqual(['Anna', 'Ben'])
    expect(renamed.past.every((g) => g.players[0]!.name === 'Anna')).toBe(true)
    expect(renamed.past).toHaveLength(playing.past.length)
  })

  it('finds another person with a name, and merges one into them', () => {
    const storage = memoryStorage()
    const tom = { id: 'a', name: 'Tom', person: 'p-tom' }
    const tommy = { id: 'b', name: 'Tommy', person: 'p-tommy' }
    const sam = { id: 'c', name: 'Sam', person: 'p-sam' }
    recordGame(storage, finished([tom, sam], 'g1').game, 1)
    recordGame(storage, finished([tommy, sam], 'g2').game, 2)
    rememberPeople(storage, [
      { id: 'p-tommy', name: 'Tommy' },
      { id: 'p-tom', name: 'Tom' },
      { id: 'p-sam', name: 'Sam' },
    ])
    expect(otherNamed(storage, ' tom', 'p-tommy')).toEqual({ id: 'p-tom', name: 'Tom' })
    expect(otherNamed(storage, 'Tommy', 'p-tommy')).toBeUndefined()
    mergePeople(storage, 'p-tommy', { id: 'p-tom', name: 'Tom' })
    expect(loadPeople(storage).map((p) => p.id)).toEqual(['p-tom', 'p-sam'])
    const tomRecord = playerRecords(loadHistory(storage)).find((r) => r.id === 'p-tom')!
    expect([tomRecord.name, tomRecord.games, tomRecord.wins]).toEqual(['Tom', 2, 2])
    expect(knownPeople(storage).map((p) => p.id)).toEqual(['p-tom', 'p-sam'])
    // A game in progress with the merged player follows too.
    const playing = reducer(initialState(), { type: 'begin', players: [tommy, sam], camera: false })
    const merged = reducer(playing, { type: 'mergePerson', from: 'p-tommy', to: 'p-tom', name: 'Tom' })
    expect(merged.game.players[0]).toEqual({ id: 'b', name: 'Tom', person: 'p-tom' })
  })

  it('counts a game once for a person who sat twice in it after a merge', () => {
    const storage = memoryStorage()
    recordGame(
      storage,
      finished(
        [
          { id: 'a', name: 'Tom', person: 'p-tom' },
          { id: 'b', name: 'Tom', person: 'p-tom' },
        ],
        'g1',
      ).game,
      1,
    )
    expect(playerRecords(loadHistory(storage))[0]!.games).toBe(1)
  })

  it('gives sample games the people of the remembered names, and takes them out again', () => {
    const storage = memoryStorage()
    rememberPeople(storage, [{ id: 'p-real-maya', name: 'maya' }])
    addSampleData(storage, Date.UTC(2026, 11, 20))
    const people = new Map(loadPeople(storage).map((p) => [p.name.toLowerCase(), p.id]))
    for (const { game } of loadHistory(storage))
      for (const p of game.players) expect(personOf(p)).toBe(people.get(p.name.toLowerCase()))
    expect(people.get('maya')).toBe('p-real-maya')
    removeSampleData(storage)
    expect(loadHistory(storage)).toEqual([])
    expect(loadPeople(storage)).toEqual([{ id: 'p-real-maya', name: 'maya' }])
  })
})
