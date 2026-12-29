import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CaptureMeta } from './capture'
import { ScanSession } from './session'

// The first real game's hand at 19:46:25 to 19:46:35 (1 6 8 9 10 11 12, +4,
// +6, +8, second chance), each sample played for a second at 8 frames a
// second, in order. At 19:46:34 the model read the +8 as +2 (0.84); the lock
// at 19:46:35 then took +2 on frames reading +6 0.46 and +8 0.37.
//   BANKED_REPLAY=../data/captures/2026-12-14 pnpm vitest run plus.replay
const folder = process.env.BANKED_REPLAY
describe.runIf(Boolean(folder))('the 19:46 hand', () => {
  it('does not lock the +8 as a +2 on frames that do not read it as one', () => {
    const files = readdirSync(folder!)
      .filter((f) => /^20261214-1946(2[5-9]|3[0-5])/.test(f) && f.endsWith('.json'))
      .sort()
    expect(files.length).toBe(5)
    const session = new ScanSession()
    let now = 0
    for (const file of files) {
      const meta = JSON.parse(readFileSync(join(folder!, file), 'utf8')) as CaptureMeta
      const { region } = meta
      const detections = meta.detections.map((d) => ({
        ...d,
        box: { x1: d.box.x1 - region.x, y1: d.box.y1 - region.y, x2: d.box.x2 - region.x, y2: d.box.y2 - region.y },
      }))
      const r = Math.min(640 / Math.max(region.w, region.h), 384 / Math.min(region.w, region.h))
      for (let i = 0; i < 8; i++) {
        now += 125
        const reading = session.step(detections, region, r, now)
        if (file.startsWith('20261214-194635')) {
          expect(reading.locked).toBe(false)
          expect(reading.blockers[0]).toMatch(/^Checking plus/)
        }
      }
    }
  })
})
