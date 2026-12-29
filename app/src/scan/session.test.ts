import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import type { CaptureMeta } from './capture'
import type { Detection } from './detect'
import { LOCK_HOLD_MS } from './hand'
import { DEFAULT_RULES, ScanSession, SUBSET_RELEASE_MS, scanKeys } from './session'

// A row of cards 60×90 apart by 10, in a 640×384 region read at its own scale.
const crop = { x: 0, y: 0, w: 640, h: 384 }
function row(cards: CardName[], score = 0.9, at = 100): Detection[] {
  return cards.map((cls, i) => ({ cls, score, box: { x1: at + i * 70, y1: 140, x2: at + i * 70 + 60, y2: 230 } }))
}

// Steps a session through frames 100 ms apart; returns the last reading and when.
function run(session: ScanSession, frames: Detection[][], start = 0) {
  let now = start
  let reading = session.step(frames[0]!, crop, 1, now)
  for (const frame of frames.slice(1)) {
    now += 100
    reading = session.step(frame, crop, 1, now)
  }
  return { reading, now }
}

describe('a scan session', () => {
  it('keeps its reading through a smeared frame that follows sharp ones', () => {
    const sharp = { brightness: 98, sharpness: 1.2 }
    const smear = { brightness: 46, sharpness: 0.3 }
    const hand = row(['n3', 'n7', 'n12'])
    const session = new ScanSession()
    let reading = session.step(hand, crop, 1, 0, sharp)
    reading = session.step(hand, crop, 1, 100, sharp)
    expect(reading.hand.map((t) => t.cls)).toEqual(['n3', 'n7', 'n12'])
    // The smear reads only the 3, as a +10: left out, the hand stands.
    const smeared = session.step([{ ...hand[0]!, cls: 'plus10' }], crop, 1, 200, smear)
    expect(smeared.hand.map((t) => t.cls)).toEqual(['n3', 'n7', 'n12'])
    expect(session.tracks.find((t) => t.cls === 'n7')!.misses).toBe(0)
    // Without the gate the same smear is read.
    const ungated = new ScanSession(undefined, { ...DEFAULT_RULES, pictureGate: false })
    ungated.step(hand, crop, 1, 0, sharp)
    ungated.step(hand, crop, 1, 100, sharp)
    ungated.step([{ ...hand[0]!, cls: 'plus10' }], crop, 1, 200, smear)
    expect(ungated.tracks.find((t) => t.cls === 'n7')!.misses).toBe(1)
  })

  it('shows new cards as unsure, then on once steady, then locks', () => {
    const session = new ScanSession()
    const hand = row(['n3', 'n7', 'x2', 'second_chance'])
    let { reading, now } = run(session, [hand, hand])
    expect(Object.fromEntries(scanKeys(reading, now))).toEqual({
      n3: 'unsure',
      n7: 'unsure',
      x2: 'unsure',
      second_chance: 'on',
    })
    expect(reading.locked).toBe(false)
    ;({ reading, now } = run(session, Array(6).fill(hand), now + 100))
    expect(Object.fromEntries(scanKeys(reading, now))).toEqual({ n3: 'on', n7: 'on', x2: 'on', second_chance: 'on' })
    expect(reading.locked).toBe(true)
    expect(reading.blockers).toEqual([])
  })

  it('locks two of a number as a bust, after the longer hold a bust gets', () => {
    const session = new ScanSession()
    const hand = row(['n5', 'n5', 'n9'])
    // The cards count from the second frame; a score would lock 500 ms on.
    let { reading, now } = run(session, Array(9).fill(hand))
    expect(reading.repeats).toEqual([{ value: 5, count: 2 }])
    expect(reading.blockers).toEqual([])
    expect(reading.locked).toBe(false)
    ;({ reading, now } = run(session, Array(4).fill(hand), now + 100))
    expect(reading.locked).toBe(true)
    expect(now).toBeGreaterThanOrEqual(1100)
  })

  it('holds a card whose class just changed until it has held one class for the hold', () => {
    const session = new ScanSession()
    const before = row(['n3', 'plus8'])
    let { reading, now } = run(session, Array(10).fill(before))
    expect(reading.locked).toBe(true)
    // The +8 is read as a +2, strongly, from now on.
    const after = row(['n3', 'plus2'])
    const seen: { now: number; plus: string; wavering: boolean; locked: boolean }[] = []
    for (let i = 0; i < 16; i++) {
      now += 100
      reading = session.step(after, crop, 1, now)
      const t = reading.hand.find((h) => h.cls.startsWith('plus'))!
      seen.push({ now, plus: t.cls, wavering: t.wavering, locked: reading.locked })
    }
    const switched = seen.find((s) => s.plus === 'plus2')!
    expect(switched.wavering).toBe(true)
    // Not locked as +2 until it has been +2, and not wavering, for the hold.
    const firstLock = seen.find((s) => s.locked && s.plus === 'plus2')!
    expect(firstLock.now - switched.now).toBeGreaterThanOrEqual(500 + 500)
    expect(seen.filter((s) => s.now < firstLock.now).every((s) => !s.locked || s.plus === 'plus8')).toBe(true)
  })

  it('shows a weak, contested card as unsure and does not lock it', () => {
    const session = new ScanSession()
    const card = { x1: 240, y1: 140, x2: 300, y2: 230 }
    // A +8 read well, then (as at 19:46:35) as +6 0.46 and +8 0.37 beside a stronger +6.
    let { now } = run(session, Array(8).fill([...row(['n3', 'plus6']), { cls: 'plus8', score: 0.9, box: card }]))
    const frame: Detection[] = [
      ...row(['n3', 'plus6']),
      { cls: 'plus6', score: 0.46, box: card },
      { cls: 'plus8', score: 0.37, box: card },
    ]
    let reading = session.step(frame, crop, 1, now)
    for (let i = 0; i < 12; i++) {
      now += 100
      reading = session.step(frame, crop, 1, now)
    }
    // Once its +8 evidence has faded to what this frame reads, it no longer locks.
    expect(reading.locked).toBe(false)
    const eight = reading.hand.find((t) => t.box.x1 === 240)!
    // It loses the +6 to the stronger +6 and keeps the +8 it is read as.
    expect(eight.cls).toBe('plus8')
    expect(eight.wavering).toBe(true)
    expect(scanKeys(reading, now).get('plus8')).toBe('unsure')
  })

  it('does not push a card losing a plus class onto a class it is not read as now', () => {
    const session = new ScanSession()
    const card = { x1: 240, y1: 140, x2: 300, y2: 230 }
    // Read as a +2 a while ago, now as a +6 beside a stronger +6.
    run(session, Array(4).fill([...row(['n3']), { cls: 'plus2', score: 0.8, box: card }]))
    const frame: Detection[] = [...row(['n3', 'plus6']), { cls: 'plus6', score: 0.6, box: card }]
    let reading = session.step(frame, crop, 1, 1000)
    reading = session.step(frame, crop, 1, 1100)
    expect(reading.hand.some((t) => t.box.x1 === 240 && t.cls === 'plus2' && !t.wavering)).toBe(false)
    expect(reading.locked).toBe(false)
  })

  it('leaves out a card apart from the hand, which never blocks', () => {
    const session = new ScanSession()
    const frame = [
      ...row(['n2', 'n4', 'n6']),
      { cls: 'n2' as CardName, score: 0.9, box: { x1: 560, y1: 10, x2: 620, y2: 100 } },
    ]
    const { reading } = run(session, Array(10).fill(frame))
    expect(reading.hand.map((t) => t.cls)).toEqual(['n2', 'n4', 'n6'])
    expect(reading.left.map((t) => t.cls)).toEqual(['n2'])
    expect(reading.locked).toBe(true)
  })

  it('holds the lock while a card touches the edge', () => {
    const session = new ScanSession()
    const { reading } = run(session, Array(10).fill(row(['n1', 'n8'], 0.9, 0)))
    expect(reading.blockers[0]).toMatch(/^At the edge/)
    expect(reading.locked).toBe(false)
  })

  it('starts again when the region changes shape', () => {
    const session = new ScanSession()
    run(session, Array(10).fill(row(['n1', 'n8'])))
    const reading = session.step(row(['n1', 'n8']), { ...crop, w: 600 }, 1, 2000)
    expect(reading.locked).toBe(false)
    expect(reading.progress).toBe(0)
  })
})

