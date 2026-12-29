import { describe, expect, it } from 'vitest'
import { EMPTY_AFTER_MS, IDLE_INTERVAL_MS, motionScore, Pace, QUIET_AFTER_MS, SCAN_INTERVAL_MS } from './pace'

describe('Pace', () => {
  it('reads at the full rate while the reading changes', () => {
    const pace = new Pace()
    for (let t = 0; t < 10000; t += 125) {
      pace.note(true, `hand ${t}`, t)
      expect(pace.interval(t)).toBe(SCAN_INTERVAL_MS)
    }
  })

  it('slows down once nothing has been in view for a second', () => {
    const pace = new Pace()
    pace.note(false, '', 0)
    expect(pace.interval(EMPTY_AFTER_MS - 1)).toBe(SCAN_INTERVAL_MS)
    expect(pace.interval(EMPTY_AFTER_MS)).toBe(IDLE_INTERVAL_MS)
    // A card coming into view: full rate at once.
    pace.note(true, 'n7', EMPTY_AFTER_MS + 500)
    expect(pace.interval(EMPTY_AFTER_MS + 500)).toBe(SCAN_INTERVAL_MS)
  })

  it('slows down when the same reading has held for a few seconds, and wakes on motion', () => {
    const pace = new Pace()
    for (let t = 0; t <= QUIET_AFTER_MS; t += 125) pace.note(true, 'n3 n7|Same cards as the hand just saved', t)
    expect(pace.interval(QUIET_AFTER_MS)).toBe(IDLE_INTERVAL_MS)
    pace.wake(QUIET_AFTER_MS + 100)
    expect(pace.interval(QUIET_AFTER_MS + 100)).toBe(SCAN_INTERVAL_MS)
  })
})

describe('motionScore', () => {
  it('is the mean change per colour channel, ignoring alpha', () => {
    const a = new Uint8ClampedArray([10, 10, 10, 255, 20, 20, 20, 255])
    const b = new Uint8ClampedArray([16, 16, 16, 0, 20, 20, 20, 0])
    expect(motionScore(a, b)).toBe(3)
    expect(motionScore(a, a)).toBe(0)
    expect(motionScore(a, new Uint8ClampedArray(4))).toBe(Number.POSITIVE_INFINITY)
  })
})
