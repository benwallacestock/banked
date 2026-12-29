// One hand's scan, frame by frame: the card tracks, the hand read from them
// and the lock: the old scan page's per-result step, here so the entry
// screen and the replay tests share it; the rules themselves live in
// tracks.ts and hand.ts.

import { CARDS, type CardName } from '../cards'
import { scoreHand } from '../scoring'
import type { Detection, Rect } from './detect'
import {
  boxGap,
  DEFAULT_HAND_OPTIONS,
  describeRepeats,
  type HandOptions,
  hiddenBlocker,
  LOCK_HOLD_MS,
  type LockTrack,
  lockBlockers,
  lockHold,
  MAX_GAP,
  repeatedNumbers,
  stableHand,
  stepLock,
} from './hand'
import { type PictureHint, type PictureQuality, PictureWatch } from './quality'
import { easeTracks, holdFlags, type TickLook, type Track, tickLook, trackDetection, updateTracks } from './tracks'

export const DEFAULT_THRESHOLD = 0.5
// A card box this close to the edge of what the model sees (in model input
// pixels) may be cut off, so the hand will not lock.
export const EDGE_MARGIN_INPUT_PX = 4

// The lock rules, as options so the replay harness (harness.ts) can compare
// variants; the defaults are the page's rules.
export interface ScanRules {
  hand: HandOptions
  // A card read at the threshold this frame but not counted yet (a card
  // counts on its second frame), lying within MAX_GAP card widths of the
  // hand, holds the lock: the read it appears in may not lock without it.
  // At 8 reads a second the half-second hold is four reads, and a card that
  // glare had hidden could turn up in the very read that locked: at 21:38:34
  // on 18 December the +4 was first read, at 0.69, in the lock frame, and the
  // hand locked as 12 and Freeze. Replaying that night's hands at 8 a second
  // (harness.replay.test.ts, 20 runs a hand), this cuts wrong locks from 31
  // to 22 of 1,860 runs of the train hands and 42 to 38 of 600 of the test
  // hands on real-v8's reads (116 to 113 and 183 to 179 on the phone's), with
  // the same median and p90 time to lock.
  pendingHold: boolean
  // A badly smeared frame read just after sharper ones is left out
  // (quality.ts): the hand is built from the still moments instead of
  // flickering with each smear. Replaying the 44 labelled frames of 18
  // December with each read drawn from darkened and smeared copies (19
  // December's mix: 10% sharp, 40% smeared 8 px, 30% 12 px, 20% 20 px; 5 a
  // second, 20 runs each), hands that never locked fall from 22.0% to 17.5%
  // and the p90 time to lock from 4.2 to 3.6 s, with wrong locks 14.5% and
  // 15.5%; with a steadier hand (30/40/20/10) never 16.9% to 14.0%, wrong
  // 9.8% to 9.2%. The captures of both nights replay the same with it or
  // without it (no frame there is smeared that badly after a sharp one).
  pictureGate: boolean
  // After a save, a view of only part of the saved hand (fewer cards, none it
  // lacked) lets go of the hold once it has read as the same cards for this
  // long, then locks after the usual hold: about 1.5 s in all. Before, only an
  // empty view or a card the saved hand lacked let go, so on 19 December a
  // hand of 10 and 11 after 10 11 12 read steadily for 16 s and never locked.
  // A hand being picked up card by card changes before it has held. In the
  // captures of 14, 18 and 19 December, frames reading part of the last hand
  // were the next player's whole hand 3 times (12 12 after 9 12 12 +4, 9 11
  // 11, and 10 11), all stuck under the old rule, and the last hand's cards
  // with some unread once for long enough to lock (21:41:24 on 18 December,
  // 0 5 9 11 12 of 0 5 5 9 11 12 Flip three, the same two reads 3 s apart):
  // a wrong lock the player sees before tapping to save. The replay harness
  // cannot show this rule: it starts each hand after an empty read, which
  // lets go of the hold either way. null: the old rule.
  subsetRelease: number | null
}

export const SUBSET_RELEASE_MS = 1000

export const DEFAULT_RULES: ScanRules = {
  hand: DEFAULT_HAND_OPTIONS,
  pendingHold: true,
  pictureGate: true,
  subsetRelease: SUBSET_RELEASE_MS,
}

