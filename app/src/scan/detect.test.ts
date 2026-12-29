import { describe, expect, it } from 'vitest'
import { CARD_CLASSES, type CardName } from '../cards'
import {
  ANCHOR_STRIDE,
  bestPerClass,
  boxRelation,
  cardsApart,
  detectCards,
  letterboxGeometry,
  letterboxTensor,
  NUM_CLASSES,
  offsetBox,
  sameCard,
  touchesEdge,
} from './detect'
import { modelRegion } from './framing'

// An output tensor with the given anchors; every other anchor is empty.
function output(
  anchors: { cx: number; cy: number; w: number; h: number; obj: number; probs: Partial<Record<CardName, number>> }[],
  total = 10,
) {
  const out = new Float32Array(total * ANCHOR_STRIDE)
  anchors.forEach((a, i) => {
    const o = i * ANCHOR_STRIDE
    out.set([a.cx, a.cy, a.w, a.h, a.obj], o)
    for (const [cls, p] of Object.entries(a.probs)) out[o + 5 + CARD_CLASSES.indexOf(cls as CardName)] = p
  })
  return out
}

describe('letterboxGeometry', () => {
  it('scales to fit and truncates like int()', () => {
    // A 4:3 photo in a 640×384 input is limited by height.
    expect(letterboxGeometry(4032, 3024, 640, 384)).toEqual({ r: 384 / 3024, nw: 512, nh: 384 })
    // A wide frame is limited by width.
    expect(letterboxGeometry(1920, 1080, 640, 384)).toEqual({ r: 1 / 3, nw: 640, nh: 360 })
    expect(letterboxGeometry(1001, 601, 640, 384).nw).toBe(Math.trunc(1001 * Math.min(384 / 601, 640 / 1001)))
  })
})

describe('letterboxTensor', () => {
  function rgba(w: number, h: number, pixel: (x: number, y: number) => [number, number, number]) {
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        data.set([...pixel(x, y), 255], (y * w + x) * 4)
      }
    }
    return { data, width: w, height: h }
  }

  it('writes BGR planes at the top left and pads with 114', () => {
    const { tensor, nw, nh } = letterboxTensor(
      rgba(8, 4, () => [10, 20, 30]),
      8,
      8,
    )
    expect([nw, nh]).toEqual([8, 4])
    const plane = 64
    // Inside the image: B, G, R planes.
    expect([tensor[0], tensor[plane], tensor[2 * plane]]).toEqual([30, 20, 10])
    // Below it: padding.
    expect([tensor[5 * 8], tensor[plane + 5 * 8], tensor[2 * plane + 63]]).toEqual([114, 114, 114])
  })

  it('copies pixels unchanged at scale 1', () => {
    const src = rgba(4, 4, (x, y) => [x * 50, y * 50, 7])
    const { tensor } = letterboxTensor(src, 4, 4)
    expect(Array.from(tensor.slice(32, 48))).toEqual([
      0, 50, 100, 150, 0, 50, 100, 150, 0, 50, 100, 150, 0, 50, 100, 150,
    ])
    expect(Array.from(tensor.slice(16, 32))).toEqual([
      0, 0, 0, 0, 50, 50, 50, 50, 100, 100, 100, 100, 150, 150, 150, 150,
    ])
  })

  it('leaves nothing of the last frame in a reused buffer', () => {
    const out = new Float32Array(3 * 4 * 4)
    letterboxTensor(
      rgba(4, 2, () => [1, 2, 3]),
      4,
      4,
      out,
    )
    // A frame that fills the input is written whole, with no padding pass.
    letterboxTensor(
      rgba(4, 4, () => [9, 9, 9]),
      4,
      4,
      out,
    )
    expect(new Set(out)).toEqual(new Set([9]))
    // One that does not is padded again below it.
    letterboxTensor(
      rgba(4, 2, () => [5, 5, 5]),
      4,
      4,
      out,
    )
    expect(Array.from(out.slice(8, 16))).toEqual([114, 114, 114, 114, 114, 114, 114, 114])
  })

  it('averages pairs of pixels when halving, as INTER_LINEAR does', () => {
    // Columns alternate 0 and 100; halving samples between each pair.
    const { tensor } = letterboxTensor(
      rgba(8, 2, (x) => [x % 2 ? 100 : 0, 0, 0]),
      4,
      1,
    )
    expect(Array.from(tensor.slice(2 * 4, 3 * 4))).toEqual([50, 50, 50, 50])
  })
})

describe('bestPerClass', () => {
  it('scores each anchor by objectness times its top class and keeps the best per class', () => {
    const out = output([
      { cx: 100, cy: 50, w: 20, h: 30, obj: 0.9, probs: { n7: 0.8, n1: 0.1 } },
      { cx: 102, cy: 51, w: 20, h: 30, obj: 0.95, probs: { n7: 0.9 } },
      { cx: 300, cy: 50, w: 20, h: 30, obj: 0.8, probs: { plus4: 0.9 } },
    ])
    const found = bestPerClass(out, 1, 0.5)
    expect(found.map((d) => d.cls)).toEqual(['n7', 'plus4'])
    expect(found[0]!.score).toBeCloseTo(0.95 * 0.9)
    expect(found[0]!.box).toEqual({ x1: 92, y1: 36, x2: 112, y2: 66 })
  })

  it('lets an anchor vote only for its top class', () => {
    // n1 at 0.6 would pass on its own, but this anchor votes n7.
    const found = bestPerClass(output([{ cx: 10, cy: 10, w: 4, h: 4, obj: 1, probs: { n7: 0.7, n1: 0.6 } }]), 1, 0.5)
    expect(found.map((d) => d.cls)).toEqual(['n7'])
  })

  it('keeps overlapping boxes of different classes (there is no NMS)', () => {
    const out = output([
      { cx: 50, cy: 50, w: 40, h: 60, obj: 0.9, probs: { n3: 0.9 } },
      { cx: 52, cy: 50, w: 40, h: 60, obj: 0.9, probs: { n8: 0.9 } },
    ])
    expect(bestPerClass(out, 1, 0.5).map((d) => d.cls)).toEqual(['n3', 'n8'])
  })

  it('drops classes under the floor and divides boxes by r', () => {
    const out = output([
      { cx: 64, cy: 32, w: 16, h: 32, obj: 0.9, probs: { x2: 0.9 } },
      { cx: 10, cy: 10, w: 4, h: 4, obj: 0.5, probs: { freeze: 0.5 } },
    ])
    const found = bestPerClass(out, 0.5, 0.3)
    expect(found).toHaveLength(1)
    expect(found[0]!.box).toEqual({ x1: 112, y1: 32, x2: 144, y2: 96 })
  })

  it('reads every class in docs/classes.md order', () => {
    expect(NUM_CLASSES).toBe(23)
    const out = output([{ cx: 1, cy: 1, w: 1, h: 1, obj: 1, probs: { back: 1 } }])
    expect(bestPerClass(out, 1, 0.5)[0]!.cls).toBe('back')
  })
})

