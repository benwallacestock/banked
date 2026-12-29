// How often the scan reads a frame. Every read is a camera frame packed and
// run through the model on 2 threads, the phone's largest cost while the
// entry screen is open, so the scan reads no faster than it needs to:
//
// - SCAN_INTERVAL_MS between reads while cards are in view: 8 a second, the
//   rate tracks.ts's frame counts were tuned at. Replaying tonight's 124
//   locks as noisy steady streams, 8 a second locked in a median 1,125 ms
//   (1,077 ms at the 13 a second the phone ran) with the same hands right
//   (89.4% against 89.5%); at 6 a second the median rose by 250 ms and 2%
//   fewer were right.
// - IDLE_INTERVAL_MS when there is nothing to read: no card in view for
//   EMPTY_AFTER_MS, or the same reading for QUIET_AFTER_MS (the last hand's
//   cards still on the table, a hand held back by a hidden card). The
//   picture moving (motionScore) or the reading changing goes straight back
//   to the full rate, so a hand laid down is read at once.
//
// A locked hand, a bust, a hidden page, an open dialog and tap mode read
// nothing at all (useScanner; a bust stops the camera: Entry.tsx).

export const SCAN_INTERVAL_MS = 125
export const IDLE_INTERVAL_MS = 500
export const EMPTY_AFTER_MS = 1000
export const QUIET_AFTER_MS = 3000
// How often the picture is sampled for motion while idle, and the mean
// change (0 to 255 per channel, on a tiny copy of the region) that counts as
// the picture moving: a hand or a card coming in, the phone moved. Sensor
// noise on a still table stays well under it.
export const MOTION_EVERY_MS = 100
export const MOTION_THRESHOLD = 6

export class Pace {
  private emptySince: number | null = null
  private sameSince = 0
  private last = ''

  // A reading came back: `seen` is whether anything was in view (a track, or
  // a box at the floor that may start one), `signature` what the reading says.
  note(seen: boolean, signature: string, now: number) {
    this.emptySince = seen ? null : (this.emptySince ?? now)
    if (signature !== this.last) {
      this.last = signature
      this.sameSince = now
    }
  }

  // The picture moved, or a new hand began: full rate again.
  wake(now: number) {
    this.emptySince = null
    this.sameSince = now
    this.last = ''
  }

  idle(now: number): boolean {
    return (
      (this.emptySince !== null && now - this.emptySince >= EMPTY_AFTER_MS) || now - this.sameSince >= QUIET_AFTER_MS
    )
  }

  interval(now: number): number {
    return this.idle(now) ? IDLE_INTERVAL_MS : SCAN_INTERVAL_MS
  }
}

// The mean absolute difference between two small RGBA copies of the picture,
// over the colour channels.
export function motionScore(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  if (a.length !== b.length || a.length === 0) return Number.POSITIVE_INFINITY
  let sum = 0
  for (let i = 0; i < a.length; i += 4) {
    sum += Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!)
  }
  return sum / ((a.length / 4) * 3)
}
