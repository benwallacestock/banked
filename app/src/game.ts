import type { CardName } from './cards'
import { personOf } from './identity'
import { scoreHand } from './scoring'

// The score a game is played to: set in setup, 200 unless changed, and 200
// for games saved before it could be set.
export const DEFAULT_TARGET = 200
export const MIN_TARGET = 50
export const MAX_TARGET = 1000

// A whole number from MIN_TARGET to MAX_TARGET, or null.
export function parseTarget(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null
  const n = Number(text.trim())
  return n >= MIN_TARGET && n <= MAX_TARGET ? n : null
}
const UNDO_LIMIT = 50

export interface Player {
  // This game's id for the player: the rounds are keyed by it.
  id: string
  name: string
  // The person across games (src/identity.ts); older data has none, and
  // reads it from the name.
  person?: string
}

// What one player banked in one round. A scan and tap entry both produce this.
export interface Hand {
  cards: CardName[]
  bust: boolean
}

export type RoundHands = Record<string, Hand>

export interface Game {
  // Names this game in the device's history; set when play starts. Games
  // saved before there was a history get one when they load.
  id?: string
  // When play started, ms since 1970.
  startedAt?: number
  // 'over' is a game ended by hand before anyone reached the target.
  phase: 'setup' | 'playing' | 'over'
  // The score that ends the game at the end of a round.
  target: number
  // Game rules beyond the target, set in setup. A fixed number of rounds:
  // the game ends after that many, highest total winning, and the target
  // plays no part. Left out, play goes on until someone reaches the target.
  fixedRounds?: number
  // The seven-number bonus, 0 to 30 in steps of 5; 15 when left out.
  sevenBonus?: number
  players: Player[]
  // Finished rounds, oldest first.
  rounds: RoundHands[]
  // The round being entered; a player missing here has not been entered yet.
  current: RoundHands
}

export interface AppState {
  game: Game
  // Earlier games, most recent last, for undo.
  past: Game[]
  // Whether the entry screen shows the camera. Setup sets it for a new game,
  // and the toggle on the entry screen changes it for the rest of the game.
  // Undo leaves it alone.
  camera: boolean
}

export type Action =
  | { type: 'addPlayer'; id: string; name: string }
  | { type: 'renamePlayer'; id: string; name: string }
  | { type: 'movePlayer'; id: string; by: -1 | 1 }
  | { type: 'removePlayer'; id: string }
  | { type: 'startGame' }
  // round is the index of a finished round to edit; leave it out for the current round.
  | { type: 'setHand'; playerId: string; hand: Hand; round?: number }
  | { type: 'clearHand'; playerId: string }
  | { type: 'finishRound' }
  | { type: 'newGame' }
  | { type: 'changePlayers' }
  | { type: 'undo' }
  // Starts a fresh game with these players, with nothing to undo.
  | {
      type: 'begin'
      players: Player[]
      camera: boolean
      target?: number
      fixedRounds?: number
      sevenBonus?: number
      id?: string
      at?: number
    }
  // Sets a hand like setHand, and finishes the round in the same undo step
  // when that was its last hand.
  | { type: 'saveHand'; playerId: string; hand: Hand; round?: number }
  // Every player not yet scored this round busts, with no cards, and the
  // round ends: one step for undo.
  | { type: 'bustRest' }
  // Ends the game before anyone reaches the target.
  | { type: 'endGame' }
  // Throws the game in progress away: nothing saved, nothing to undo.
  | { type: 'discardGame' }
  | { type: 'setCamera'; on: boolean }
  // A person renamed, or merged into another, from their player page: the
  // game and its undo steps follow, with no undo step of its own.
  | { type: 'renamePerson'; person: string; name: string }
  | { type: 'mergePerson'; from: string; to: string; name: string }

export function emptyGame(players: Player[] = [], target = DEFAULT_TARGET): Game {
  return { phase: 'setup', target, players, rounds: [], current: {} }
}

export function initialState(): AppState {
  return { game: emptyGame(), past: [], camera: true }
}