// The phone's captured locks, read again by the session as a held phone sees
// them (the same frame several times): each should lock, or name why not.
//   BANKED_REPLAY=../data/captures/2026-12-14 pnpm vitest run session
const folder = process.env.BANKED_REPLAY
describe.runIf(Boolean(folder))('replaying captured frames through a session', () => {
  it('locks the frames the page locked', () => {
    const files = readdirSync(folder!)
      .filter((f) => f.endsWith('.json'))
      .sort()
    const rows: string[] = []
    let locks = 0
    let relocked = 0
    let busts = 0
    for (const file of files) {
      const meta = JSON.parse(readFileSync(join(folder!, file), 'utf8')) as CaptureMeta
      const { region } = meta
      const detections = meta.detections.map((d) => ({
        ...d,
        box: { x1: d.box.x1 - region.x, y1: d.box.y1 - region.y, x2: d.box.x2 - region.x, y2: d.box.y2 - region.y },
      }))
      const r = Math.min(640 / Math.max(region.w, region.h), 384 / Math.min(region.w, region.h))
      const session = new ScanSession(meta.threshold)
      let reading = session.step(detections, region, r, 0)
      let lockedAt: number | null = null
      for (let now = 125; now <= 3000 && lockedAt === null; now += 125) {
        reading = session.step(detections, region, r, now)
        if (reading.locked) lockedAt = now
      }
      const keys = Object.entries(Object.fromEntries(scanKeys(reading, 3000)))
      const bust = lockedAt !== null && reading.repeats.length > 0
      if (bust) busts += 1
      if (meta.event === 'lock') {
        locks += 1
        if (lockedAt !== null) relocked += 1
      }
      rows.push(
        `${meta.id.slice(9, 15)} ${meta.event.padEnd(6)} ${lockedAt === null ? `no lock: ${reading.blockers[0]}` : `locks${bust ? ' as a BUST' : ''} at ${lockedAt} ms`}` +
          ` | keys: ${keys.map(([c, s]) => (s === 'on' ? c : `${c}?`)).join(' ')}`,
      )
    }
    console.log(`${relocked} of ${locks} captured locks lock again; ${busts} frames lock as a bust\n${rows.join('\n')}`)
    expect(rows.length).toBe(files.length)
  })
})

