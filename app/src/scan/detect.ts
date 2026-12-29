// What the browser must do around the detector, ported from
// training/banked_train/detect.py so the page reads a frame exactly as
// `banked-eval-hands` reads a photo:
//
// - input: float32 [1, 3, H, W], BGR, values 0-255, no normalisation. The
//   image is scaled by r = min(H / h, W / w), placed at the top left, and the
//   rest padded with grey 114 (letterbox), resized as cv2.INTER_LINEAR does.
// - output: float32 [1, N, 5 + 23]. Per anchor: centre x, centre y, width,
//   height in input pixels (the anchor grid is baked into the export),
//   objectness, then the class probabilities. Sigmoids are already applied.
// - each anchor votes for its top class only, scored objectness × that
//   class's probability. Training keeps the best box per class; the page
//   also keeps further boxes of a class that are clearly other cards
//   (detectCards), so a hand with two 5s shows both.

import { CARD_CLASSES, type CardName } from '../cards'

export const NUM_CLASSES = CARD_CLASSES.length
export const ANCHOR_STRIDE = 5 + NUM_CLASSES
export const PAD_VALUE = 114

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Box {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface Detection {
  cls: CardName
  score: number
  // In source-image pixels.
  box: Box
}

export interface Letterbox {
  // Source pixels × r = input pixels.
  r: number
  // The size of the scaled image inside the input; the rest is padding.
  nw: number
  nh: number
}

// As detect.letterbox: r = min(H / h, W / w), and int() truncates.
export function letterboxGeometry(srcW: number, srcH: number, inW: number, inH: number): Letterbox {
  const r = Math.min(inH / srcH, inW / srcW)
  return { r, nw: Math.trunc(srcW * r), nh: Math.trunc(srcH * r) }
}

// cv2.INTER_LINEAR's coefficients for one axis: source index and two 11-bit
// fixed-point weights per destination pixel, with its half-pixel centres and
// edge clamping.
const COEF_BITS = 11
const COEF_SCALE = 1 << COEF_BITS

function linearTaps(src: number, dst: number) {
  const scale = src / dst
  const index = new Int32Array(dst)
  const w0 = new Int32Array(dst)
  const w1 = new Int32Array(dst)
  for (let d = 0; d < dst; d++) {
    let f = Math.fround((d + 0.5) * scale - 0.5)
    let s = Math.floor(f)
    f = Math.fround(f - s)
    if (s < 0) {
      s = 0
      f = 0
    }
    if (s >= src - 1) {
      s = src - 1
      f = 0
    }
    index[d] = s
    w0[d] = Math.round((1 - f) * COEF_SCALE)
    w1[d] = Math.round(f * COEF_SCALE)
  }
  return { index, w0, w1 }
}

export interface Pixels {
  // RGBA, as ImageData holds it.
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

// The model input for an RGBA image: letterboxed, BGR planes, 0-255 floats.
// Pass `out` to reuse a buffer between frames.
export function letterboxTensor(
  src: Pixels,
  inW: number,
  inH: number,
  out: Float32Array = new Float32Array(3 * inW * inH),
): { tensor: Float32Array } & Letterbox {
  const lb = letterboxGeometry(src.width, src.height, inW, inH)
  const { nw, nh } = lb
  if (nw < inW || nh < inH) out.fill(PAD_VALUE)
  const plane0 = inW * inH
  // A camera frame arrives at the input's own scale (framing.readSize): the
  // taps would copy each pixel as it is, so copy it, a third of the work.
  if (src.width === nw && src.height === nh) {
    const data = src.data
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        const i = (y * nw + x) * 4
        const o = y * inW + x
        out[o] = data[i + 2]!
        out[plane0 + o] = data[i + 1]!
        out[2 * plane0 + o] = data[i]!
      }
    }
    return { tensor: out, ...lb }
  }
  const xs = linearTaps(src.width, nw)
  const ys = linearTaps(src.height, nh)
  const plane = inW * inH
  const data = src.data
  const stride = src.width * 4
  // Horizontal pass for two source rows, each rounded to whole values, then
  // the vertical blend, rounded again. That two-step rounding is what
  // cv2.resize gives on Apple silicon (its KleidiCV and carotene backends),
  // where training and banked-eval-hands run: identical at the ratios a
  // camera frame and the stand-in photos use, within 1 of 255 for very large
  // photos. Plain OpenCV rounds once and differs by 1 in about a tenth of values.
  const half = COEF_SCALE / 2
  const row0 = new Int32Array(nw * 3)
  const row1 = new Int32Array(nw * 3)
  const horizontal = (sy: number, row: Int32Array) => {
    const base = sy * stride
    for (let x = 0; x < nw; x++) {
      const a = base + xs.index[x]! * 4
      const b = xs.index[x]! + 1 < src.width ? a + 4 : a
      const w0 = xs.w0[x]!
      const w1 = xs.w1[x]!
      row[x * 3] = (data[a]! * w0 + data[b]! * w1 + half) >> COEF_BITS
      row[x * 3 + 1] = (data[a + 1]! * w0 + data[b + 1]! * w1 + half) >> COEF_BITS
      row[x * 3 + 2] = (data[a + 2]! * w0 + data[b + 2]! * w1 + half) >> COEF_BITS
    }
  }
  for (let y = 0; y < nh; y++) {
    const sy = ys.index[y]!
    horizontal(sy, row0)
    horizontal(Math.min(sy + 1, src.height - 1), row1)
    const b0 = ys.w0[y]!
    const b1 = ys.w1[y]!
    const rowOut = y * inW
    for (let x = 0; x < nw; x++) {
      for (let c = 0; c < 3; c++) {
        const v = (b0 * row0[x * 3 + c]! + b1 * row1[x * 3 + c]! + half) >> COEF_BITS
        // RGBA in, BGR planes out.
        // biome-ignore lint/complexity/useMathMinMax: a per-pixel loop, kept to plain comparisons
        out[(2 - c) * plane + rowOut + x] = v < 0 ? 0 : v > 255 ? 255 : v
      }
    }
  }
  return { tensor: out, ...lb }
}

