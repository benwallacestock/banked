import { describe, expect, it } from 'vitest'
import { CARD_CLASSES } from '../cards'
import { ANCHOR_STRIDE, type Box, detectCards, letterboxGeometry, offsetBox, touchesEdge } from './detect'
import {
  fitRegion,
  frameToStage,
  isPortrait,
  modelRegion,
  readSize,
  regionOfShape,
  turnBox,
  unturnBox,
} from './framing'

// One anchor of class n7 at (cx, cy, w, h) in model input pixels.
function oneCard(cx: number, cy: number, w: number, h: number) {
  const out = new Float32Array(4 * ANCHOR_STRIDE)
  out.set([cx, cy, w, h, 1], 0)
  out[5 + CARD_CLASSES.indexOf('n7')] = 1
  return out
}

describe('modelRegion', () => {
  it('is a landscape strip of a landscape frame', () => {
    expect(modelRegion(1920, 1080, 640, 384)).toEqual({ x: 60, y: 0, w: 1800, h: 1080 })
  })

  it('is a portrait region spanning the width of a portrait frame', () => {
    const r = modelRegion(1080, 1920, 640, 384)
    expect(r).toEqual({ x: 0, y: 60, w: 1080, h: 1800 })
    expect(isPortrait(r)).toBe(true)
  })

  it('fits a 3:4 portrait photo by height', () => {
    expect(modelRegion(3024, 4032, 640, 384)).toEqual({ x: 302, y: 0, w: 2419, h: 4032 })
  })
})

describe('turning a portrait region into the landscape model', () => {
  const box: Box = { x1: 100, y1: 300, x2: 400, y2: 800 }

  it('turns boxes back exactly', () => {
    expect(unturnBox(turnBox(box, 1800), 1800)).toEqual(box)
  })

  it('puts the top of the region on the right of the turned image', () => {
    // A quarter turn clockwise: the region's top edge becomes the turned image's right edge.
    expect(turnBox({ x1: 0, y1: 0, x2: 10, y2: 20 }, 1800)).toEqual({ x1: 1780, y1: 0, x2: 1800, y2: 10 })
  })

  it('maps a model box in a turned portrait region back to frame pixels', () => {
    // A 1080×1920 portrait frame: region 1080×1800 at y 60, turned to 1800×1080
    // and read at r = 384 / 1080.
    const region = modelRegion(1080, 1920, 640, 384)
    const { r } = letterboxGeometry(region.h, region.w, 640, 384)
    expect(r).toBeCloseTo(384 / 1080)
    // A card the model sees in the turned image at x 120..200, y 100..220 (input pixels).
    const [d] = detectCards(oneCard(160, 160, 80, 120), r, 0.5)
    const inRegion = unturnBox(d!.box, region.h)
    const inFrame = offsetBox(inRegion, region.x, region.y)
    // Turned image x 337.5..562.5 is region y 1800-562.5..1800-337.5; turned y is region x.
    expect(inFrame.x1).toBeCloseTo(281.25)
    expect(inFrame.x2).toBeCloseTo(618.75)
    expect(inFrame.y1).toBeCloseTo(60 + 1237.5)
    expect(inFrame.y2).toBeCloseTo(60 + 1462.5)
  })

  it('applies the edge rule to the turned-back box in region pixels', () => {
    const region = { w: 1080, h: 1800 }
    // Near the region's bottom edge, which is the turned image's left edge.
    const nearBottom = unturnBox({ x1: 2, y1: 400, x2: 300, y2: 600 }, region.h)
    expect(nearBottom.y2).toBe(1798)
    expect(touchesEdge(nearBottom, region.w, region.h, 4 / (384 / 1080))).toBe(true)
    const inside = unturnBox({ x1: 300, y1: 400, x2: 600, y2: 600 }, region.h)
    expect(touchesEdge(inside, region.w, region.h, 4 / (384 / 1080))).toBe(false)
  })
})

describe('showing the region on the stage', () => {
  it('fills a portrait stage with a portrait region', () => {
    const region = modelRegion(1080, 1920, 640, 384)
    const view = fitRegion(region, 390, 650)
    expect(view.width).toBeCloseTo(390)
    expect(view.height).toBeCloseTo(650)
    // The region's corners land on the view's corners.
    expect(frameToStage(view, region, region.x, region.y)).toEqual({ x: 0, y: 0 })
    const far = frameToStage(view, region, region.x + region.w, region.y + region.h)
    expect(far.x).toBeCloseTo(390)
    expect(far.y).toBeCloseTo(650)
  })

  it('centres a landscape region on a portrait stage', () => {
    const region = modelRegion(1920, 1080, 640, 384)
    const view = fitRegion(region, 390, 650)
    expect(view.width).toBeCloseTo(390)
    expect(view.height).toBeCloseTo(234)
    expect(view.top).toBeCloseTo(208)
    // A card centred in the region shows centred on the stage.
    const c = frameToStage(view, region, 960, 540)
    expect(c.x).toBeCloseTo(195)
    expect(c.y).toBeCloseTo(325)
  })
})

describe('readSize', () => {
  const landscape = { w: 640, h: 384 }

  it('reads a landscape region at the size it takes in the model', () => {
    expect(readSize({ x: 0, y: 0, w: 1920, h: 1080 }, landscape, null)).toEqual({ w: 640, h: 360 })
    expect(readSize({ x: 0, y: 0, w: 1800, h: 1080 }, landscape, null)).toEqual({ w: 640, h: 384 })
  })

  it('reads a portrait region at the turned size, turned back', () => {
    // The phone's 1080×1800 region turns to 1800×1080, which fills 640×384.
    expect(readSize({ x: 0, y: 60, w: 1080, h: 1800 }, landscape, null)).toEqual({ w: 384, h: 640 })
  })

  it('reads a portrait region at the size of the portrait export when there is one', () => {
    expect(readSize({ x: 0, y: 0, w: 1080, h: 1920 }, landscape, { w: 384, h: 640 })).toEqual({ w: 360, h: 640 })
  })
})

describe('regionOfShape', () => {
  it('takes the camera strip’s shape across a portrait frame, read as it is', () => {
    // A phone held upright: 1080×1920, a 390×220 strip.
    const region = regionOfShape(1080, 1920, 390 / 220)
    expect(region).toEqual({ x: 0, y: 655, w: 1080, h: 609 })
    expect(isPortrait(region)).toBe(false)
    const size = readSize(region, { w: 640, h: 384 }, null)
    expect(size.w).toBe(640)
    expect(size.h).toBeLessThanOrEqual(384)
  })

  it('crops the sides of a wider frame', () => {
    expect(regionOfShape(1920, 1080, 390 / 220)).toEqual({ x: 2, y: 0, w: 1915, h: 1080 })
  })

  it('gives modelRegion its shape', () => {
    expect(modelRegion(1920, 1080, 640, 384)).toEqual(regionOfShape(1920, 1080, 640 / 384))
  })
})