describe('a Second chance in the hand', () => {
  it('covers two of a number: no bust repeat, and it locks as a scored hand', () => {
    const session = new ScanSession()
    const hand = row(['n5', 'n5', 'n9', 'second_chance'])
    let { reading, now } = run(session, Array(9).fill(hand))
    expect(reading.repeats).toEqual([])
    expect(reading.blockers).toEqual([])
    ;({ reading, now } = run(session, Array(4).fill(hand), now + 100))
    expect(reading.locked).toBe(true)
    // Two of a number still holds the longer hold a possible misread gets.
    expect(now).toBeGreaterThanOrEqual(1100)
  })
})

describe('after a hand is saved', () => {
  const saved: CardName[] = ['n12', 'n9', 'n6', 'plus4']

  it('does not lock the next hand on the same cards still in view', () => {
    const session = new ScanSession()
    session.holdAfter(saved)
    const { reading } = run(session, Array(30).fill(row(saved)))
    expect(reading.sameAsSaved).toBe(true)
    expect(reading.locked).toBe(false)
    expect(reading.blockers).toContain('Same cards as the hand just saved')
  })

  it('holds part of them while it may be the hand being picked up', () => {
    const session = new ScanSession()
    session.holdAfter(saved)
    // A card off every 600 ms: no view holds for SUBSET_RELEASE_MS.
    let { reading, now } = run(session, Array(6).fill(row(saved)))
    for (const cards of [saved.slice(1), saved.slice(2), saved.slice(3)]) {
      ;({ reading, now } = run(session, Array(6).fill(row(cards)), now + 100))
      expect(reading.locked).toBe(false)
    }
    expect(reading.savedPart).toBe(true)
  })

  it('takes part of them as a new hand once it holds: 10 and 11 after 10 11 12 (19 December, 21:07)', () => {
    const session = new ScanSession()
    session.holdAfter(['n10', 'n11', 'n12'])
    let { reading, now } = run(session, Array(9).fill(row(['n10', 'n11'])))
    expect(reading.locked).toBe(false)
    expect(reading.savedPart).toBe(true)
    ;({ reading, now } = run(session, Array(8).fill(row(['n10', 'n11'])), now + 100))
    expect(reading.sameAsSaved).toBe(false)
    expect(reading.locked).toBe(true)
    expect(now).toBeLessThanOrEqual(SUBSET_RELEASE_MS + 2 * LOCK_HOLD_MS)
  })

  it('locks the 10 and 11 the phone read for 16 s after 10 11 12 was saved (19 December, 21:07:10 to 21:07:26)', () => {
    // The samples' boxes, in the 384 × 640 region (read turned, r = 1), each
    // read 3 times at the 3.5 reads a second tiny-v1 managed on the phone.
    const region = { x: 0, y: 0, w: 384, h: 640 }
    const samples: [number, number, number, number][][] = [
      [
        [145, 228, 379, 465],
        [44, 130, 271, 347],
      ],
      [
        [132, 226, 358, 454],
        [38, 131, 255, 338],
      ],
      [
        [116, 242, 334, 445],
        [50, 118, 271, 320],
      ],
    ]
    const session = new ScanSession()
    session.holdAfter(['n10', 'n11', 'n12'])
    let reading = session.step([], region, 1, 0)
    let now = 0
    for (const [ten, eleven] of samples.flatMap((s) => [s, s, s])) {
      now += 285
      const box = ([x1, y1, x2, y2]: number[]) => ({ x1: x1!, y1: y1!, x2: x2!, y2: y2! })
      reading = session.step(
        [
          { cls: 'n10', score: 0.96, box: box(ten!) },
          { cls: 'n11', score: 0.96, box: box(eleven!) },
        ],
        region,
        1,
        now,
      )
      if (reading.locked) break
    }
    expect(reading.locked).toBe(true)
    expect(reading.hand.map((t) => t.cls).sort()).toEqual(['n10', 'n11'])
    expect(now).toBeLessThanOrEqual(2000)
  })

  it('held part of them for good under the rules before', () => {
    const session = new ScanSession(undefined, { ...DEFAULT_RULES, subsetRelease: null })
    session.holdAfter(['n10', 'n11', 'n12'])
    expect(run(session, Array(160).fill(row(['n10', 'n11']))).reading.locked).toBe(false)
  })

  it('locks two 5s after 3 5 7 10 12 (18 December, 22:04:13): a second 5 is a card it lacked', () => {
    const session = new ScanSession()
    session.holdAfter(['n3', 'n5', 'n7', 'n10', 'n12'])
    const { reading } = run(session, Array(15).fill(row(['n5', 'n5'])))
    expect(reading.sameAsSaved).toBe(false)
    expect(reading.locked).toBe(true)
  })

  it('locks once the view has been clear of cards', () => {
    const session = new ScanSession()
    session.holdAfter(saved)
    let { now } = run(session, Array(5).fill(row(saved)))
    // Cards picked up: tracks fade out, the view is empty.
    ;({ now } = run(session, Array(20).fill([]), now + 100))
    const { reading } = run(session, Array(15).fill(row(saved)), now + 100)
    expect(reading.sameAsSaved).toBe(false)
    expect(reading.locked).toBe(true)
  })

  it('locks on a hand with a card the saved one did not have', () => {
    const session = new ScanSession()
    session.holdAfter(saved)
    const { reading } = run(session, Array(15).fill(row(['n12', 'n9', 'n3'])))
    expect(reading.sameAsSaved).toBe(false)
    expect(reading.locked).toBe(true)
  })

  it('locks on the same cards when the player asks to scan them', () => {
    const session = new ScanSession()
    session.holdAfter(saved)
    const { now } = run(session, Array(5).fill(row(saved)))
    session.releaseSaved()
    const { reading } = run(session, Array(15).fill(row(saved)), now + 100)
    expect(reading.locked).toBe(true)
  })

  it('keeps holding them through a reset (the phone turned)', () => {
    const session = new ScanSession()
    session.holdAfter(saved)
    session.reset()
    expect(run(session, Array(30).fill(row(saved))).reading.locked).toBe(false)
  })
})