describe('mapping boxes back to the frame', () => {
  it('goes from input pixels through r and the crop offset to frame pixels', () => {
    // A 1920×1080 frame: crop 1800×1080 at x 60, read at r = 384 / 1080.
    const crop = modelRegion(1920, 1080, 640, 384)
    const { r } = letterboxGeometry(crop.w, crop.h, 640, 384)
    const out = output([{ cx: 320, cy: 192, w: 64, h: 96, obj: 1, probs: { n5: 1 } }])
    const [d] = bestPerClass(out, r, 0.5)
    const box = offsetBox(d!.box, crop.x, crop.y)
    expect(box.x1).toBeCloseTo(60 + 900 - 90)
    expect(box.x2).toBeCloseTo(60 + 900 + 90)
    expect(box.y1).toBeCloseTo(540 - 135)
    expect(box.y2).toBeCloseTo(540 + 135)
  })
})

describe('touchesEdge', () => {
  it('is true within the margin of any side', () => {
    const inside = { x1: 10, y1: 10, x2: 90, y2: 50 }
    expect(touchesEdge(inside, 100, 60, 4)).toBe(false)
    expect(touchesEdge({ ...inside, x1: 3 }, 100, 60, 4)).toBe(true)
    expect(touchesEdge({ ...inside, y2: 57 }, 100, 60, 4)).toBe(true)
    expect(touchesEdge({ ...inside, x2: 100 }, 100, 60, 4)).toBe(true)
  })
})

describe('detectCards', () => {
  const card = (cx: number, obj: number, w = 40, h = 60) => ({ cx, cy: 100, w, h, obj, probs: { n5: 1 } })

  it('collapses boxes of one card into the best of them', () => {
    // Three anchors on one card, a little apart, and one inside it, smaller.
    const out = output([card(100, 0.9), card(104, 0.8), card(97, 0.7), card(100, 0.6, 16, 24)])
    const found = detectCards(out, 1, 0.5)
    expect(found).toHaveLength(1)
    expect(found[0]!.score).toBeCloseTo(0.9)
  })

  it('keeps two cards of a class that sit apart, best first', () => {
    const found = detectCards(output([card(300, 0.7), card(100, 0.9), card(102, 0.8)]), 1, 0.5)
    expect(found.map((d) => [d.cls, Math.round(d.score * 10)])).toEqual([
      ['n5', 9],
      ['n5', 7],
    ])
  })

  it('agrees with bestPerClass on the first box of each class', () => {
    const out = output([card(300, 0.7), card(100, 0.9), { cx: 500, cy: 100, w: 40, h: 60, obj: 0.8, probs: { n7: 1 } }])
    expect(bestPerClass(out, 1, 0.5)).toEqual(detectCards(out, 1, 0.5).filter((d) => d.score > 0.75))
  })
})

describe('box relations', () => {
  const a = { x1: 0, y1: 0, x2: 10, y2: 10 }

  it('measures overlap, containment and size', () => {
    expect(boxRelation(a, { x1: 5, y1: 0, x2: 15, y2: 10 })).toEqual({ iou: 50 / 150, inside: 0.5, size: 1 })
    expect(boxRelation(a, { x1: 2, y1: 2, x2: 6, y2: 6 })).toEqual({ iou: 16 / 100, inside: 1, size: 0.16 })
    expect(boxRelation(a, { x1: 20, y1: 0, x2: 30, y2: 10 }).iou).toBe(0)
  })

  it('calls boxes with centres under 0.4 card widths apart, or one inside another, the same card', () => {
    expect(cardsApart(a, { x1: 3, y1: 0, x2: 13, y2: 10 })).toBeCloseTo(0.3)
    expect(sameCard(a, { x1: 3, y1: 0, x2: 13, y2: 10 })).toBe(true)
    expect(sameCard(a, { x1: 2, y1: 2, x2: 6, y2: 6 })).toBe(true)
    // Half a card along, overlapping by half: one card lying over another.
    expect(sameCard(a, { x1: 5, y1: 0, x2: 15, y2: 10 })).toBe(false)
    expect(sameCard(a, { x1: 8, y1: 0, x2: 18, y2: 10 })).toBe(false)
  })

  it('measures card widths by the fuller box, so a half-hidden card is not too close', () => {
    // A 10-wide card and a 4-wide sliver of another whose centre is 5 along.
    expect(cardsApart(a, { x1: 8, y1: 2, x2: 12, y2: 8 })).toBeCloseTo(0.5)
  })
})