// Two boxes of one class are the same card seen twice when their centres are
// less than this far apart, in card widths (the shorter side of the fuller
// box, which may be the only whole card when one partly covers the other).
// Overlap alone merged two 10s stacked half a card apart on the phone
// (centres 0.49 and 0.60 card widths apart, IoU 0.26 and 0.14). On the
// generator's 800 held-out images this rule, with the hand's second-card
// rule (hand.ts), finds 55 of 68 labelled second number cards (41 with the
// old overlap rules) for a false second card in 2.4% of images (2.3%). A
// box lying almost wholly inside another (SAME_CARD_INSIDE of it, such as a
// box on a card's number alone) is the same card too; that made no
// difference on those images, but keeps a stray part-box from being a card.
export const SAME_CARD_APART = 0.4
export const SAME_CARD_INSIDE = 0.8
// No hand holds more of one class than this; more boxes are noise.
const MAX_PER_CLASS = 4

export interface BoxRelation {
  iou: number
  // The overlap as a share of the smaller box: 1 when one lies inside the other.
  inside: number
  // Smaller area over larger.
  size: number
}

export function boxRelation(a: Box, b: Box): BoxRelation {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1))
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1))
  const overlap = ix * iy
  const areaA = (a.x2 - a.x1) * (a.y2 - a.y1)
  const areaB = (b.x2 - b.x1) * (b.y2 - b.y1)
  const small = Math.min(areaA, areaB)
  const large = Math.max(areaA, areaB)
  return {
    iou: overlap > 0 ? overlap / (areaA + areaB - overlap) : 0,
    inside: small > 0 ? overlap / small : 0,
    size: large > 0 ? small / large : 0,
  }
}

// How far apart two boxes' centres are, in card widths (see above).
export function cardsApart(a: Box, b: Box): number {
  const unit = Math.max(Math.min(a.x2 - a.x1, a.y2 - a.y1), Math.min(b.x2 - b.x1, b.y2 - b.y1))
  return unit > 0 ? Math.hypot(a.x1 + a.x2 - b.x1 - b.x2, a.y1 + a.y2 - b.y1 - b.y2) / 2 / unit : 0
}

export function sameCard(a: Box, b: Box): boolean {
  return cardsApart(a, b) < SAME_CARD_APART || boxRelation(a, b).inside >= SAME_CARD_INSIDE
}

// Every card the model sees, scoring at least `floor`, in class order and
// best first within a class. Each anchor votes for its top class only, scored
// objectness × that class's probability. Boxes of a class that are the same
// card seen twice collapse into the best of them; boxes far enough apart stay
// separate, so two cards of a class show as two. The first of each class is
// exactly training's best_per_class. Boxes are divided by r, so they are in
// the letterboxed image's pixels. `classes` names the model's output columns,
// from its json (models.ts); every export so far has CARD_CLASSES.
export function detectCards(
  output: Float32Array,
  r: number,
  floor: number,
  classes: readonly CardName[] = CARD_CLASSES,
): Detection[] {
  const stride = 5 + classes.length
  const anchors = Math.floor(output.length / stride)
  const votes: { i: number; cls: number; score: number }[] = []
  for (let i = 0; i < anchors; i++) {
    const o = i * stride
    // argmax over the class probabilities; the first wins a tie, as in numpy.
    let cls = 0
    let p = output[o + 5]!
    for (let c = 1; c < classes.length; c++) {
      const q = output[o + 5 + c]!
      if (q > p) {
        p = q
        cls = c
      }
    }
    const score = Math.fround(output[o + 4]! * p)
    if (score >= floor) votes.push({ i, cls, score })
  }
  // Best first; the sort is stable, so the first anchor wins a tie, as in numpy.
  votes.sort((a, b) => b.score - a.score)
  const kept: Detection[][] = classes.map(() => [])
  for (const { i, cls, score } of votes) {
    const same = kept[cls]!
    if (same.length >= MAX_PER_CLASS) continue
    const o = i * stride
    const cx = output[o]! / r
    const cy = output[o + 1]! / r
    const w = output[o + 2]! / r
    const h = output[o + 3]! / r
    const box = { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 }
    if (same.some((d) => sameCard(d.box, box))) continue
    same.push({ cls: classes[cls]!, score, box })
  }
  return kept.flat()
}

// The single best detection of each class, as training's best_per_class.
export function bestPerClass(
  output: Float32Array,
  r: number,
  floor: number,
  classes: readonly CardName[] = CARD_CLASSES,
): Detection[] {
  return detectCards(output, r, floor, classes).filter((d, i, all) => i === 0 || all[i - 1]!.cls !== d.cls)
}

// Moves a box from crop pixels into the full frame's pixels.
export function offsetBox(box: Box, dx: number, dy: number): Box {
  return { x1: box.x1 + dx, y1: box.y1 + dy, x2: box.x2 + dx, y2: box.y2 + dy }
}

// True when a box (in crop pixels) reaches within `margin` of the crop's edge,
// so the card may be cut off.
export function touchesEdge(box: Box, w: number, h: number, margin: number): boolean {
  return box.x1 <= margin || box.y1 <= margin || box.x2 >= w - margin || box.y2 >= h - margin
}

export function boxCentre(box: Box): { x: number; y: number } {
  return { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 }
}
