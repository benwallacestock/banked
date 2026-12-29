import { describe, expect, it } from 'vitest'
import { compareWithLaptop, formatResult } from './benchmark-table.mjs'

const s = (median, p10 = median, p90 = median) => ({ n: 24, median, p10, p90, min: p10, max: p90 })

const config = (fields) => ({
  step: 1,
  model: 'big',
  label: 'Big',
  threadsAsked: 4,
  repeat: false,
  status: 'ok',
  load: { ms: 1890, sessionMs: 1400, threads: 4, threshold: 0.5 },
  inference: s(201.4, 190, 240),
  prep: s(6.2),
  decode: s(0.4),
  roundTrip: s(210),
  reads: 48,
  passes: 2,
  framesRight: 1,
  framesTotal: 2,
  steady: true,
  frames: [
    { name: 'a', detections: [{ cls: 'n5', score: 0.91, box: [0, 0, 1, 1] }] },
    { name: 'b', detections: [{ cls: 'n7', score: 0.55, box: [0, 0, 1, 1] }] },
  ],
  ...fields,
})

const result = {
  id: '20261220-153012-482-k3f9',
  startedAt: '2026-12-20T15:30:12.482Z',
  endedAt: '2026-12-20T15:32:40.000Z',
  durationMs: 147518,
  build: { commit: 'abc1234', mode: 'phone', time: '2026-12-20T15:00:00Z' },
  device: {
    userAgent: 'Android',
    hardwareConcurrency: 8,
    deviceMemory: 8,
    crossOriginIsolated: true,
    screen: { width: 412, height: 915, devicePixelRatio: 2.6 },
  },
  battery: { start: { level: 0.81, charging: false }, end: { level: 0.79, charging: false } },
  frames: { count: 24, sizes: ['640x384'], builtAt: 'x' },
  plan: { warmupReads: 3, minTimedMs: 5000, maxPasses: 4 },
  configs: [
    config(),
    config({
      step: 2,
      model: 'tiny-v1-576',
      label: '576',
      status: 'unavailable',
      reason: 'HTTP 404',
      load: undefined,
      frames: undefined,
      framesTotal: undefined,
      inference: null,
      reads: undefined,
    }),
    config({ step: 3, repeat: true, inference: s(223) }),
  ],
  drift: { first: 201.4, again: 223, ratio: 1.107 },
  live: { status: 'skipped', reason: 'the camera was not running (off)' },
}

const manifest = {
  laptop: {
    big: {
      threshold: 0.5,
      reads: {
        a: [{ cls: 'n5', score: 0.9102, box: [0, 0, 1, 1] }],
        b: [{ cls: 'n7', score: 0.48, box: [0, 0, 1, 1] }],
      },
    },
  },
}

describe('the benchmark table', () => {
  it('prints each configuration’s times, the heat drift and the live camera', () => {
    const text = formatResult(result)
    expect(text).toContain('Phone: Android')
    expect(text).toContain('battery 81% at the start, 79% at the end')
    expect(text).toMatch(
      /Big\s+4\s+ok\s+1890 \(1400\)\s+201 \(190–240\)\s+6\.2 \(6\.2–6\.2\)\s+0\.4 \(0\.4–0\.4\)\s+210 \(210–210\)\s+48\/2p\s+1\/2/,
    )
    expect(text).toMatch(/576\s+4\s+unavailable/)
    expect(text).toContain('576 4: HTTP 404')
    expect(text).toContain('201 ms at the start, 223 ms at the end (×1.107)')
    expect(text).toContain('Live camera: skipped (the camera was not running (off))')
  })

  it('compares the phone’s reads with the laptop’s', () => {
    expect(compareWithLaptop(result.configs[0], manifest)).toEqual({
      differ: 1,
      differing: ['b'],
      worst: { diff: expect.closeTo(0.07, 5), frame: 'b', cls: 'n7' },
    })
    expect(compareWithLaptop(result.configs[1], manifest)).toBeNull()
    expect(formatResult(result, manifest)).toMatch(/Big 4\s+1\/2\s+0\.070 \(n7, b\)\s+b/)
  })
})
