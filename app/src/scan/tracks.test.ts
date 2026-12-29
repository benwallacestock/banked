import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import type { Detection } from './detect'
import {
  CONFIRM_FRAMES,
  easeTracks,
  holdFlags,
  MAX_MISSES,
  SHOW_MARGIN,
  STEADY_MS,
  type Track,
  tickLook,
  updateTracks,
} from './tracks'

function det(cls: CardName, cx: number, score = 0.9, cy = 100): Detection {
  return { cls, score, box: { x1: cx - 20, y1: cy - 30, x2: cx + 20, y2: cy + 30 } }
}

// Runs frames through the tracker, 100 ms apart, and returns the tracks after each.
function run(frames: Detection[][], threshold = 0.5) {
  let tracks: Track[] = []
  return frames.map((frame, i) => (tracks = updateTracks(tracks, frame, i * 100, threshold)))
}

const counted = (tracks: Track[]) => tracks.filter((t) => t.on).map((t) => t.cls)
const countedEach = (frames: Detection[][]) => run(frames).map((t) => counted(t).length)

describe('hysteresis', () => {
  it(`counts a card once ${CONFIRM_FRAMES} frames in a row reach the threshold`, () => {
    expect(CONFIRM_FRAMES).toBe(2)
    expect(countedEach([[det('n7', 100, 0.9)], [det('n7', 100, 0.9)]])).toEqual([0, 1])
    expect(
      countedEach([[det('n7', 100, 0.9)], [det('n7', 100, 0.45)], [det('n7', 100, 0.9)], [det('n7', 100, 0.9)]]),
    ).toEqual([0, 0, 0, 1])
  })

  it('never shows a one-frame spike (the phantom 2 of the phone replay)', () => {
    const frames = [[det('n2', 100, 0.55)], [det('n2', 100, 0.32)], [det('n2', 100, 0.6)], [], [det('n2', 100, 0.4)]]
    expect(countedEach(frames)).toEqual([0, 0, 0, 0, 0])
  })

  it('keeps a card through the score swings of the phone captures, and through a one-frame dip', () => {
    // A +2 between 0.56 and 0.95, dipping well below for one frame at a time.
    const scores = [0.9, 0.56, 0.95, 0.42, 0.88, 0.29, 0.6, 0.12, 0.7, 0.34]
    expect(countedEach(scores.map((s) => [det('plus2', 100, s)]))).toEqual([0, 1, 1, 1, 1, 1, 1, 1, 1, 1])
    expect(0.29).toBeLessThan(0.5 - SHOW_MARGIN)
  })

  it(`stops counting it after ${CONFIRM_FRAMES} frames in a row well below, and counts it again only on confirmation`, () => {
    const scores = [0.9, 0.9, 0.25, 0.2, 0.55, 0.45, 0.55, 0.6]
    expect(countedEach(scores.map((s) => [det('n7', 100, s)]))).toEqual([0, 1, 1, 0, 0, 0, 0, 1])
  })

  it('does not count a card that never reaches the threshold', () => {
    expect(countedEach([[det('n7', 100, 0.45)], [det('n7', 100, 0.48)], [det('n7', 100, 0.49)]])).toEqual([0, 0, 0])
  })

  it('smooths the score', () => {
    const [, second] = run([[det('plus2', 100, 0.56)], [det('plus2', 100, 0.96)]])
    expect(second![0]!.score).toBeCloseTo(0.68)
  })
})

describe('missed frames', () => {
  it(`keeps a card, and its id, through ${MAX_MISSES} missed frames, and drops it on the next`, () => {
    const after = run([[det('n5', 100)], [det('n5', 100)], [], [], [det('n5', 104)], [], [], []])
    expect(after.map((t) => t.map((x) => x.id))).toEqual([[1], [1], [1], [1], [1], [1], [1], []])
    expect(after.map((t) => counted(t).length)).toEqual([0, 1, 1, 1, 1, 1, 1, 0])
    expect(after[2]![0]!.misses).toBe(1)
    expect(after[4]![0]!.misses).toBe(0)
  })

  it('keeps it steady through a missed frame', () => {
    const after = run([
      [det('n5', 100)],
      [det('n5', 100)],
      [],
      [det('n5', 100)],
      [det('n5', 100)],
      [det('n5', 100)],
      [det('n5', 100)],
      [det('n5', 100)],
    ])
    const last = after.at(-1)![0]!
    expect(last.since).toBe(100)
    expect(tickLook(last, 600)).toBe('steady')
  })
})

describe('identity', () => {
  it('keeps one id per card as cards move and are listed in another order', () => {
    const after = run([
      [det('n5', 100), det('n5', 300), det('n7', 200)],
      [det('n7', 205), det('n5', 306), det('n5', 104)],
    ])
    const ids = (t: Track[]) => t.map((x) => [x.id, x.cls, Math.round((x.box.x1 + x.box.x2) / 2)])
    expect(ids(after[0]!)).toEqual([
      [1, 'n5', 100],
      [2, 'n5', 300],
      [3, 'n7', 200],
    ])
    expect(ids(after[1]!)).toEqual([
      [1, 'n5', 104],
      [2, 'n5', 306],
      [3, 'n7', 205],
    ])
  })

  it('does not hand the track of a card to a weak read of its class a card away', () => {
    // The +2 at 100 misses a frame while a weak +2 read sits on the card beside it.
    const after = run([[det('plus2', 100)], [det('plus2', 100)], [det('plus2', 160, 0.35)], [det('plus2', 100)]])
    const real = (t: Track[]) => t.find((x) => x.id === 1)!
    expect(real(after[2]!).box.x1).toBe(80)
    expect(real(after[2]!).on).toBe(true)
    expect(counted(after[3]!)).toEqual(['plus2'])
  })

  it('starts a new track for a card far from any of its class', () => {
    const after = run([[det('n5', 100)], [det('n5', 400)]])
    expect(after[1]!.map((t) => [t.id, t.misses])).toEqual([
      [1, 1],
      [2, 0],
    ])
  })
})

