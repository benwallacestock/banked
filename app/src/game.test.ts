import { describe, expect, it } from 'vitest'
import type { CardName } from './cards'
import {
  type Action,
  type AppState,
  canFinishRound,
  type Game,
  type Hand,
  handScore,
  initialState,
  isOver,
  nextToScore,
  parseTarget,
  reducer,
  runningTotals,
  scoredRounds,
  totals,
  waitingPlayers,
  winners,
} from './game'
import { legacyPersonId } from './identity'
import { deserialize, load, STORAGE_KEY, save, serialize } from './storage'

function run(actions: Action[], state: AppState = initialState()): AppState {
  return actions.reduce(reducer, state)
}

function hand(...cards: CardName[]): Hand {
  return { cards, bust: false }
}

const bust: Hand = { cards: ['n5', 'n5'], bust: true }

const threePlayers: Action[] = [
  { type: 'addPlayer', id: 'a', name: 'Ana' },
  { type: 'addPlayer', id: 'b', name: 'Ben' },
  { type: 'addPlayer', id: 'c', name: 'Cy' },
]

// Plays one round where each listed player banks the given hand.
function round(hands: Record<string, Hand>): Action[] {
  return [
    ...Object.entries(hands).map(([playerId, h]): Action => ({ type: 'setHand', playerId, hand: h })),
    { type: 'finishRound' },
  ]
}

function started(): AppState {
  return run([...threePlayers, { type: 'startGame' }])
}

describe('player setup', () => {
  it('adds players, naming blank ones by seat', () => {
    const state = run([...threePlayers, { type: 'addPlayer', id: 'd', name: '  ' }])
    expect(state.game.players.map((p) => p.name)).toEqual(['Ana', 'Ben', 'Cy', 'Player 4'])
  })

  it('renames, reorders and removes players', () => {
    const state = run([
      ...threePlayers,
      { type: 'renamePlayer', id: 'b', name: ' Bea ' },
      { type: 'movePlayer', id: 'c', by: -1 },
      { type: 'removePlayer', id: 'a' },
    ])
    expect(state.game.players).toEqual([
      { id: 'c', name: 'Cy' },
      { id: 'b', name: 'Bea' },
    ])
  })

  it('ignores moves past either end and blank renames', () => {
    const before = run(threePlayers)
    const after = run(
      [
        { type: 'movePlayer', id: 'a', by: -1 },
        { type: 'movePlayer', id: 'c', by: 1 },
        { type: 'renamePlayer', id: 'a', name: '   ' },
      ],
      before,
    )
    expect(after).toBe(before)
  })

  it('needs at least one player to start', () => {
    expect(run([{ type: 'startGame' }]).game.phase).toBe('setup')
    expect(started().game.phase).toBe('playing')
  })

  it('does not add or remove players once the game has started', () => {
    const state = started()
    expect(run([{ type: 'addPlayer', id: 'd', name: 'Di' }], state)).toBe(state)
    expect(run([{ type: 'removePlayer', id: 'a' }], state)).toBe(state)
  })
})

describe('rounds and totals', () => {
  it('shows who has not been entered yet', () => {
    const state = run([{ type: 'setHand', playerId: 'b', hand: hand('n3') }], started())
    expect(waitingPlayers(state.game).map((p) => p.id)).toEqual(['a', 'c'])
    expect(canFinishRound(state.game)).toBe(false)
  })

  it('finishes a round only when every player is entered', () => {
    let state = run([{ type: 'setHand', playerId: 'a', hand: hand('n3') }, { type: 'finishRound' }], started())
    expect(state.game.rounds).toHaveLength(0)
    state = run(round({ b: hand('n4'), c: bust }), state)
    expect(state.game.rounds).toHaveLength(1)
    expect(state.game.current).toEqual({})
  })

  it('adds up running totals, with a bust scoring 0', () => {
    const state = run(
      [
        ...round({ a: hand('n12', 'x2', 'plus4'), b: hand('n7'), c: bust }),
        ...round({ a: hand('n1'), b: hand('plus10'), c: hand('n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6') }),
      ],
      started(),
    )
    expect(totals(state.game)).toEqual({ a: 28 + 1, b: 7 + 10, c: 0 + 36 })
  })

  it('replaces a hand entered twice in the same round and clears a hand', () => {
    const state = run(
      [
        { type: 'setHand', playerId: 'a', hand: hand('n3') },
        { type: 'setHand', playerId: 'a', hand: hand('n9') },
        { type: 'setHand', playerId: 'b', hand: hand('n9') },
        { type: 'clearHand', playerId: 'b' },
      ],
      started(),
    )
    expect(state.game.current).toEqual({ a: hand('n9') })
  })

  it('ignores hands for unknown players', () => {
    const state = started()
    expect(run([{ type: 'setHand', playerId: 'zz', hand: hand('n1') }], state)).toBe(state)
  })
})