describe('a second copy apart from the hand', () => {
  it('is named in the reading, not dropped silently', () => {
    const session = new ScanSession()
    // Two cards side by side, and another 5 far off (over a card width away).
    const frames = Array(15).fill([...row(['n5', 'n9']), ...row(['n5'], 0.9, 400)])
    const { reading } = run(session, frames)
    expect(reading.hand.map((t) => t.cls)).toEqual(['n5', 'n9'])
    expect(reading.apartCopies).toEqual(['n5'])
    expect(reading.repeats).toEqual([])
  })
})

// Boxes as the phone captured them on 18 December, in the region's pixels
// (1080 × 1800, read turned: r = 640 / 1800).
const PHONE = { x: 0, y: 0, w: 1080, h: 1800 }
const R = 640 / 1800
type Box = [CardName, number, Detection['box']]
const dets = (boxes: Box[]): Detection[] => boxes.map(([cls, score, box]) => ({ cls, score, box }))

describe('a card that comes into view as the hand is about to lock', () => {
  // 21:38:33 (a sample) and 21:38:34 (the lock): the 12 and Freeze steady,
  // and the +4 under the lamp's glare read for the first time, at 0.69, in
  // the very read that locked. The phone locked 12 and Freeze.
  const before = dets([
    ['n12', 0.96, { x1: 190, y1: 546, x2: 680, y2: 914 }],
    ['freeze', 0.96, { x1: 160, y1: 164, x2: 642, y2: 506 }],
  ])
  const after = dets([
    ['n12', 0.97, { x1: 334, y1: 564, x2: 865, y2: 948 }],
    ['freeze', 0.96, { x1: 351, y1: 111, x2: 906, y2: 561 }],
    ['plus4', 0.69, { x1: 366, y1: 996, x2: 912, y2: 1409 }],
  ])
  // Eight reads a second: the sample until the hold has all but run (the two
  // cards count from the second read, at 125 ms), then the lock frame, whose
  // first read (625 ms) is the one that completes the half-second hold.
  function play(session: ScanSession) {
    const readings = []
    for (let i = 0; i < 5; i++) readings.push(session.step(before, PHONE, R, i * 125))
    for (let i = 5; i < 14; i++) readings.push(session.step(after, PHONE, R, i * 125))
    return readings
  }

  it('holds the lock until it counts: the hand locks with the +4', () => {
    const readings = play(new ScanSession())
    const first = readings.findIndex((r) => r.locked)
    expect(readings[5]!.locked).toBe(false)
    expect(readings[5]!.pending.map((t) => t.cls)).toEqual(['plus4'])
    expect(readings[first]!.hand.map((t) => t.cls).sort()).toEqual(['freeze', 'n12', 'plus4'])
  })

  it('locked without it under the rules before', () => {
    const readings = play(new ScanSession(0.5, { ...DEFAULT_RULES, pendingHold: false }))
    const first = readings.findIndex((r) => r.locked)
    expect(first).toBe(5)
    expect(readings[first]!.hand.map((t) => t.cls).sort()).toEqual(['freeze', 'n12'])
  })

  it('is not held by a card far from the hand', () => {
    const session = new ScanSession()
    const hand = row(['n3', 'n7'])
    run(session, Array(3).fill(hand))
    const far: Detection = { cls: 'n9', score: 0.9, box: { x1: 560, y1: 20, x2: 620, y2: 110 } }
    const reading = session.step([...hand, far], crop, 1, 1000)
    expect(reading.pending).toEqual([])
    expect(reading.locked).toBe(true)
  })
})

