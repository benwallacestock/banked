// A replay harness for the lock rules: each captured hand played through a
// ScanSession as the phone would see it, scored against the hand that was
// saved (checked by eye). For comparing rule variants (session.ts ScanRules)
// at a read rate, on the phone's stored detections or a model's re-reads.
//
// The captures hold the frame at each lock and a sample every few seconds
// while cards were in view, not every frame the phone read, so a hand is
// played as:
//
// - its history: the samples (and any lock left unsaved) since the hand
//   before, each for HISTORY_MS, after holdAfter with the hand saved before
//   (the screen's newHand) and, for a hand of another group, one read of an
//   empty view: the camera passing over the table between players, which
//   the samples (every few seconds) never caught. This is how a card that turns up late (213834:
//   the +4 under glare was first read in the lock frame) meets a hold that
//   has already run;
// - then its lock frame, read again and again for up to WAIT_MS;
//
// every read with noise drawn from a seeded generator: each box's score moves
// by up to NOISE_SCORE either way, a box goes missing one read in
// NOISE_DROP, and box edges shake by NOISE_JITTER of the card's width. A card
// read at 0.69 then reads between 0.54 and 0.84; one at 0.45 crosses the
// threshold now and then, the flicker the rules have to live with.
//
// Outcomes: right (the hand locked is the saved one), countIt (right once the
// player taps Count it on a copy the screen names), wrong (locked on another
// hand: the costly error, the player must notice and fix it), never (no lock
// within WAIT_MS).

import type { CardName } from '../cards'
import type { Detection, Rect } from './detect'
import type { PictureQuality } from './quality'
import { DEFAULT_RULES, type ScanRules, ScanSession } from './session'

export const HISTORY_MS = 375
export const WAIT_MS = 6000
export const NOISE_SCORE = 0.15
export const NOISE_DROP = 0.1
export const NOISE_JITTER = 0.02

// One captured frame, its boxes in the region's pixels.
export interface ReplayFrame {
  id: string
  region: Rect
  threshold: number
  detections: Detection[]
  // How dark and smeared the frame was (quality.ts), when measured.
  picture?: PictureQuality
}

export interface ReplayHand {
  id: string
  split: string
  truth: CardName[]
  // The hand saved before this one, for holdAfter; null for the first.
  previous: CardName[] | null
  history: ReplayFrame[]
  lock: ReplayFrame
}

export type Outcome = 'right' | 'countIt' | 'wrong' | 'never'

export interface HandRun {
  hand: string
  split: string
  outcome: Outcome
  // From the lock frame's first read to the lock; 0 if it locked in the history.
  ms: number | null
  cards: CardName[]
  // What held a hand that never locked, on its last read.
  blockers: string[]
}

export interface ReplayOptions {
  rate: number
  seed: number
}

function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function noisy(frame: ReplayFrame, rand: () => number): Detection[] {
  return frame.detections
    .filter(() => rand() >= NOISE_DROP)
    .map((d) => {
      const w = d.box.x2 - d.box.x1
      const j = () => (rand() - 0.5) * 2 * NOISE_JITTER * w
      return {
        ...d,
        score: Math.min(1, Math.max(0, d.score + (rand() - 0.5) * 2 * NOISE_SCORE)),
        box: { x1: d.box.x1 + j(), y1: d.box.y1 + j(), x2: d.box.x2 + j(), y2: d.box.y2 + j() },
      }
    })
}

const key = (cards: readonly CardName[]) => [...cards].sort().join(' ')

// Model input pixels per region pixel (the page reads the region turned or
// as is, fitted into 640 x 384).
function inputScale(region: Rect): number {
  return Math.min(640 / Math.max(region.w, region.h), 384 / Math.min(region.w, region.h))
}

export function replayHand(hand: ReplayHand, rules: ScanRules = DEFAULT_RULES, options: ReplayOptions): HandRun {
  const rand = random(options.seed)
  const dt = 1000 / options.rate
  const session = new ScanSession(hand.lock.threshold, rules)
  session.holdAfter(hand.previous)
  const done = (cards: CardName[], apart: CardName[], ms: number | null): HandRun => {
    const truth = key(hand.truth)
    const outcome = key(cards) === truth ? 'right' : key([...cards, ...apart]) === truth ? 'countIt' : 'wrong'
    return { hand: hand.id, split: hand.split, outcome, ms, cards, blockers: [] }
  }
  let now = 0
  if (hand.previous) {
    now += dt
    session.step([], hand.lock.region, inputScale(hand.lock.region), now)
  }
  for (const frame of hand.history) {
    for (let t = 0; t < HISTORY_MS; t += dt) {
      now += dt
      const reading = session.step(noisy(frame, rand), frame.region, inputScale(frame.region), now, frame.picture)
      if (reading.locked)
        return done(
          reading.hand.map((x) => x.cls),
          reading.apartCopies,
          0,
        )
    }
  }
  const start = now
  let blockers: string[] = []
  for (let t = 0; t <= WAIT_MS; t += dt) {
    now += dt
    const reading = session.step(
      noisy(hand.lock, rand),
      hand.lock.region,
      inputScale(hand.lock.region),
      now,
      hand.lock.picture,
    )
    if (reading.locked)
      return done(
        reading.hand.map((x) => x.cls),
        reading.apartCopies,
        now - start,
      )
    blockers = reading.blockers
  }
  return { hand: hand.id, split: hand.split, outcome: 'never', ms: null, cards: [], blockers }
}

export interface Summary {
  runs: number
  right: number
  countIt: number
  wrong: number
  never: number
  medianMs: number | null
  p90Ms: number | null
}

export function summarise(runs: readonly HandRun[]): Summary {
  const ms = runs
    .filter((r) => r.ms !== null)
    .map((r) => r.ms!)
    .sort((a, b) => a - b)
  const at = (p: number) => (ms.length ? Math.round(ms[Math.min(ms.length - 1, Math.floor(p * ms.length))]!) : null)
  const count = (o: Outcome) => runs.filter((r) => r.outcome === o).length
  return {
    runs: runs.length,
    right: count('right'),
    countIt: count('countIt'),
    wrong: count('wrong'),
    never: count('never'),
    medianMs: at(0.5),
    p90Ms: at(0.9),
  }
}

// Every hand, several seeds each.
export function replayAll(hands: readonly ReplayHand[], rules: ScanRules, rate: number, seeds = 5): HandRun[] {
  return hands.flatMap((hand, i) =>
    Array.from({ length: seeds }, (_, s) => replayHand(hand, rules, { rate, seed: i * 1009 + s * 7919 + 1 })),
  )
}
