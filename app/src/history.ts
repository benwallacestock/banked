import { type CardName, isCardName } from './cards'
import type { Game, Hand, RoundHands } from './game'
import { legacyPersonId, personOf } from './identity'

// Every finished game on this device: its players, target, every hand with
// its cards, and when it ended. Kept under its own storage key, apart from
// the game in progress, so a history that cannot be read or written never
// costs the game being played. Hands are stored compactly ("!n4 n10 n10" for
// a bust) so a few hundred games fit easily in the browser's storage.

export const HISTORY_KEY = 'banked:history'
// Version 1 had no person ids on its players: they get the one made from
// the name (src/identity.ts).
const VERSION = 2

export interface PastGame {
  id: string
  // When the game ended (or was last changed after it ended), ms since 1970.
  finishedAt: number
  game: Game
  // Sample data added from the phone build's Home, not a game played.
  sample?: true
}

interface StoredGame {
  id: string
  finishedAt: number
  // The game, with each hand written as one string.
  game: Omit<Game, 'rounds' | 'current'> & { rounds: Record<string, string>[]; current: Record<string, string> }
  sample?: true
}

interface StoredHistory {
  version: 2
  // Most recent first.
  games: StoredGame[]
  // Games deleted from the history, so a finished game still on screen is
  // not put back.
  deleted: string[]
}

export function encodeHand(hand: Hand): string {
  return `${hand.bust ? '!' : ''}${hand.cards.join(' ')}`
}

export function decodeHand(text: string): Hand | null {
  const bust = text.startsWith('!')
  const cards = (bust ? text.slice(1) : text).split(' ').filter(Boolean)
  return cards.every(isCardName) ? { cards: cards as CardName[], bust } : null
}

function encodeRound(round: RoundHands): Record<string, string> {
  return Object.fromEntries(Object.entries(round).map(([id, hand]) => [id, encodeHand(hand)]))
}

function decodeRound(round: unknown): RoundHands | null {
  if (typeof round !== 'object' || round === null) return null
  const out: RoundHands = {}
  for (const [id, text] of Object.entries(round)) {
    const hand = typeof text === 'string' ? decodeHand(text) : null
    if (!hand) return null
    out[id] = hand
  }
  return out
}

function decodeGame(stored: StoredGame): PastGame | null {
  const g = stored.game
  if (!g || !Array.isArray(g.players) || !Array.isArray(g.rounds) || typeof g.target !== 'number') return null
  const rounds = g.rounds.map(decodeRound)
  const current = decodeRound(g.current ?? {})
  if (rounds.some((r) => r === null) || !current) return null
  return {
    id: stored.id,
    finishedAt: stored.finishedAt,
    game: { ...g, rounds: rounds as RoundHands[], current },
    ...(stored.sample ? { sample: true as const } : {}),
  }
}

function read(storage: Storage | undefined): StoredHistory {
  const empty: StoredHistory = { version: VERSION, games: [], deleted: [] }
  try {
    const data = JSON.parse(storage?.getItem(HISTORY_KEY) ?? 'null') as
      | (Omit<StoredHistory, 'version'> & { version: number })
      | null
    if ((data?.version !== 1 && data?.version !== VERSION) || !Array.isArray(data.games)) return empty
    const games = data.version === 1 ? data.games.map(withPeople) : data.games
    return { version: VERSION, games, deleted: Array.isArray(data.deleted) ? data.deleted : [] }
  } catch {
    return empty
  }
}

// A version 1 game's players, each as the person made from their name.
function withPeople(stored: StoredGame): StoredGame {
  if (!stored?.game || !Array.isArray(stored.game.players)) return stored
  return {
    ...stored,
    game: {
      ...stored.game,
      players: stored.game.players.map((p) =>
        typeof p?.name === 'string' ? { ...p, person: p.person ?? legacyPersonId(p.name) } : p,
      ),
    },
  }
}

// Rewrites version 1 as version 2, once.
export function migrateHistory(storage: Storage | undefined) {
  try {
    if ((JSON.parse(storage?.getItem(HISTORY_KEY) ?? 'null') as { version?: number } | null)?.version === 1)
      write(storage, read(storage))
  } catch {
    // Unreadable: left alone, and read as empty.
  }
}

