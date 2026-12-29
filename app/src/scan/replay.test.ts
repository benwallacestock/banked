// Replays captured frames through the page's hand logic, one frame at a time:
//   BANKED_REPLAY=../data/captures/2026-12-14 pnpm vitest run replay
// Skipped unless BANKED_REPLAY names a folder of captures.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CaptureMeta } from './capture'
import { handResult, hiddenBlocker, lockBlockers, stableHand } from './hand'
import { trackDetection, updateTracks } from './tracks'

const folder = process.env.BANKED_REPLAY

describe.runIf(Boolean(folder))('replaying captures', () => {
  it('reads each captured frame', () => {
    const files = readdirSync(folder!)
      .filter((f) => f.endsWith('.json'))
      .sort()
    const rows: string[] = []
    for (const file of files) {
      const meta = JSON.parse(readFileSync(join(folder!, file), 'utf8')) as CaptureMeta
      const { region, threshold } = meta
      // Back to the region's pixels, as the page reads them.
      const detections = meta.detections
        .filter((d) => d.cls !== 'back')
        .map((d) => ({
          ...d,
          box: { x1: d.box.x1 - region.x, y1: d.box.y1 - region.y, x2: d.box.x2 - region.x, y2: d.box.y2 - region.y },
        }))
      // Seen twice, as a phone held still sees it (a card counts on its second frame).
      const tracks = updateTracks(updateTracks([], detections, 0, threshold), detections, 100, threshold)
      const r = Math.min(640 / Math.max(region.w, region.h), 384 / Math.min(region.w, region.h))
      const { hand, left, hidden, clashes, doubts } = stableHand(
        tracks.filter((t) => t.on),
        { w: region.w, h: region.h, edgeMargin: 4 / r },
        tracks.filter((t) => t.unsure),
      )
      const cards = hand.map((t) => t.cls)
      const result = handResult(cards, null)
      const blockers = [
        ...clashes,
        ...(hidden.length
          ? [`${hiddenBlocker(hidden.length)} (${hidden.map((t) => `${t.cls} ${t.score.toFixed(2)}`).join(', ')})`]
          : []),
        ...lockBlockers(hand.map(trackDetection), 0, { w: region.w, h: region.h, edgeMargin: 4 / r }),
      ]
      rows.push(
        `${meta.id.slice(9, 15)} ${meta.event.padEnd(6)} before: ${meta.cards.join(' ').padEnd(52)} ${meta.bust ? 'BUST' : String(meta.score).padStart(4)}` +
          ` | now: ${cards.join(' ').padEnd(52)} ${result.bust ? 'BUST' : String(result.score.score).padStart(4)}` +
          ` | left out: ${left.map((t) => `${t.cls} ${t.score.toFixed(2)}`).join(', ') || '-'}` +
          (blockers.length ? ` | blocks lock: ${blockers.join('; ')}` : '') +
          (doubts.length ? ` | doubts: ${doubts.join('; ')}` : ''),
      )
    }
    console.log(rows.join('\n'))
    expect(rows.length).toBe(files.length)
  })
})
