// The Banked mark: a B made of two cards, the off-white one dealt over the
// green one, a gap in the background colour where they cross. Straight at
// the stem, round at the bowls, the lower bowl a little wider and deeper,
// a counter in each. Plain data, so the app (src/brand/Logo.tsx), the SVG
// files and the icon PNGs (scripts/make-icons.mjs) draw the same thing.

export interface Card {
  x: number
  y: number
  w: number
  h: number
  // Corner radii: top left, top right, bottom right, bottom left.
  r: [number, number, number, number]
}

export interface MarkGeometry {
  // The grid it is drawn on: a square this many units across.
  grid: number
  upper: { card: Card; counter: Card }
  lower: { card: Card; counter: Card }
  // The gap round the upper card, as a stroke this wide (half shows).
  gap: number
  // A thin line inset round each card, as a playing card's border; none
  // at small sizes.
  frame?: { inset: number; width: number }
}

// The full mark on a 512 grid. It spans x 140 to 372 and y 100 to 412,
// centred, and every point is inside Android's maskable safe zone (a circle
// of radius 204.8). Stem 76, bowls 64 and 68, horizontals 40 to 48; the
// counters are at least 60 across, so they stay open at 32px.
export const MARK: MarkGeometry = {
  grid: 512,
  upper: {
    card: { x: 140, y: 100, w: 208, h: 148, r: [10, 58, 58, 10] },
    counter: { x: 216, y: 144, w: 68, h: 60, r: [6, 24, 24, 6] },
  },
  lower: {
    card: { x: 140, y: 232, w: 232, h: 180, r: [10, 66, 66, 10] },
    counter: { x: 216, y: 296, w: 88, h: 68, r: [6, 28, 28, 6] },
  },
  gap: 16,
  frame: { inset: 20, width: 6 },
}

// Without the frame and with a wider gap, for marks drawn from about 24 to
// 64px (the lockups in the app).
export const MARK_PLAIN: MarkGeometry = { ...MARK, gap: 24, frame: undefined }

// Snapped to whole pixels for a 32px icon: no frame, a one-pixel gap.
export const MARK_32: MarkGeometry = {
  grid: 32,
  upper: {
    card: { x: 9, y: 6, w: 12, h: 9, r: [1, 4, 4, 1] },
    counter: { x: 13, y: 9, w: 4, h: 3, r: [0.5, 1, 1, 0.5] },
  },
  lower: {
    card: { x: 9, y: 13, w: 14, h: 13, r: [1, 5, 5, 1] },
    counter: { x: 13, y: 18, w: 6, h: 5, r: [0.5, 1.5, 1.5, 0.5] },
  },
  gap: 2,
}

// And for 16px: two-pixel stems and counters, the gap one pixel.
export const MARK_16: MarkGeometry = {
  grid: 16,
  upper: {
    card: { x: 4, y: 2, w: 6, h: 6, r: [0.5, 2, 2, 0.5] },
    counter: { x: 6, y: 4, w: 2, h: 2, r: [0.25, 0.75, 0.75, 0.25] },
  },
  lower: {
    card: { x: 4, y: 7, w: 8, h: 7, r: [0.5, 2.5, 2.5, 0.5] },
    counter: { x: 6, y: 10, w: 3, h: 2, r: [0.25, 0.75, 0.75, 0.25] },
  },
  gap: 2,
}

// The brand's colours: the app's tokens (src/index.css).
export const BRAND = {
  bg: '#0f1110',
  text: '#f2f4f2',
  ok: '#3ddc84',
}

export interface MarkColours {
  // The upper card, and the wordmark.
  fg: string
  // The lower card: green, or fg for the mono versions.
  accent: string
  // The gap and the frame: whatever is behind the mark.
  cut: string
}

export const COLOURS = {
  // The mark as it is: off-white over green, on the dark background.
  full: { fg: BRAND.text, accent: BRAND.ok, cut: BRAND.bg },
  // One colour, on the dark background.
  mono: { fg: BRAND.text, accent: BRAND.text, cut: BRAND.bg },
  // One colour, dark on a light background.
  reversed: { fg: BRAND.bg, accent: BRAND.bg, cut: BRAND.text },
} satisfies Record<string, MarkColours>

// A card as an SVG path.
export function cardPath({ x, y, w, h, r: [tl, tr, br, bl] }: Card): string {
  const n = (v: number) => Math.round(v * 100) / 100
  return [
    `M${n(x + tl)} ${n(y)}`,
    `H${n(x + w - tr)}`,
    `A${tr} ${tr} 0 0 1 ${n(x + w)} ${n(y + tr)}`,
    `V${n(y + h - br)}`,
    `A${br} ${br} 0 0 1 ${n(x + w - br)} ${n(y + h)}`,
    `H${n(x + bl)}`,
    `A${bl} ${bl} 0 0 1 ${n(x)} ${n(y + h - bl)}`,
    `V${n(y + tl)}`,
    `A${tl} ${tl} 0 0 1 ${n(x + tl)} ${n(y)}`,
    'Z',
  ].join('')
}

// A card drawn in by `by` all round, its corners following.
export function inset(c: Card, by: number): Card {
  return {
    x: c.x + by,
    y: c.y + by,
    w: c.w - 2 * by,
    h: c.h - 2 * by,
    r: c.r.map((r) => Math.max(1, r - by)) as Card['r'],
  }
}