describe('the night of 18 December, frame by frame', () => {
  function lockOn(boxes: Box[]) {
    const session = new ScanSession()
    let reading = session.step(dets(boxes), PHONE, R, 0)
    for (let t = 125; t <= 2000 && !reading.locked; t += 125) reading = session.step(dets(boxes), PHONE, R, t)
    return reading
  }

  it('names a second 9 set apart from the hand (21:50:26), for Count it', () => {
    const reading = lockOn([
      ['n4', 0.97, { x1: 422, y1: 566, x2: 791, y2: 847 }],
      ['n9', 0.96, { x1: 372, y1: 74, x2: 770, y2: 407 }],
      ['n9', 0.96, { x1: 344, y1: 1141, x2: 714, y2: 1409 }],
      ['n2', 0.96, { x1: 384, y1: 882, x2: 754, y2: 1156 }],
      ['n8', 0.89, { x1: 303, y1: 1468, x2: 663, y2: 1723 }],
    ])
    expect(reading.locked).toBe(true)
    expect(reading.apartCopies).toEqual(['n9'])
  })

  it('names a second 6 half a card below the first (22:13:19), for Count it', () => {
    const reading = lockOn([
      ['n6', 0.98, { x1: 354, y1: 1218, x2: 799, y2: 1557 }],
      ['n6', 0.97, { x1: 409, y1: 704, x2: 850, y2: 1042 }],
      ['plus2', 0.95, { x1: 344, y1: 312, x2: 804, y2: 699 }],
    ])
    expect(reading.locked).toBe(true)
    expect(reading.apartCopies).toEqual(['n6'])
  })

  it('leaves out a 7 lying 0.73 card widths below the hand (22:09:38)', () => {
    // The edge guide that would hold this lock (ScanRules.hand.edgeGuide)
    // held the generator's scenes for a stray or a pile 12 times in 13, so
    // it stays off: the 7 is apart from the hand, not cut by the edge.
    const reading = lockOn([
      ['n10', 0.98, { x1: 311, y1: 100, x2: 641, y2: 406 }],
      ['n8', 0.97, { x1: 583, y1: 700, x2: 907, y2: 1013 }],
      ['flip_three', 0.97, { x1: 225, y1: 464, x2: 572, y2: 769 }],
      ['n7', 0.97, { x1: 591, y1: 1479, x2: 893, y2: 1762 }],
      ['n12', 0.97, { x1: 216, y1: 941, x2: 530, y2: 1168 }],
      ['x2', 0.95, { x1: 641, y1: 398, x2: 952, y2: 688 }],
      ['plus6', 0.93, { x1: 620, y1: 1075, x2: 903, y2: 1314 }],
    ])
    expect(reading.left.map((t) => t.cls)).toEqual(['n7'])
    const guided = new ScanSession(0.5, { ...DEFAULT_RULES, hand: { copyGap: 0, edgeGuide: 0.2 } })
    let held = guided.step([], PHONE, R, 0)
    for (let t = 0; t <= 2000; t += 125)
      held = guided.step(
        dets([
          ['n8', 0.97, { x1: 583, y1: 700, x2: 907, y2: 1013 }],
          ['n7', 0.97, { x1: 591, y1: 1479, x2: 893, y2: 1762 }],
          ['plus6', 0.93, { x1: 620, y1: 1075, x2: 903, y2: 1314 }],
          ['n12', 0.97, { x1: 216, y1: 941, x2: 530, y2: 1168 }],
        ]),
        PHONE,
        R,
        t,
      )
    expect(held.blockers).toContain('At the edge: 7')
  })
})