// Every game's players who are this person (or, merging, the first person)
// take the new person and name.
function follow(storage: Storage | undefined, from: string, to: string, name: string) {
  const history = read(storage)
  let changed = false
  const games = history.games.map((g) => {
    if (!g.game.players.some((p) => personOf(p) === from)) return g
    changed = true
    return {
      ...g,
      game: { ...g.game, players: g.game.players.map((p) => (personOf(p) === from ? { ...p, person: to, name } : p)) },
    }
  })
  if (changed) write(storage, { ...history, games })
}

export function renameInHistory(storage: Storage | undefined, person: string, name: string) {
  follow(storage, person, person, name)
}

export function mergeInHistory(storage: Storage | undefined, from: string, to: string, name: string) {
  follow(storage, from, to, name)
}

// False when the browser would not store it (full, or blocked).
function write(storage: Storage | undefined, history: StoredHistory): boolean {
  try {
    storage?.setItem(HISTORY_KEY, JSON.stringify(history))
    return true
  } catch {
    return false
  }
}

// The finished games, most recent first. Any game that cannot be read is
// left out rather than failing the rest.
export function loadHistory(storage: Storage | undefined): PastGame[] {
  return read(storage)
    .games.map(decodeGame)
    .filter((g): g is PastGame => g !== null)
    .sort((a, b) => b.finishedAt - a.finishedAt)
}

export function findGame(storage: Storage | undefined, id: string): PastGame | undefined {
  return loadHistory(storage).find((g) => g.id === id)
}

// Adds a finished game, or updates it when a hand was changed after it
// ended; a game deleted from the history stays deleted.
export function recordGame(storage: Storage | undefined, game: Game, at = Date.now()): boolean {
  if (!game.id) return false
  const history = read(storage)
  if (history.deleted.includes(game.id)) return false
  const old = history.games.find((g) => g.id === game.id)
  const stored: StoredGame = {
    id: game.id,
    finishedAt: old?.finishedAt ?? at,
    game: { ...game, rounds: game.rounds.map(encodeRound), current: encodeRound(game.current) },
  }
  if (old && JSON.stringify(old) === JSON.stringify(stored)) return true
  const games = old ? history.games.map((g) => (g.id === game.id ? stored : g)) : [stored, ...history.games]
  return write(storage, { ...history, games })
}

// A game that is no longer finished (an undo, or a hand changed so that
// nobody is on the target): out of the history until it ends again.
export function unrecordGame(storage: Storage | undefined, id: string) {
  const history = read(storage)
  if (!history.games.some((g) => g.id === id)) return
  write(storage, { ...history, games: history.games.filter((g) => g.id !== id) })
}

// The player deleted it: gone, and not put back.
export function deleteGame(storage: Storage | undefined, id: string) {
  const history = read(storage)
  write(storage, {
    ...history,
    games: history.games.filter((g) => g.id !== id),
    deleted: [...history.deleted.filter((d) => d !== id), id],
  })
}

// Sample games, marked as such, for comparing screens with a history (the
// phone build's Home). One already there is left as it is.
export function addSampleGames(storage: Storage | undefined, games: readonly PastGame[]): boolean {
  const history = read(storage)
  const have = new Set(history.games.map((g) => g.id))
  const fresh: StoredGame[] = games
    .filter((g) => !have.has(g.id))
    .map((g) => ({
      id: g.id,
      finishedAt: g.finishedAt,
      game: { ...g.game, rounds: g.game.rounds.map(encodeRound), current: encodeRound(g.game.current) },
      sample: true,
    }))
  const sampleIds = new Set(games.map((g) => g.id))
  return write(storage, {
    ...history,
    games: [...fresh, ...history.games],
    deleted: history.deleted.filter((id) => !sampleIds.has(id)),
  })
}

// Takes out every sample game, and nothing else.
export function removeSampleGames(storage: Storage | undefined) {
  const history = read(storage)
  const samples = new Set(history.games.filter((g) => g.sample).map((g) => g.id))
  write(storage, {
    ...history,
    games: history.games.filter((g) => !g.sample),
    deleted: history.deleted.filter((id) => !samples.has(id)),
  })
}
