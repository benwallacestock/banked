import { createContext, type ReactNode, useContext, useEffect, useReducer, useRef, useState } from 'react'
import type { CardName } from '../cards'
import { type Action, type AppState, isOver, type Player, reducer } from '../game'
import { recordGame, unrecordGame } from '../history'
import { migratePeople } from '../people'
import { load, save } from '../storage'
import { keepScores } from './persist'

// A hand's keys not yet saved, kept while the round lasts so that moving to
// another player and back keeps them.
export interface Draft {
  // The keys' counts, each card as many times as it is held.
  cards: CardName[]
  // Keys the player tapped (the scan leaves them alone).
  touched: CardName[]
}

interface GameContextValue {
  state: AppState
  dispatch: (action: Action) => void
  // Unsaved hands by player id, for the round being entered.
  drafts: Map<string, Draft>
  // The device's storage, for what is kept beside the game (names, history).
  storage: Storage | undefined
  // Setup as it was left, so backing out and straight back in keeps the
  // names typed; cleared when a game starts.
  setupDraft: { current: SetupDraft | null }
  // The cards of the hand last saved from a scan: they may still lie on the
  // table when the next player's hand opens from the round screen, and the
  // scan must not lock on them (ScanSession.holdAfter). Cleared when a game
  // starts.
  heldCards: { current: CardName[] | null }
}

export interface SetupDraft {
  players: Player[]
  camera: boolean
  targetText: string
  fixed: boolean
  roundsText: string
  bonus: number
}

const GameContext = createContext<GameContextValue | null>(null)

// Holds the game for every screen, saved on the device after every change.
// The drafts live in memory only, and are dropped when a round ends or a
// game starts.
export function GameProvider({ storage, children }: { storage?: Storage; children: ReactNode }) {
  // Once: the remembered names and the history get their person ids (the
  // game gets them as it loads).
  useState(() => migratePeople(storage ?? deviceStorage()))
  const [state, dispatch] = useReducer(reducer, storage, load)
  useEffect(() => save(state, storage), [state, storage])
  // A game that ends goes into the device's history, and comes out again if
  // an undo or a changed hand means it has not ended after all.
  const device = storage ?? deviceStorage()
  const wasOver = useRef<{ id: string | undefined; over: boolean } | null>(null)
  useEffect(() => {
    const { game } = state
    const over = isOver(game)
    if (game.id && over) recordGame(device, game)
    else if (game.id && (wasOver.current === null || (wasOver.current.over && wasOver.current.id === game.id)))
      unrecordGame(device, game.id)
    wasOver.current = { id: game.id, over }
  }, [state, device])
  const drafts = useRef({ round: '', hands: new Map<string, Draft>() })
  const setupDraft = useRef<SetupDraft | null>(null)
  const heldCards = useRef<CardName[] | null>(null)
  const round = `${state.game.phase}:${state.game.rounds.length}`
  if (drafts.current.round !== round) drafts.current = { round, hands: new Map() }
  const act = (action: Action) => {
    if (action.type === 'begin' || action.type === 'newGame' || action.type === 'discardGame') {
      drafts.current.hands.clear()
      setupDraft.current = null
      heldCards.current = null
    }
    dispatch(action)
    if (action.type === 'saveHand') keepScores()
  }
  return (
    <GameContext value={{ state, dispatch: act, drafts: drafts.current.hands, storage: device, setupDraft, heldCards }}>
      {children}
    </GameContext>
  )
}

export function useGame(): GameContextValue {
  const value = useContext(GameContext)
  if (!value) throw new Error('useGame needs a GameProvider')
  return value
}

// The browser's storage, or none where reading it throws (some private windows).
export function deviceStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}
