import { type CardName, NUMBER_CARDS } from './cards'
import { type Action, type AppState, type Hand, initialState, isOver, reducer } from './game'
import { addSampleGames, type PastGame, removeSampleGames } from './history'
import { legacyPersonId } from './identity'
import { addSampleNames, removeSampleNames } from './names'

// Sample finished games for the phone build's Home, so its looks can be
// compared before any real game has ended. Played through the real reducer
// from a fixed seed, so every game is valid and the same each time; every
// game and name it adds is marked, so removing them leaves real play alone.

const REGULARS = ['Maya', 'Tom', 'Priya', 'Jon', 'Aiko']
const OCCASIONAL = ['Lena', 'Sam']

// Who plays each game, the target or a fixed number of rounds, and how many
// days ago it ended.
const GAMES: { players: string[]; target?: number; fixedRounds?: number; daysAgo: number }[] = [
  { players: ['Maya', 'Tom', 'Priya', 'Jon'], target: 150, daysAgo: 2 },
  { players: ['Tom', 'Aiko'], target: 100, daysAgo: 4 },
  { players: ['Priya', 'Jon', 'Aiko', 'Maya', 'Lena'], fixedRounds: 5, daysAgo: 7 },
  { players: ['Maya', 'Tom', 'Priya'], target: 150, daysAgo: 10 },
  { players: ['Jon', 'Aiko', 'Sam', 'Maya', 'Tom', 'Priya'], target: 120, daysAgo: 13 },
  { players: ['Aiko', 'Priya', 'Tom'], target: 120, daysAgo: 17 },
  { players: ['Maya', 'Jon', 'Lena', 'Tom'], target: 150, daysAgo: 21 },
  { players: ['Tom', 'Maya', 'Aiko', 'Priya', 'Jon'], target: 120, daysAgo: 26 },
]

const MAX_ROUNDS = 7
const DAY = 24 * 60 * 60 * 1000

// A small seeded generator (mulberry32).
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// One player's hand for a round: different numbers (sometimes seven), now
// and then a plus card, ×2 or an action card, and about one in five a bust
// on a second copy of a number already held.
function deal(next: () => number): Hand {
  const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!
  const sevens = next() < 0.06
  const count = sevens ? 7 : 2 + Math.floor(next() * 4)
  const numbers = new Set<CardName>()
  while (numbers.size < count) numbers.add(pick(NUMBER_CARDS))
  const cards: CardName[] = [...numbers]
  if (next() < 0.35) cards.push(pick(['plus2', 'plus4', 'plus6', 'plus8', 'plus10'] as const))
  if (next() < 0.12) cards.push('x2')
  if (next() < 0.15) cards.push(pick(['freeze', 'flip_three', 'second_chance'] as const))
  if (!sevens && next() < 0.2) {
    // The card that bust it: a second copy of a number in the hand (not 0 or 1).
    const repeatable = [...numbers].filter((c) => c !== 'n0' && c !== 'n1')
    if (repeatable.length > 0) return { cards: [...cards, pick(repeatable)], bust: true }
  }
  return { cards, bust: false }
}

// person gives each name's person id: the one remembered under it.
export function sampleGames(now = Date.now(), person: (name: string) => string = legacyPersonId): PastGame[] {
  const next = random(7)
  return GAMES.map((spec, g) => {
    const id = `sample-${g + 1}`
    const players = spec.players.map((name) => ({ id: `${id}-${name.toLowerCase()}`, name, person: person(name) }))
    const at = now - spec.daysAgo * DAY
    let state: AppState = reducer(initialState(), {
      type: 'begin',
      players,
      camera: false,
      target: spec.target,
      fixedRounds: spec.fixedRounds,
      id,
      at: at - 40 * 60 * 1000,
    })
    const act = (action: Action) => {
      state = reducer(state, action)
    }
    while (!isOver(state.game) && state.game.rounds.length < MAX_ROUNDS) {
      for (const p of players) act({ type: 'saveHand', playerId: p.id, hand: deal(next) })
    }
    // A game still short of the target after seven rounds was ended by hand.
    if (!isOver(state.game)) act({ type: 'endGame' })
    return { id, finishedAt: at, game: state.game, sample: true as const }
  })
}

export const SAMPLE_NAMES = [...REGULARS, ...OCCASIONAL]

// The sample people first, so the games carry their ids (a real Maya
// already remembered stays the one Maya).
export function addSampleData(storage: Storage | undefined, now = Date.now()) {
  const people = addSampleNames(storage, SAMPLE_NAMES)
  const ids = new Map(SAMPLE_NAMES.map((name, i) => [name, people[i]?.id ?? legacyPersonId(name)]))
  addSampleGames(
    storage,
    sampleGames(now, (name) => ids.get(name) ?? legacyPersonId(name)),
  )
}

export function removeSampleData(storage: Storage | undefined) {
  removeSampleGames(storage)
  removeSampleNames(storage)
}