export function newGameId(): string {
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export function newPlayerId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

// A hand's score under a game's rules (the seven-number bonus it plays with).
export function handScore(hand: Hand, game?: Pick<Game, 'sevenBonus'>): number {
  return scoreHand(hand.cards, { bust: hand.bust, bonus: sevenBonus(game) }).score
}

export const DEFAULT_SEVEN_BONUS = 15
export const MAX_FIXED_ROUNDS = 20

export function sevenBonus(game?: Pick<Game, 'sevenBonus'>): number {
  return game?.sevenBonus ?? DEFAULT_SEVEN_BONUS
}

export function totals(game: Game): Record<string, number> {
  const result: Record<string, number> = {}
  for (const p of game.players) result[p.id] = 0
  for (const round of game.rounds) {
    for (const p of game.players) {
      const hand = round[p.id]
      if (hand) result[p.id] = (result[p.id] ?? 0) + handScore(hand, game)
    }
  }
  return result
}

// Totals with the hands already saved in the round being entered.
export function runningTotals(game: Game): Record<string, number> {
  const result = totals(game)
  for (const p of game.players) {
    const hand = game.current[p.id]
    if (hand) result[p.id] = (result[p.id] ?? 0) + handScore(hand, game)
  }
  return result
}

// The rounds that count towards the result: the finished ones, and the round
// that was being entered when a game was ended by hand.
export function scoredRounds(game: Game): RoundHands[] {
  const partial = game.phase === 'over' && Object.keys(game.current).length > 0
  return partial ? [...game.rounds, game.current] : game.rounds
}

// The winners once a finished round leaves anyone on the target or more: the highest
// total wins, and a shared highest total is a shared win. A game ended by hand
// goes to the highest running total. Empty while play goes on.
export function winners(game: Game): Player[] {
  if (game.phase === 'over') {
    const t = runningTotals(game)
    const best = Math.max(...game.players.map((p) => t[p.id] ?? 0))
    return game.players.filter((p) => t[p.id] === best)
  }
  if (game.phase !== 'playing' || game.rounds.length === 0) return []
  const t = totals(game)
  const best = Math.max(...game.players.map((p) => t[p.id] ?? 0))
  // A fixed number of rounds ends after the last of them; otherwise the end of
  // a round with someone on the target ends it.
  if (game.fixedRounds ? game.rounds.length < game.fixedRounds : best < game.target) return []
  return game.players.filter((p) => t[p.id] === best)
}

export function isOver(game: Game): boolean {
  return winners(game).length > 0
}

export function waitingPlayers(game: Game): Player[] {
  return game.players.filter((p) => !game.current[p.id])
}

// The next player in seating order, after the one given, whose hand for this
// round is still to be entered; undefined when everyone else is entered.
export function nextToScore(game: Game, afterId?: string): Player | undefined {
  const at = afterId === undefined ? -1 : game.players.findIndex((p) => p.id === afterId)
  const n = game.players.length
  for (let step = 1; step <= n; step++) {
    const player = game.players[(at + step + n) % n]!
    if (player.id !== afterId && !game.current[player.id]) return player
  }
  return undefined
}

export function canFinishRound(game: Game): boolean {
  return game.phase === 'playing' && !isOver(game) && game.players.length > 0 && waitingPlayers(game).length === 0
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'undo': {
      const previous = state.past[state.past.length - 1]
      if (!previous) return state
      return { ...state, game: previous, past: state.past.slice(0, -1) }
    }
    case 'begin': {
      if (action.players.length === 0) return state
      const target = action.target ?? DEFAULT_TARGET
      const game: Game = {
        id: action.id ?? newGameId(),
        startedAt: action.at ?? Date.now(),
        phase: 'playing',
        target,
        ...(action.fixedRounds ? { fixedRounds: action.fixedRounds } : {}),
        ...(action.sevenBonus !== undefined && action.sevenBonus !== DEFAULT_SEVEN_BONUS
          ? { sevenBonus: action.sevenBonus }
          : {}),
        players: action.players,
        rounds: [],
        current: {},
      }
      return { game, past: [], camera: action.camera }
    }
    case 'discardGame': {
      const { game } = state
      if (game.phase !== 'playing' || isOver(game)) return state
      return { game: emptyGame(), past: [], camera: state.camera }
    }
    case 'setCamera':
      return state.camera === action.on ? state : { ...state, camera: action.on }
    case 'renamePerson':
    case 'mergePerson': {
      const from = action.type === 'renamePerson' ? action.person : action.from
      const to = action.type === 'renamePerson' ? action.person : action.to
      const follow = (g: Game): Game =>
        g.players.some((p) => personOf(p) === from)
          ? {
              ...g,
              players: g.players.map((p) => (personOf(p) === from ? { ...p, person: to, name: action.name } : p)),
            }
          : g
      const game = follow(state.game)
      if (game === state.game) return state
      return { ...state, game, past: state.past.map(follow) }
    }
  }
  const next = applyAction(state.game, action)
  if (next === state.game) return state
  return { ...state, game: next, past: [...state.past, state.game].slice(-UNDO_LIMIT) }
}