export interface ScanReading {
  // The hand's tracks (one card each), the cards left out as apart from it,
  // and the unsure ones that may be hidden under the hand and hold the lock.
  hand: Track[]
  left: Track[]
  hidden: Track[]
  // Number cards seen twice in the hand when they make it a bust: none when
  // the hand's Second chance covers them (scoring.ts), and such a hand locks
  // and saves as a scored hand. A bust locks after the longer hold hand.ts
  // gives a possible bust (lockHold), as a bust.
  repeats: { value: number; count: number }[]
  // The cards in view are still those of the hand just saved: no lock until
  // the view changes (holdAfter). savedPart: they are only part of it, and
  // will be taken as a new hand once they hold (ScanRules.subsetRelease).
  sameAsSaved: boolean
  savedPart: boolean
  // Cards left out as apart from the hand that are another copy of a number
  // in it: the locked screen names them and offers to count them.
  apartCopies: CardName[]
  // Cards read at the threshold beside the hand but not counted yet: they
  // hold the lock (ScanRules.pendingHold).
  pending: Track[]
  // Why the hand may not lock yet; empty when it may.
  blockers: string[]
  locked: boolean
  // The share of the hold done.
  progress: number
  // The picture has stayed smeared (or dark and smeared): why nothing reads.
  picture: PictureHint
}

export const EMPTY_READING: ScanReading = {
  hand: [],
  left: [],
  hidden: [],
  repeats: [],
  sameAsSaved: false,
  savedPart: false,
  apartCopies: [],
  pending: [],
  blockers: ['No cards'],
  locked: false,
  progress: 0,
  picture: null,
}