describe('editing an earlier round', () => {
  it('changes that round and the totals', () => {
    let state = run(
      [
        ...round({ a: hand('n10'), b: hand('n2'), c: hand('n3') }),
        ...round({ a: hand('n1'), b: hand('n1'), c: hand('n1') }),
      ],
      started(),
    )
    state = run([{ type: 'setHand', playerId: 'a', hand: bust, round: 0 }], state)
    expect(state.game.rounds[0]!.a).toEqual(bust)
    expect(totals(state.game).a).toBe(1)
    expect(state.game.rounds).toHaveLength(2)
  })

  it('ignores a round that does not exist', () => {
    const state = started()
    expect(run([{ type: 'setHand', playerId: 'a', hand: hand('n1'), round: 3 }], state)).toBe(state)
  })
})

// Seven distinct 12..6 with x2 and all plus cards: 63 × 2 + 30 + 15 = 171.
const bigHand = hand('n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'n6', 'x2', 'plus2', 'plus4', 'plus6', 'plus8', 'plus10')

describe('the end of the game', () => {
  it('goes on while everyone is under 200', () => {
    const state = run(round({ a: bigHand, b: hand('n1'), c: hand('n1') }), started())
    expect(totals(state.game).a).toBe(171)
    expect(winners(state.game)).toEqual([])
  })

  it('does not end mid-round, only when the round is finished', () => {
    let state = run(round({ a: bigHand, b: hand('n1'), c: hand('n1') }), started())
    state = run([{ type: 'setHand', playerId: 'a', hand: bigHand }], state)
    expect(winners(state.game)).toEqual([])
    state = run(round({ b: hand('n2'), c: hand('n2') }), state)
    expect(winners(state.game).map((p) => p.id)).toEqual(['a'])
  })

  it('gives the win to the highest total when several pass 200', () => {
    const state = run(
      [
        ...round({ a: bigHand, b: bigHand, c: hand('n1') }),
        ...round({ a: hand('n12', 'plus10'), b: hand('n12', 'n11'), c: hand('n1') }),
      ],
      started(),
    )
    expect(totals(state.game)).toEqual({ a: 193, b: 194, c: 2 })
    const later = run(round({ a: hand('n12'), b: hand('n9'), c: hand('n1') }), state)
    expect(totals(later.game)).toEqual({ a: 205, b: 203, c: 3 })
    expect(winners(later.game).map((p) => p.id)).toEqual(['a'])
  })

  it('shares the win on a tie for highest', () => {
    const state = run(
      [
        ...round({ a: bigHand, b: bigHand, c: hand('n1') }),
        ...round({ a: hand('n12', 'n11', 'n6'), b: hand('n12', 'n11', 'n6'), c: hand('n1') }),
      ],
      started(),
    )
    expect(winners(state.game).map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('takes no more hands for the current round once over', () => {
    const state = run(
      [
        ...round({ a: bigHand, b: hand('n1'), c: hand('n1') }),
        ...round({ a: hand('n12', 'n11', 'n6'), b: hand('n1'), c: hand('n1') }),
      ],
      started(),
    )
    expect(winners(state.game)).toHaveLength(1)
    expect(run([{ type: 'setHand', playerId: 'b', hand: hand('n2') }], state)).toBe(state)
    expect(canFinishRound(state.game)).toBe(false)
  })

  it('reopens the game when an edit takes everyone back under 200', () => {
    let state = run(
      [
        ...round({ a: bigHand, b: hand('n1'), c: hand('n1') }),
        ...round({ a: hand('n12', 'n11', 'n6'), b: hand('n1'), c: hand('n1') }),
      ],
      started(),
    )
    state = run([{ type: 'setHand', playerId: 'a', hand: bust, round: 1 }], state)
    expect(winners(state.game)).toEqual([])
  })

  it('starts a new game with the same players, or goes back to setup', () => {
    const over = run(
      [
        ...round({ a: bigHand, b: hand('n1'), c: hand('n1') }),
        ...round({ a: hand('n12', 'n11', 'n6'), b: hand('n1'), c: hand('n1') }),
      ],
      started(),
    )
    const again = run([{ type: 'newGame' }], over)
    expect(again.game.phase).toBe('playing')
    expect(again.game.players).toEqual(over.game.players)
    expect(again.game.rounds).toEqual([])
    expect(totals(again.game)).toEqual({ a: 0, b: 0, c: 0 })

    const setup = run([{ type: 'changePlayers' }], over)
    expect(setup.game.phase).toBe('setup')
    expect(setup.game.players).toEqual(over.game.players)
  })
})

describe('undo', () => {
  it('undoes the last action, one step at a time', () => {
    const s1 = started()
    const s2 = run([{ type: 'setHand', playerId: 'a', hand: hand('n5') }], s1)
    const s3 = run([{ type: 'setHand', playerId: 'b', hand: bust }], s2)
    const back1 = reducer(s3, { type: 'undo' })
    expect(back1.game).toEqual(s2.game)
    const back2 = reducer(back1, { type: 'undo' })
    expect(back2.game).toEqual(s1.game)
  })

  it('undoes finishing a round, bringing its hands back', () => {
    const before = run(
      [
        { type: 'setHand', playerId: 'a', hand: hand('n5') },
        { type: 'setHand', playerId: 'b', hand: hand('n5') },
        { type: 'setHand', playerId: 'c', hand: hand('n5') },
      ],
      started(),
    )
    const after = reducer(before, { type: 'finishRound' })
    const undone = reducer(after, { type: 'undo' })
    expect(undone.game.rounds).toEqual([])
    expect(undone.game.current).toEqual(before.game.current)
  })

  it('undoes an edit of an earlier round', () => {
    const before = run(round({ a: hand('n10'), b: hand('n2'), c: hand('n3') }), started())
    const edited = reducer(before, { type: 'setHand', playerId: 'a', hand: hand('n1'), round: 0 })
    expect(totals(edited.game).a).toBe(1)
    expect(totals(reducer(edited, { type: 'undo' }).game).a).toBe(10)
  })

  it('undoes the end of the game and a new game', () => {
    const almost = run(
      [
        ...round({ a: bigHand, b: hand('n1'), c: hand('n1') }),
        { type: 'setHand', playerId: 'a', hand: hand('n12', 'n11', 'n6') },
        { type: 'setHand', playerId: 'b', hand: hand('n1') },
        { type: 'setHand', playerId: 'c', hand: hand('n1') },
      ],
      started(),
    )
    const over = reducer(almost, { type: 'finishRound' })
    expect(winners(over.game)).toHaveLength(1)
    const fresh = reducer(over, { type: 'newGame' })
    expect(reducer(fresh, { type: 'undo' }).game).toEqual(over.game)
    expect(winners(reducer(over, { type: 'undo' }).game)).toEqual([])
  })

  it('records no undo step for an action that changes nothing', () => {
    const state = started()
    const same = reducer(state, { type: 'finishRound' })
    expect(same).toBe(state)
  })

  it('does nothing with nothing to undo', () => {
    const state = initialState()
    expect(reducer(state, { type: 'undo' })).toBe(state)
  })

  it('keeps at most 50 undo steps', () => {
    let state = started()
    for (let i = 0; i < 60; i++) {
      state = reducer(state, { type: 'setHand', playerId: 'a', hand: hand(i % 2 ? 'n1' : 'n2') })
    }
    expect(state.past).toHaveLength(50)
  })
})

describe('persistence', () => {
  function memoryStorage(): Storage {
    const data = new Map<string, string>()
    return {
      get length() {
        return data.size
      },
      clear: () => data.clear(),
      getItem: (k) => data.get(k) ?? null,
      key: (i) => [...data.keys()][i] ?? null,
      removeItem: (k) => void data.delete(k),
      setItem: (k, v) => void data.set(k, String(v)),
    }
  }

  it('reads back exactly what it saved, undo history included', () => {
    const state = run(
      [
        ...round({ a: hand('n12', 'x2', 'plus4'), b: bust, c: hand('n0') }),
        { type: 'setHand', playerId: 'b', hand: hand('freeze', 'n3') },
      ],
      started(),
    )
    const storage = memoryStorage()
    save(state, storage)
    const loaded = load(storage)
    expect(loaded).toEqual(state)
    expect(totals(loaded.game)).toEqual(totals(state.game))
    expect(reducer(loaded, { type: 'undo' }).game).toEqual(reducer(state, { type: 'undo' }).game)
  })

  it('stores a version number with the game', () => {
    const stored = JSON.parse(serialize(started()))
    expect(stored.version).toBe(5)
  })

  it('starts fresh from missing, corrupt or unknown data', () => {
    const storage = memoryStorage()
    expect(load(storage)).toEqual(initialState())
    storage.setItem(STORAGE_KEY, '{not json')
    expect(load(storage)).toEqual(initialState())
    expect(deserialize(JSON.stringify({ version: 6, state: started() }))).toBeNull()
    expect(deserialize(JSON.stringify({ version: 1, state: { game: { phase: 'playing' }, past: [] } }))).toBeNull()
  })

  it('rejects hands holding names that are not card classes', () => {
    const state = run([{ type: 'setHand', playerId: 'a', hand: hand('n1') }], started())
    const text = serialize(state).replace('"n1"', '"n99"')
    expect(deserialize(text)).toBeNull()
  })

  it('carries on when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
    } as unknown as Storage
    expect(load(broken)).toEqual(initialState())
    expect(() => save(started(), broken)).not.toThrow()
  })
})

describe('starting a game', () => {
  const players = [
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Ben' },
  ]

  it('begins a fresh game with the camera choice and nothing to undo', () => {
    const old = run(round({ a: hand('n5'), b: hand('n6'), c: hand('n7') }), started())
    const state = reducer(old, { type: 'begin', players, camera: false, id: 'g1', at: 5 })
    expect(state.game).toEqual({
      id: 'g1',
      startedAt: 5,
      phase: 'playing',
      target: 200,
      players,
      rounds: [],
      current: {},
    })
    // Each game gets its own id.
    expect(reducer(old, { type: 'begin', players, camera: false }).game.id).not.toBe(old.game.id)
    expect(state.camera).toBe(false)
    expect(state.past).toEqual([])
  })

  it('needs at least one player', () => {
    const state = initialState()
    expect(reducer(state, { type: 'begin', players: [], camera: true })).toBe(state)
  })
})

describe('the camera choice', () => {
  it('is remembered for the game, and undo leaves it alone', () => {
    let state = run([{ type: 'setHand', playerId: 'a', hand: hand('n5') }], started())
    state = reducer(state, { type: 'setCamera', on: false })
    expect(state.camera).toBe(false)
    expect(state.past).toHaveLength(started().past.length + 1)
    state = reducer(state, { type: 'undo' })
    expect(state.camera).toBe(false)
    expect(state.game.current).toEqual({})
  })

  it('records nothing when it does not change', () => {
    const state = started()
    expect(reducer(state, { type: 'setCamera', on: state.camera })).toBe(state)
  })
})

describe('saving a hand', () => {
  it('finishes the round with its last hand, in one undo step', () => {
    let state = run(
      [
        { type: 'saveHand', playerId: 'a', hand: hand('n5') },
        { type: 'saveHand', playerId: 'b', hand: bust },
      ],
      started(),
    )
    expect(state.game.rounds).toHaveLength(0)
    const before = state
    state = reducer(state, { type: 'saveHand', playerId: 'c', hand: hand('n7') })
    expect(state.game.rounds).toEqual([{ a: hand('n5'), b: bust, c: hand('n7') }])
    expect(state.game.current).toEqual({})
    expect(reducer(state, { type: 'undo' }).game).toEqual(before.game)
  })

  it('changes an earlier round without touching the current one', () => {
    let state = run(round({ a: hand('n5'), b: hand('n6'), c: hand('n7') }), started())
    state = run(
      [
        { type: 'saveHand', playerId: 'a', hand: hand('n1') },
        { type: 'saveHand', playerId: 'b', hand: hand('n12', 'x2'), round: 0 },
      ],
      state,
    )
    expect(state.game.rounds[0]!.b).toEqual(hand('n12', 'x2'))
    expect(state.game.current).toEqual({ a: hand('n1') })
    expect(totals(state.game)).toEqual({ a: 5, b: 24, c: 7 })
  })
})

describe('running totals and turns', () => {
  it('adds the hands already saved this round', () => {
    const state = run(
      [
        ...round({ a: hand('n5'), b: hand('n6'), c: hand('n7') }),
        { type: 'setHand', playerId: 'b', hand: hand('n10') },
      ],
      started(),
    )
    expect(totals(state.game)).toEqual({ a: 5, b: 6, c: 7 })
    expect(runningTotals(state.game)).toEqual({ a: 5, b: 16, c: 7 })
  })

  it('finds the next player still to enter, in seating order and wrapping round', () => {
    const state = run([{ type: 'setHand', playerId: 'b', hand: hand('n10') }], started())
    expect(nextToScore(state.game)?.id).toBe('a')
    expect(nextToScore(state.game, 'a')?.id).toBe('c')
    expect(nextToScore(state.game, 'c')?.id).toBe('a')
    const full = run([{ type: 'setHand', playerId: 'a', hand: hand('n1') }], state)
    expect(nextToScore(full.game, 'c')).toBeUndefined()
    expect(nextToScore(full.game, 'a')?.id).toBe('c')
  })
})

describe('ending a game by hand', () => {
  it('gives the win to the highest running total, partial round included', () => {
    let state = run(
      [
        ...round({ a: hand('n5'), b: hand('n6'), c: hand('n7') }),
        { type: 'setHand', playerId: 'a', hand: hand('n12') },
      ],
      started(),
    )
    state = reducer(state, { type: 'endGame' })
    expect(state.game.phase).toBe('over')
    expect(isOver(state.game)).toBe(true)
    expect(winners(state.game).map((p) => p.id)).toEqual(['a'])
    expect(scoredRounds(state.game)).toEqual([...state.game.rounds, { a: hand('n12') }])
    expect(run([{ type: 'setHand', playerId: 'b', hand: hand('n1') }], state)).toBe(state)
  })

  it('can be undone', () => {
    const state = started()
    const ended = reducer(state, { type: 'endGame' })
    expect(reducer(ended, { type: 'undo' }).game).toEqual(state.game)
  })

  it('does nothing once the game is over or before it starts', () => {
    const over = reducer(started(), { type: 'endGame' })
    expect(reducer(over, { type: 'endGame' })).toBe(over)
    const setup = initialState()
    expect(reducer(setup, { type: 'endGame' })).toBe(setup)
  })
})

describe('saved games from earlier versions', () => {
  // A game as versions 1 and 2 stored it: no target.
  const untargeted = ({ target: _, ...game }: Game) => game
  // Before version 5 players had no person: they read as the one made from
  // their name.
  const people = (g: Game): Game => ({
    ...g,
    players: g.players.map((p) => ({ ...p, person: legacyPersonId(p.name) })),
  })
  const withPeople = (s: AppState): AppState => ({ ...s, game: people(s.game), past: s.past.map(people) })

  it('reads a version 4 save with each player as the person made from their name', () => {
    const state = run([{ type: 'setHand', playerId: 'a', hand: hand('n3') }], started())
    const loaded = deserialize(JSON.stringify({ version: 4, state }))!
    expect(loaded.game.players.map((p) => p.person)).toEqual(state.game.players.map((p) => `n-${p.name.toLowerCase()}`))
    expect(loaded).toEqual(withPeople(state))
  })

  it('reads a version 1 save with the camera off, played to 200', () => {
    const state = run([{ type: 'setHand', playerId: 'a', hand: hand('n3') }], started())
    const v1 = JSON.stringify({ version: 1, state: { game: untargeted(state.game), past: state.past.map(untargeted) } })
    expect(deserialize(v1)).toEqual({ ...withPeople(state), camera: false })
  })

  it('reads a version 2 save as played to 200', () => {
    const state = run([{ type: 'setHand', playerId: 'a', hand: hand('n3') }], started())
    const v2 = JSON.stringify({
      version: 2,
      state: { game: untargeted(state.game), past: state.past.map(untargeted), camera: true },
    })
    const loaded = deserialize(v2)!
    expect(loaded.game.target).toBe(200)
    expect(loaded.past.every((g) => g.target === 200)).toBe(true)
    expect(loaded).toEqual(withPeople(state))
  })

  it('discards a version 2 save without the camera choice, and a version 3 one without a target', () => {
    const state = started()
    expect(deserialize(JSON.stringify({ version: 2, state: { game: state.game, past: state.past } }))).toBeNull()
    const noTarget = { game: untargeted(state.game), past: [], camera: true }
    expect(deserialize(JSON.stringify({ version: 3, state: noTarget }))).toBeNull()
  })

  it('reads a version 3 save: hands as counts of one, busts with no cards', () => {
    const state = run(
      [
        { type: 'setHand', playerId: 'a', hand: hand('n3', 'n7') },
        { type: 'setHand', playerId: 'b', hand: { cards: ['n5', 'n9'], bust: true } },
      ],
      started(),
    )
    const loaded = deserialize(JSON.stringify({ version: 3, state }))!
    expect(loaded.game.current.a).toEqual({ cards: ['n3', 'n7'], bust: false })
    expect(loaded.game.current.b).toEqual({ cards: [], bust: true })
    // The undo history is read the same way.
    expect(loaded.past.at(-1)?.current.a).toEqual({ cards: ['n3', 'n7'], bust: false })
  })

  it('keeps the cards of a bust, a pair as two', () => {
    const state = run(
      [{ type: 'setHand', playerId: 'a', hand: { cards: ['n4', 'n10', 'n10'], bust: true } }],
      started(),
    )
    expect(deserialize(serialize(state))?.game.current.a).toEqual({ cards: ['n4', 'n10', 'n10'], bust: true })
    expect(handScore({ cards: ['n4', 'n10', 'n10'], bust: false })).toBe(0)
  })

  it('gives a game saved without an id one, shared by its undo steps', () => {
    const state = run([{ type: 'setHand', playerId: 'a', hand: hand('n3') }], started())
    const strip = (g: Game) => {
      const { id: _, ...rest } = g
      return rest
    }
    const loaded = deserialize(
      JSON.stringify({ version: 4, state: { ...state, game: strip(state.game), past: state.past.map(strip) } }),
    )!
    expect(loaded.game.id).toMatch(/^g/)
    expect(loaded.past.every((g) => g.id === loaded.game.id)).toBe(true)
  })

  it('reads back a game that was ended by hand', () => {
    const state = reducer(started(), { type: 'endGame' })
    expect(deserialize(serialize(state))).toEqual(state)
  })
})

describe('the target score', () => {
  const players = [
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Ben' },
  ]

  it('ends the game at the target the game was begun with', () => {
    let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 50 })
    expect(state.game.target).toBe(50)
    state = run([{ type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10', 'n9') }], state)
    state = run([{ type: 'saveHand', playerId: 'b', hand: hand('n1') }], state)
    expect(totals(state.game).a).toBe(42)
    expect(isOver(state.game)).toBe(false)
    state = run(
      [
        { type: 'saveHand', playerId: 'a', hand: hand('n8') },
        { type: 'saveHand', playerId: 'b', hand: hand('n1') },
      ],
      state,
    )
    expect(winners(state.game).map((p) => p.id)).toEqual(['a'])
  })

  it('is 200 unless given, and kept by a new game with the same players', () => {
    expect(reducer(initialState(), { type: 'begin', players, camera: false }).game.target).toBe(200)
    const state = reducer(initialState(), { type: 'begin', players, camera: false, target: 300 })
    expect(reducer(state, { type: 'newGame' }).game.target).toBe(300)
  })

  it('reads only whole numbers from 50 to 1000', () => {
    expect(parseTarget('200')).toBe(200)
    expect(parseTarget(' 50 ')).toBe(50)
    expect(parseTarget('1000')).toBe(1000)
    for (const bad of ['49', '1001', '150.5', '1e3', '-200', '', 'abc']) expect(parseTarget(bad)).toBeNull()
  })
})

describe('changing a hand after the game is over', () => {
  // Ana 151 + 52 = 203, Ben 151 + 10 = 161, Cy 1 + 1.
  const big = hand('n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'n6', 'x2', 'plus10')
  function over(): AppState {
    return run(
      [
        { type: 'saveHand', playerId: 'a', hand: big },
        { type: 'saveHand', playerId: 'b', hand: big },
        { type: 'saveHand', playerId: 'c', hand: hand('n1') },
        { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10', 'n9', 'plus10') },
        { type: 'saveHand', playerId: 'b', hand: hand('n10') },
        { type: 'saveHand', playerId: 'c', hand: hand('n1') },
      ],
      started(),
    )
  }

  it('recalculates the winner when the change keeps someone on 200', () => {
    const state = over()
    expect(winners(state.game).map((p) => p.id)).toEqual(['a'])
    const changed = reducer(state, {
      type: 'saveHand',
      playerId: 'b',
      hand: hand('n12', 'n11', 'n10', 'n9', 'n8', 'plus10', 'plus8'),
      round: 1,
    })
    expect(totals(changed.game)).toEqual({ a: 203, b: 219, c: 2 })
    expect(winners(changed.game).map((p) => p.id)).toEqual(['b'])
  })

  it('carries the game on when nobody is on 200 any longer', () => {
    const changed = reducer(over(), { type: 'saveHand', playerId: 'a', hand: hand('n12'), round: 1 })
    expect(isOver(changed.game)).toBe(false)
    expect(changed.game.rounds).toHaveLength(2)
    expect(changed.game.current).toEqual({})
    expect(waitingPlayers(changed.game).map((p) => p.id)).toEqual(['a', 'b', 'c'])
    expect(reducer(changed, { type: 'saveHand', playerId: 'a', hand: hand('n3') }).game.current).toEqual({
      a: hand('n3'),
    })
  })

  it('lets a game ended by hand change a saved hand of its last round, and no other', () => {
    let state = run(
      [
        ...round({ a: hand('n5'), b: hand('n6'), c: hand('n7') }),
        { type: 'saveHand', playerId: 'a', hand: hand('n4') },
      ],
      started(),
    )
    state = reducer(state, { type: 'endGame' })
    expect(winners(state.game).map((p) => p.id)).toEqual(['a'])
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n1') })
    expect(state.game.current.a).toEqual(hand('n1'))
    expect(winners(state.game).map((p) => p.id)).toEqual(['c'])
    expect(reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n9') })).toBe(state)
    state = reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n12'), round: 0 })
    expect(winners(state.game).map((p) => p.id)).toEqual(['b'])
  })
})
