// Phone build only (`pnpm phone`, its test options' Auto): which of the two
// models (models.ts) a phone runs, chosen by how fast it reads. Every other
// build always runs the big model, however slow the phone, and clears what
// this kept on the device under MODEL_CHOICE_KEY (detector.ts).
//
// Every visit starts on the big model unless this device has lately
// found it too slow; the big model's reads are timed, and a phone that reads
// too slowly moves to the small model in place, once, for the rest of the
// visit. The outcome is kept on the device for the next visit, until the app
// is updated or REMEMBER_MS passes, when the phone is timed again.
//
// The line, SLOW_READ_MS, from the replay harness (harness.ts, the 123 saved
// hands of 18 December, tiny-v1's reads, 20 runs a hand): a hand locks about
// six reads after its first, two for a card to count and then the half-second
// hold (longer when doubtful), so the time to lock grows with the time a
// read. Median ms to lock (train hands / test hands) at a read every:
//
//   125 ms  1250 / 1250     300 ms  1802 / 2102     400 ms  2400 / 2400
//   200 ms  1400 / 1600     325 ms  1948 / 2273     500 ms  2500 / 2500
//   250 ms  1500 / 1750     350 ms  2098 / 2098     600 ms  2994 / 2994
//
// and at a read every 500 ms or more the hold is a single read, so a card
// turning up late no longer holds the lock: test wrong locks rise from 3.3%
// to 5.0%. A read takes the model's time plus about 35 ms (the phone read
// 12.9 times a second at 42.6 ms of model), so 300 ms of model is a read
// every 335 ms or so, a median lock of about 2 s: the most a lock should
// take. The user's phone stays on the big model: 160 to 240 ms on the 4
// threads onnxruntime chose there, a quarter to spare, and about 130 ms on
// the 2 it runs now (phoneOptions.DEFAULT_THREADS), more than half to spare.
// On a phone over the line the small model is about four times faster, back
// at the full 8 reads a second (a lock in about 1.25 s), for 90% of test
// hands right against 97%; under it the big model's better reading is worth
// the wait.
//
// Robust to a hiccup: the first WARMUP_READS reads after each load or pause
// are not timed, and the verdict is the median of the last WINDOW_READS
// reads, so a few slow reads (a backgrounded tab's, a thermal blip, a
// garbage collection) cannot move it. A phone far over the line (most reads
// over twice it) is let go after EARLY_READS, so a very slow phone is not
// made to wait through 30 slow reads.

import type { ShippedModel } from './models'

export const SLOW_READ_MS = 300
export const WARMUP_READS = 3
export const WINDOW_READS = 30
export const EARLY_READS = 12
export const EARLY_FACTOR = 2
export const REMEMBER_MS = 7 * 24 * 60 * 60 * 1000
export const MODEL_CHOICE_KEY = 'banked:scan-model'

export type Verdict = 'fast' | 'slow'

export interface Choice {
  model: ShippedModel
  // Reads still to pass over before timing: the first after a load or a pause.
  skip: number
  // The big model's last WINDOW_READS timed reads, ms, oldest first.
  times: readonly number[]
  // Sticky once slow: the move waits for a moment it may happen in.
  verdict: Verdict | null
  // Started on the small model because this device remembered it.
  remembered: boolean
}

// What the device keeps: the model its last timing chose, the median it
// measured, when, and in which build.
export interface Remembered {
  model: ShippedModel
  ms: number
  at: number
  build: string
}

// Still to be trusted: the same build, and not REMEMBER_MS old.
export function fresh(remembered: Remembered | null, now: number, build: string): remembered is Remembered {
  return (
    remembered !== null && remembered.build === build && now - remembered.at >= 0 && now - remembered.at < REMEMBER_MS
  )
}

export function startChoice(remembered: Remembered | null, now: number, build: string): Choice {
  const small = fresh(remembered, now, build) && remembered.model === 'small'
  return { model: small ? 'small' : 'big', skip: WARMUP_READS, times: [], verdict: null, remembered: small }
}

function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
}

export function median(values: readonly number[]): number | null {
  return values.length > 0 ? quantile(values, 0.5) : null
}

export function verdictOf(times: readonly number[]): Verdict | null {
  if (times.length >= EARLY_READS && quantile(times, 0.25) > EARLY_FACTOR * SLOW_READ_MS) return 'slow'
  if (times.length < WINDOW_READS) return null
  return median(times)! > SLOW_READ_MS ? 'slow' : 'fast'
}

// One read's model time. Only the big model's reads count: once small, a
// phone stays small for the visit.
export function noteRead(choice: Choice, ms: number): Choice {
  if (choice.model !== 'big') return choice
  if (choice.skip > 0) return { ...choice, skip: choice.skip - 1 }
  const times = [...choice.times, ms].slice(-WINDOW_READS)
  const verdict = choice.verdict === 'slow' ? 'slow' : (verdictOf(times) ?? choice.verdict)
  return { ...choice, times, verdict }
}

// The scan paused (the page hidden, a dialog, another screen): the next reads
// may be slow while the phone wakes up, so they are passed over.
export function pauseReads(choice: Choice): Choice {
  return { ...choice, skip: WARMUP_READS }
}

// A new worker (the phone build's threads or slow-phone switches): its reads
// are timed afresh.
export function reloaded(choice: Choice): Choice {
  return choice.verdict === 'slow' ? pauseReads(choice) : { ...choice, skip: WARMUP_READS, times: [], verdict: null }
}

// Whether to move to the small model now: found too slow, and at a moment
// the move costs nothing more than the cards being tracked afresh: scanning
// (no dialog open, the page showing) with no hand locked.
export function shouldSwitch(choice: Choice, moment: { locked: boolean; scanning: boolean }): boolean {
  return choice.model === 'big' && choice.verdict === 'slow' && moment.scanning && !moment.locked
}

export function switchToSmall(choice: Choice): Choice {
  return { ...choice, model: 'small', skip: WARMUP_READS, times: [] }
}

// What to keep on the device after a read, when it changed the verdict.
export function outcome(before: Choice, after: Choice, now: number, build: string): Remembered | null {
  if (after.verdict === null || after.verdict === before.verdict) return null
  return { model: after.verdict === 'slow' ? 'small' : 'big', ms: Math.round(median(after.times)!), at: now, build }
}

export function readRemembered(storage: Storage | undefined): Remembered | null {
  try {
    const data = JSON.parse(storage?.getItem(MODEL_CHOICE_KEY) ?? 'null') as Partial<Remembered> | null
    if (!data || (data.model !== 'big' && data.model !== 'small')) return null
    if (typeof data.ms !== 'number' || typeof data.at !== 'number' || typeof data.build !== 'string') return null
    return { model: data.model, ms: data.ms, at: data.at, build: data.build }
  } catch {
    return null
  }
}

export function remember(storage: Storage | undefined, remembered: Remembered): void {
  try {
    storage?.setItem(MODEL_CHOICE_KEY, JSON.stringify(remembered))
  } catch {
    // Not kept: the next visit times the phone again.
  }
}

export function forget(storage: Storage | undefined): void {
  try {
    storage?.removeItem(MODEL_CHOICE_KEY)
  } catch {
    // Nothing kept to forget.
  }
}