// "Two 10s": the first number seen twice.
export function repeatText(repeats: ScanReading['repeats']): string {
  const text = describeRepeats(repeats.slice(0, 1))
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

export class ScanSession {
  tracks: Track[] = []
  private handIds = new Set<number>()
  private hiddenHeld = new Map<number, number>()
  private waved = new Set<number>()
  private lock: LockTrack | null = null
  private cropShape = ''
  // How long the current reading must hold (hand.ts lockHold).
  hold = LOCK_HOLD_MS
  // When this reading started, for the time a lock took.
  startedAt: number | null = null
  private watch = new PictureWatch()
  private last: ScanReading | null = null

  constructor(
    public threshold = DEFAULT_THRESHOLD,
    public rules: ScanRules = DEFAULT_RULES,
  ) {}

  // The hand just saved, while its cards may still be in view: the next
  // player's hand may not lock on them. It lets go once the view holds no
  // cards (the table cleared, the phone moved away), holds a card the saved
  // hand did not have (or more copies of one), has held part of it steadily
  // (ScanRules.subsetRelease), or when the player asks to scan them
  // (releaseSaved). A reset (the phone turned) keeps it. Where the cards lie
  // is not used: it moves as much when the phone moves as when the cards do.
  private saved: ReadonlyMap<CardName, number> | null = null
  private part: { key: string; since: number } | null = null

  holdAfter(cards: readonly CardName[] | null) {
    this.saved = cards && cards.length > 0 ? countCards(cards) : null
    this.part = null
  }

  releaseSaved() {
    this.saved = null
    this.part = null
  }

  reset() {
    this.tracks = []
    this.handIds = new Set()
    this.hiddenHeld = new Map()
    this.waved = new Set()
    this.lock = null
    this.startedAt = null
    this.watch.reset()
    this.last = null
  }

  // When the lock's hold began, for a bar that fills between results.
  lockSince(): number | null {
    return this.lock?.since ?? null
  }

  // One frame's boxes, in the region's pixels (r is model input pixels per
  // region pixel), and how dark and smeared the frame was (quality.ts).
  step(detections: readonly Detection[], crop: Rect, r: number, now: number, picture?: PictureQuality): ScanReading {
    // The phone turned (or the strip changed shape): start again.
    const shape = `${crop.x},${crop.y},${crop.w},${crop.h}`
    if (shape !== this.cropShape) {
      this.cropShape = shape
      this.reset()
    }
    const look = picture ? this.watch.note(picture, now) : { skip: false, hint: null }
    // A smear after sharper frames: the reading stays as it was.
    if (look.skip && this.rules.pictureGate && this.last) return { ...this.last, locked: false, picture: look.hint }
    this.tracks = updateTracks(
      this.tracks,
      detections.filter((d) => d.cls !== 'back'),
      now,
      this.threshold,
    )
    const frame = { w: crop.w, h: crop.h, edgeMargin: EDGE_MARGIN_INPUT_PX / r }
    const wasInHand = this.handIds
    const { hand, left, apartCopies, hidden, clashes, doubts, nearEdge } = stableHand(
      this.tracks.filter((t) => t.on),
      frame,
      this.tracks.filter((t) => t.unsure),
      (t) => wasInHand.has(t.id),
      this.rules.hand,
    )
    // Cards beside the hand, within MAX_GAP of its median card width.
    const unit = median(hand.map((t) => Math.min(t.box.x2 - t.box.x1, t.box.y2 - t.box.y1)))
    const besideHand = (t: Track) =>
      hand.length > 0 && Math.min(...hand.map((h) => boxGap(h.box, t.box))) <= MAX_GAP * unit
    const pending = this.rules.pendingHold
      ? this.tracks.filter((t) => !t.on && t.misses === 0 && t.streak > 0 && besideHand(t))
      : []
    this.handIds = new Set(hand.map((t) => t.id))
    this.hiddenHeld = holdFlags(this.hiddenHeld, hidden, this.tracks)
    const flagged = this.tracks.filter((t) => this.hiddenHeld.has(t.id))
    const blocking = flagged.filter((t) => !this.waved.has(t.id))
    const handDets = hand.map(trackDetection)
    const held = handDets.map((d) => d.cls)
    const repeats = scoreHand(held).bust ? repeatedNumbers(held) : []
    const saved = this.saved
    let savedPart = false
    if (saved) {
      const counts = countCards(held)
      const extra = [...counts].some(([c, n]) => n > (saved.get(c) ?? 0))
      const part = held.length > 0 && held.length < [...saved.values()].reduce((a, b) => a + b, 0)
      const key = [...held].sort().join(' ')
      // Nothing in view: no track at all, not just none counted yet (a card
      // counts from its second frame).
      if (this.tracks.length === 0 || extra) this.releaseSaved()
      else if (part && this.rules.subsetRelease !== null) {
        if (this.part?.key !== key) this.part = { key, since: now }
        if (now - this.part.since >= this.rules.subsetRelease) this.releaseSaved()
        else savedPart = true
      } else this.part = null
    }
    const sameAsSaved = this.saved !== null
    // A card whose reading is in doubt holds the lock until it has read as
    // one class for the hold (tracks.ts, wavering).
    const wavering = hand.filter((t) => t.wavering)
    const blockers = [
      ...(sameAsSaved ? ['Same cards as the hand just saved'] : []),
      ...(wavering.length > 0 ? [`Checking ${wavering.map((t) => t.cls).join(', ')}`] : []),
      ...(pending.length > 0 ? [`Checking ${pending.map((t) => t.cls).join(', ')}`] : []),
      ...(nearEdge.length > 0 ? [`At the edge: ${nearEdge.map((t) => CARDS[t.cls].label).join(', ')}`] : []),
      ...(blocking.length > 0 ? [hiddenBlocker(blocking.length)] : []),
      ...clashes,
      // Threshold 0: a counted card is not doubted again on its smoothed
      // score (tracks.ts decides when it stops counting).
      ...lockBlockers(handDets, 0, frame),
    ]
    this.hold = lockHold(
      handDets.map((d) => d.cls),
      flagged.some((t) => this.waved.has(t.id)),
      doubts,
    )
    const lockStep = stepLock(this.lock, handDets, blockers.length === 0, now, this.hold)
    this.lock = lockStep.track
    this.startedAt ??= now
    this.last = {
      hand,
      left,
      hidden: blocking,
      repeats,
      sameAsSaved,
      savedPart,
      apartCopies: [...new Set(apartCopies.map((t) => t.cls))],
      pending,
      blockers,
      locked: lockStep.locked,
      progress: lockStep.progress,
      picture: look.hint,
    }
    return this.last
  }

  // Moves each outline towards its card, for a drawn frame dt ms long.
  ease(dt: number) {
    this.tracks = easeTracks(this.tracks, dt)
  }
}

function countCards(cards: readonly CardName[]): Map<CardName, number> {
  const counts = new Map<CardName, number>()
  for (const c of cards) counts.set(c, (counts.get(c) ?? 0) + 1)
  return counts
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0
}

export type KeyReading = 'on' | 'unsure'

// What the scan says of each key: a steady card (or an action card) is on, a
// card still settling is unsure. Cards left out of the hand say nothing.
export function scanKeys(reading: ScanReading, now: number): Map<CardName, KeyReading> {
  const keys = new Map<CardName, KeyReading>()
  for (const track of reading.hand) {
    const look: TickLook = tickLook(track, now)
    if (look === 'settling') {
      if (!keys.has(track.cls)) keys.set(track.cls, 'unsure')
    } else keys.set(track.cls, 'on')
  }
  return keys
}

// How many of each card the hand holds, as the scan reads it: two 10s are a
// bust, and the keys count them.
export function scanCounts(reading: ScanReading): Map<CardName, number> {
  const counts = new Map<CardName, number>()
  for (const track of reading.hand) counts.set(track.cls, (counts.get(track.cls) ?? 0) + 1)
  return counts
}
