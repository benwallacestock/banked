// Which part of a camera frame the model reads, how it reaches the model,
// and where it sits on screen.
//
// A landscape frame gives the model a landscape region in the model's shape
// (640×384 by default). A portrait frame gives it a portrait region of the
// same shape turned (384×640), spanning the frame's width, so the cards are
// as large as they can be. A portrait region goes to a portrait export of the
// model when there is one; otherwise it is turned a quarter turn clockwise
// into the landscape model, which then sees the cards on their side, and the
// boxes are turned back.

import { type Box, letterboxGeometry, type Rect } from './detect'

// The largest centred rectangle of the model's shape inside a frame: landscape
// for a landscape (or square) frame, portrait for a portrait frame. inW and
// inH are the landscape model's input size.
export function modelRegion(frameW: number, frameH: number, inW: number, inH: number): Rect {
  const long = Math.max(inW, inH)
  const short = Math.min(inW, inH)
  return regionOfShape(frameW, frameH, frameH > frameW ? short / long : long / short)
}

// The largest centred rectangle of a shape (width over height) inside a
// frame. The entry screen's camera strip sends this region, in the strip's
// own shape, so what shows is what the model reads; a region wider than
// tall is read as it is, one taller than wide is turned (readSize).
export function regionOfShape(frameW: number, frameH: number, aspect: number): Rect {
  if (frameW / frameH > aspect) {
    const w = Math.round(frameH * aspect)
    return { x: Math.floor((frameW - w) / 2), y: 0, w, h: frameH }
  }
  const h = Math.round(frameW / aspect)
  return { x: 0, y: Math.floor((frameH - h) / 2), w: frameW, h }
}

export function isPortrait(rect: { w: number; h: number }): boolean {
  return rect.h > rect.w
}

// A box in the image turned a quarter turn clockwise (whose width is the
// original's height h) back to the original's pixels. Turning clockwise takes
// (x, y) to (h - y, x).
export function unturnBox(box: Box, h: number): Box {
  return { x1: box.y1, y1: h - box.x2, x2: box.y2, y2: h - box.x1 }
}

// The reverse, for tests and for drawing: a box in the original's pixels to
// the turned image's.
export function turnBox(box: Box, h: number): Box {
  return { x1: h - box.y2, y1: box.x1, x2: h - box.y1, y2: box.x2 }
}

// Where the region shows on a stage stageW × stageH (CSS pixels): as large as
// it fits, centred. Frame pixel (x, y) shows at (left + (x - region.x) × scale,
// top + (y - region.y) × scale).
export interface View {
  scale: number
  left: number
  top: number
  width: number
  height: number
}

export function fitRegion(region: Rect, stageW: number, stageH: number): View {
  const scale = Math.min(stageW / region.w, stageH / region.h)
  const width = region.w * scale
  const height = region.h * scale
  return { scale, left: (stageW - width) / 2, top: (stageH - height) / 2, width, height }
}

export function frameToStage(view: View, region: Rect, x: number, y: number): { x: number; y: number } {
  return { x: view.left + (x - region.x) * view.scale, y: view.top + (y - region.y) * view.scale }
}

// The size to read a camera region at so that it reaches the model's input
// at its own scale: no full-resolution frame is read back or resized on the
// CPU. For a portrait region without a portrait export that is the size the
// turned image takes in the landscape model, turned back.
export function readSize(
  region: Rect,
  landscape: { w: number; h: number },
  portrait: { w: number; h: number } | null,
): { w: number; h: number } {
  if (!isPortrait(region)) {
    const lb = letterboxGeometry(region.w, region.h, landscape.w, landscape.h)
    return { w: lb.nw, h: lb.nh }
  }
  if (portrait) {
    const lb = letterboxGeometry(region.w, region.h, portrait.w, portrait.h)
    return { w: lb.nw, h: lb.nh }
  }
  const turned = letterboxGeometry(region.h, region.w, landscape.w, landscape.h)
  return { w: turned.nh, h: turned.nw }
}