describe('unsure cards', () => {
  const unsureEach = (scores: number[]) =>
    run(scores.map((sc) => [det('x2', 100, sc)])).map((t) => (t[0]?.unsure ? 1 : 0))

  it('are read at 0.25 or more, under the threshold, two frames running, and stay so through one low frame', () => {
    // The x2 under two 10s at 17:31:56, frame by frame.
    expect(unsureEach([0.3, 0.35, 0.22, 0.4, 0.2, 0.18, 0.3])).toEqual([0, 1, 1, 1, 1, 0, 0])
  })

  it('never are while counted', () => {
    expect(unsureEach([0.3, 0.35, 0.9, 0.9, 0.9])).toEqual([0, 1, 1, 0, 0])
  })
})

describe('held flags', () => {
  it(`keep a flag for ${MAX_MISSES} frames after it was last raised, while the card is there and not counted`, () => {
    const [t] = run([[det('x2', 100, 0.3), det('n5', 300, 0.3)]])
    const x2 = t![0]!
    let held = new Map<number, number>()
    const shown: number[][] = []
    for (const flagged of [[x2], [], [], [], [x2]]) {
      held = holdFlags(held, flagged, t!)
      shown.push([...held.keys()])
    }
    expect(shown).toEqual([[1], [1], [1], [], [1]])
    expect([...holdFlags(held, [], []).keys()]).toEqual([])
    expect([...holdFlags(held, [], [{ ...x2, on: true }]).keys()]).toEqual([])
  })
})

describe('one card read as another class', () => {
  // The +2 of the phone replay: read as an x2 for a few frames, on the same box.
  const as = (cls: CardName, score: number) => det(cls, 100, score)

  it('stays one counted card, keeping its label through a few frames of the other class', () => {
    const frames = [
      [as('plus2', 0.9)],
      [as('plus2', 0.9)],
      [as('plus2', 0.24), as('x2', 0.92)],
      [as('plus2', 0.26), as('x2', 0.9)],
      [as('plus2', 0.85), as('x2', 0.2)],
      [as('plus2', 0.9)],
    ]
    const after = run(frames)
    expect(after.map((t) => t.map((x) => `${x.id}${x.cls}${x.on ? '' : ' off'}`))).toEqual([
      ['1plus2 off'],
      ['1plus2'],
      ['1plus2'],
      ['1plus2'],
      ['1plus2'],
      ['1plus2'],
    ])
  })

  it('takes the other label once the model has settled on it', () => {
    const frames = [
      [as('plus2', 0.9)],
      [as('plus2', 0.9)],
      ...Array.from({ length: 4 }, () => [as('plus2', 0.2), as('x2', 0.9)]),
    ]
    expect(run(frames).map((t) => t[0]!.cls)).toEqual(['plus2', 'plus2', 'plus2', 'plus2', 'plus2', 'x2'])
  })

  it('reads the weaker of two cards read as x2 as its next-best class, as no hand holds two', () => {
    // 16:03:26: a blurred +2 read as x2 0.67 and +2 0.56, beside the real x2 at 0.93.
    const real = det('x2', 0.93, 300)
    const frame = [real, as('x2', 0.67), as('plus2', 0.56)]
    expect(
      run([frame, frame])
        .at(-1)!
        .map((t) => `${t.cls}${t.on ? '' : ' off'}`),
    ).toEqual(['x2', 'plus2'])
  })

  it('keeps two cards of a class stacked half a card apart as two', () => {
    const lower = { cls: 'n10' as const, score: 0.9, box: { x1: 0, y1: 50, x2: 40, y2: 110 } }
    const upper = { cls: 'n10' as const, score: 0.9, box: { x1: 0, y1: 20, x2: 40, y2: 80 } }
    expect(
      run([
        [lower, upper],
        [lower, upper],
      ])
        .at(-1)!
        .map((t) => `${t.id}${t.cls}${t.on ? '' : ' off'}`),
    ).toEqual(['1n10', '2n10'])
  })
})

describe('easing and looks', () => {
  it('moves the tick part of the way to the card, never past it', () => {
    const [, moved] = run([[det('n5', 100)], [det('n5', 115)]])
    expect(moved!.map((t) => t.id)).toEqual([1])
    const short = easeTracks(moved!, 16)[0]!
    const long = easeTracks(moved!, 100)[0]!
    expect(short.x).toBeGreaterThan(100)
    expect(long.x).toBeGreaterThan(short.x)
    expect(long.x).toBeLessThan(115)
    expect(easeTracks(moved!, 10_000)[0]!.x).toBeCloseTo(115)
  })

  it('is amber until steady, green after, grey for action cards', () => {
    const [, t] = run([
      [det('n3', 100), det('freeze', 300)],
      [det('n3', 100), det('freeze', 300)],
    ])
    expect(t![0]!.since).toBe(100)
    expect(tickLook(t![0]!, 100 + STEADY_MS - 1)).toBe('settling')
    expect(tickLook(t![0]!, 100 + STEADY_MS)).toBe('steady')
    expect(tickLook(t![1]!, 0)).toBe('action')
  })
})