// Returns the same game object when the action changes nothing, so that no
// undo step is recorded for it.
function applyAction(
  game: Game,
  action: Exclude<Action, { type: 'undo' | 'begin' | 'discardGame' | 'setCamera' | 'renamePerson' | 'mergePerson' }>,
): Game {
  switch (action.type) {
    case 'addPlayer': {
      if (game.phase !== 'setup') return game
      const name = action.name.trim() || `Player ${game.players.length + 1}`
      return { ...game, players: [...game.players, { id: action.id, name }] }
    }
    case 'renamePlayer': {
      const name = action.name.trim()
      const player = game.players.find((p) => p.id === action.id)
      if (!player || !name || player.name === name) return game
      return {
        ...game,
        players: game.players.map((p) => (p.id === action.id ? { ...p, name } : p)),
      }
    }
    case 'movePlayer': {
      const from = game.players.findIndex((p) => p.id === action.id)
      const to = from + action.by
      if (from < 0 || to < 0 || to >= game.players.length) return game
      const players = [...game.players]
      const [moved] = players.splice(from, 1)
      players.splice(to, 0, moved!)
      return { ...game, players }
    }
    case 'removePlayer': {
      if (game.phase !== 'setup') return game
      if (!game.players.some((p) => p.id === action.id)) return game
      return { ...game, players: game.players.filter((p) => p.id !== action.id) }
    }
    case 'startGame': {
      if (game.phase !== 'setup' || game.players.length === 0) return game
      return { ...game, id: newGameId(), startedAt: Date.now(), phase: 'playing', rounds: [], current: {} }
    }
    case 'setHand': {
      if (game.phase === 'setup') return game
      if (!game.players.some((p) => p.id === action.playerId)) return game
      const hand: Hand = { cards: [...action.hand.cards], bust: action.hand.bust }
      if (action.round === undefined) {
        // Once a round has ended the game, its next round takes no hands; a
        // game ended by hand lets its last round's saved hands be changed.
        if (game.phase === 'playing' && isOver(game)) return game
        if (game.phase === 'over' && !game.current[action.playerId]) return game
        return { ...game, current: { ...game.current, [action.playerId]: hand } }
      }
      const round = game.rounds[action.round]
      if (!round) return game
      const rounds = [...game.rounds]
      rounds[action.round] = { ...round, [action.playerId]: hand }
      return { ...game, rounds }
    }
    case 'saveHand': {
      const next = applyAction(game, { ...action, type: 'setHand' })
      if (action.round !== undefined || !canFinishRound(next)) return next
      return applyAction(next, { type: 'finishRound' })
    }
    case 'bustRest': {
      if (game.phase !== 'playing' || isOver(game)) return game
      const waiting = waitingPlayers(game)
      if (waiting.length === 0) return game
      const current = { ...game.current }
      for (const p of waiting) current[p.id] = { cards: [], bust: true }
      return applyAction({ ...game, current }, { type: 'finishRound' })
    }
    case 'endGame': {
      if (game.phase !== 'playing' || isOver(game)) return game
      return { ...game, phase: 'over' }
    }
    case 'clearHand': {
      if (!game.current[action.playerId]) return game
      const current = { ...game.current }
      delete current[action.playerId]
      return { ...game, current }
    }
    case 'finishRound': {
      if (!canFinishRound(game)) return game
      return { ...game, rounds: [...game.rounds, game.current], current: {} }
    }
    case 'newGame': {
      if (game.players.length === 0) return game
      return {
        id: newGameId(),
        startedAt: Date.now(),
        phase: 'playing',
        target: game.target,
        ...rules(game),
        players: game.players,
        rounds: [],
        current: {},
      }
    }
    case 'changePlayers': {
      return { ...emptyGame(game.players, game.target), ...rules(game) }
    }
  }
}

// The rules a game was set up with, beyond its target, for the next one.
export function rules(game: Game): Pick<Game, 'fixedRounds' | 'sevenBonus'> {
  return {
    ...(game.fixedRounds ? { fixedRounds: game.fixedRounds } : {}),
    ...(game.sevenBonus !== undefined ? { sevenBonus: game.sevenBonus } : {}),
  }
}
