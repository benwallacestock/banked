import { describe, expect, it } from 'vitest'
import { Perf } from './perf'

describe('Perf', () => {
  it('summarises the last 5 seconds: medians, frames a second and stalls', () => {
    let now = 0
    const perf = new Perf(() => now)
    perf.record('inference', 999)
    perf.result()
    now = 6000
    for (let i = 0; i < 10; i++) {
      perf.record('inference', 100 + i)
      perf.record('paint', i === 0 ? 80 : 16)
      perf.result()
      now += 100
    }
    const summary = perf.summary()
    // The 999 ms run fell out of the window.
    expect(summary.stages.inference).toEqual({ median: 105, p90: 109, max: 109, count: 10 })
    expect(summary.fps).toBe(10)
    expect(summary.longPaints).toBe(1)
    expect(summary.stages.encode).toBeUndefined()
  })
})
