// A capture's label is the hand as saved (recorder.ts). A hand changed later
// (Change a hand, or a saved hand reopened) left its captures with the old
// cards, and so wrong as training labels. Phone mode keeps, on the device,
// which captures each saved hand had, and a change to that hand's cards
// labels them again, marked edited.

import { useEffect, useRef } from 'react'
import type { CardName } from '../cards'
import type { Game, Hand } from '../game'
import { CaptureUploader } from './capture'

export const HAND_CAPTURES_KEY = 'banked:hand-captures'
// Hands remembered; older ones are forgotten.
const MAX_HANDS = 500

// A hand's place in a game: the round's index (this round's is the number of
// rounds finished, as it will be once it closes) and the player.
export function handKey(gameId: string | undefined, round: number, playerId: string): string {
  return `${gameId ?? 'game'}/${round}/${playerId}`
}

type Remembered = Record<string, string[]>

function read(storage: Storage | undefined): Remembered {
  try {
    return JSON.parse(storage?.getItem(HAND_CAPTURES_KEY) ?? '{}') as Remembered
  } catch {
    return {}
  }
}

export function rememberCaptures(storage: Storage | undefined, hand: string, ids: readonly string[]): void {
  if (ids.length === 0) return
  const all = read(storage)
  all[hand] = [...new Set([...(all[hand] ?? []), ...ids])]
  const keys = Object.keys(all)
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_HANDS))) delete all[old]
  try {
    storage?.setItem(HAND_CAPTURES_KEY, JSON.stringify(all))
  } catch {
    // Storage full or refused: this hand's captures keep their first label.
  }
}

// The hands whose cards or bust changed between two states of a game, with
// their new cards: not hands saved for the first time, nor a round closing.
export function changedHands(before: Game, after: Game): { hand: string; saved: Hand }[] {
  if (!after.id || before.id !== after.id) return []
  const rounds = (g: Game) => [...g.rounds, g.current]
  const old = rounds(before)
  const changed: { hand: string; saved: Hand }[] = []
  rounds(after).forEach((round, i) => {
    for (const [playerId, saved] of Object.entries(round)) {
      const was = old[i]?.[playerId]
      if (!was || !saved) continue
      if (was.bust !== saved.bust || [...was.cards].sort().join() !== [...saved.cards].sort().join())
        changed.push({ hand: handKey(after.id, i, playerId), saved })
    }
  })
  return changed
}

export function relabelCaptures(
  storage: Storage | undefined,
  hand: string,
  cards: CardName[],
  bust: boolean,
  update: (id: string, patch: { label: { cards: CardName[]; bust: boolean }; edited: true }) => void,
): number {
  const ids = read(storage)[hand] ?? []
  for (const id of ids) update(id, { label: { cards, bust }, edited: true })
  return ids.length
}

let uploader: CaptureUploader | null = null

// Phone mode: relabels the captures of every hand changed after its save.
export function useRelabelChangedHands(game: Game, storage: Storage | undefined): void {
  const before = useRef(game)
  useEffect(() => {
    const was = before.current
    before.current = game
    if (import.meta.env.MODE !== 'phone' || was === game) return
    for (const { hand, saved } of changedHands(was, game)) {
      uploader ??= new CaptureUploader(import.meta.env.BASE_URL, () => {})
      relabelCaptures(storage, hand, saved.cards, saved.bust, (id, patch) => uploader?.update(id, patch))
    }
  }, [game, storage])
}
