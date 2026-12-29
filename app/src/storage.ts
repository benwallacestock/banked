import { isCardName } from './cards'
import { type AppState, DEFAULT_TARGET, type Game, type Hand, initialState, newGameId, type RoundHands } from './game'
import { legacyPersonId } from './identity'

export const STORAGE_KEY = 'banked:game'
// Bump this when the stored shape changes, and teach load() to read the old one.
// Version 1 had no camera choice; it loads with the camera off. Versions 1
// and 2 had no target score; their games are played to 200. Before version 4
// a hand held each card once and a bust's cards were not kept: a hand's
// cards are now its counts (a card held twice appears twice), so old hands
// read as counts of one and old busts as busts with no cards. Before version
// 5 players had no person id (src/identity.ts): they get the one made from
// their name, as the history and the remembered names do.
export const STORAGE_VERSION = 5

interface StoredV5 {
  version: 5
  state: AppState
}

export function serialize(state: AppState): string {
  const stored: StoredV5 = { version: STORAGE_VERSION, state }
  return JSON.stringify(stored)
}

// Reads a stored game back. Anything unreadable, or written by a version this
// app does not know, gives null rather than a half-valid game.
export function deserialize(text: string | null): AppState | null {
  if (!text) return null
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const { version } = isObject(data) ? data : {}
  if (!isObject(data) || ![1, 2, 3, 4, 5].includes(version as number) || !isObject(data.state)) return null
  const old = version as number
  // Before version 3 a game had no target: it was played to 200. Before
  // version 4 a bust kept no cards (what was stored was not what it busted on).
  const migrate = (g: unknown) => {
    if (!isObject(g)) return g
    const withTarget = old < 3 ? { target: DEFAULT_TARGET, ...g } : g
    const game =
      old < 5 && Array.isArray(withTarget.players)
        ? {
            ...withTarget,
            players: withTarget.players.map((p: unknown) =>
              isObject(p) && typeof p.name === 'string' ? { ...p, person: legacyPersonId(p.name) } : p,
            ),
          }
        : withTarget
    if (old >= 4) return game
    const round = (r: unknown) =>
      isObject(r)
        ? Object.fromEntries(
            Object.entries(r).map(([id, h]) => [id, isObject(h) && h.bust === true ? { ...h, cards: [] } : h]),
          )
        : r
    return {
      ...game,
      rounds: Array.isArray(game.rounds) ? game.rounds.map(round) : game.rounds,
      current: round(game.current),
    }
  }
  const game = migrate(data.state.game)
  const past = Array.isArray(data.state.past) ? data.state.past.map(migrate) : null
  // A game saved before games had ids gets one (its undo steps the same), so
  // the history can name it.
  if (isObject(game) && game.phase !== 'setup' && typeof game.id !== 'string') {
    const id = newGameId()
    game.id = id
    for (const g of past ?? []) if (isObject(g) && typeof g.id !== 'string') g.id = id
  }
  if (!isGame(game) || !past?.every(isGame)) return null
  if (version === 1) return { game, past, camera: false }
  const { camera } = data.state
  if (typeof camera !== 'boolean') return null
  return { game, past, camera }
}

export function load(storage: Storage | undefined = globalThis.localStorage): AppState {
  try {
    return deserialize(storage?.getItem(STORAGE_KEY) ?? null) ?? initialState()
  } catch {
    return initialState()
  }
}

export function save(state: AppState, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(STORAGE_KEY, serialize(state))
  } catch {
    // Storage full or blocked (a private window): the game goes on unsaved.
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isHand(value: unknown): value is Hand {
  return (
    isObject(value) && typeof value.bust === 'boolean' && Array.isArray(value.cards) && value.cards.every(isCardName)
  )
}

function isRound(value: unknown): value is RoundHands {
  return isObject(value) && Object.values(value).every(isHand)
}

function isGame(value: unknown): value is Game {
  return (
    isObject(value) &&
    (value.phase === 'setup' || value.phase === 'playing' || value.phase === 'over') &&
    typeof value.target === 'number' &&
    Number.isInteger(value.target) &&
    value.target > 0 &&
    Array.isArray(value.players) &&
    value.players.every(
      (p) =>
        isObject(p) &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        (p.person === undefined || typeof p.person === 'string'),
    ) &&
    Array.isArray(value.rounds) &&
    value.rounds.every(isRound) &&
    isRound(value.current)
  )
}
