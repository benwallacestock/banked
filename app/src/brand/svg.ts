import { cardPath, inset, MARK, type MarkColours, type MarkGeometry } from './mark.ts'
import { type Letter, WORDMARK } from './wordmark.ts'

// The mark and the lockups as SVG markup, for the app (src/brand/Logo.tsx),
// the files in public/brand (scripts/make-icons.mjs) and the share image.

// The mark's shapes, in its grid's units: the green card with its counter,
// its frame, then the off-white card over it with the gap round it, and
// its frame.
export function markShapes(g: MarkGeometry, c: MarkColours): string {
  const frame = (card: MarkGeometry['upper']['card']) =>
    g.frame
      ? `<path d="${cardPath(inset(card, g.frame.inset))}" fill="none" stroke="${c.cut}" stroke-width="${g.frame.width}"/>`
      : ''
  return [
    `<path d="${cardPath(g.lower.card)}${cardPath(g.lower.counter)}" fill="${c.accent}" fill-rule="evenodd"/>`,
    frame(g.lower.card),
    `<path d="${cardPath(g.upper.card)}${cardPath(g.upper.counter)}" fill="${c.fg}" fill-rule="evenodd" stroke="${c.cut}" stroke-width="${g.gap}" paint-order="stroke"/>`,
    frame(g.upper.card),
  ].join('')
}

// Clear space round the mark: 64 units of the 512 grid on every side
// (about a fifth of its height, a little less than the stem).
export const CLEAR = 64
const MARK_BOX = { x: 140, y: 100, w: 232, h: 312 }

// The mark alone with its clear space; or on a square tile (an icon), the
// mark scaled about the centre.
export function markSvg(
  g: MarkGeometry,
  c: MarkColours,
  tile?: { fill: string; radius: number; scale?: number },
): string {
  if (!tile) {
    const s = g.grid / MARK.grid
    const box = [MARK_BOX.x - CLEAR, MARK_BOX.y - CLEAR, MARK_BOX.w + 2 * CLEAR, MARK_BOX.h + 2 * CLEAR].map(
      (v) => v * s,
    )
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}">${markShapes(g, c)}</svg>`
  }
  const half = g.grid / 2
  const scale = tile.scale ?? 1
  const shapes =
    scale === 1
      ? markShapes(g, c)
      : `<g transform="translate(${half} ${half}) scale(${scale}) translate(${-half} ${-half})">${markShapes(g, c)}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.grid} ${g.grid}"><rect width="${g.grid}" height="${g.grid}" rx="${tile.radius}" fill="${tile.fill}"/>${shapes}</svg>`
}

export interface LockupLayout {
  // The mark's transform, from its 512 grid into the word's font units
  // (baseline at y 0, capitals up to y -700).
  mark: { x: number; y: number; scale: number }
  // The letters drawn, and how far to move them.
  letters: Letter[]
  shift: number
  // The drawing's extent, without clear space.
  box: { x: number; y: number; w: number; h: number }
}

const CAP = WORDMARK.capHeight

// The horizontal lockup: the mark 1.32 times the cap height, centred on the
// capitals, then the whole word a third of a cap height away.
export function lockupLayout(): LockupLayout {
  const scale = (CAP * 1.32) / MARK_BOX.h
  const markWidth = MARK_BOX.w * scale
  // The B's outline starts 46 units in.
  const shift = markWidth + CAP * 0.3 - 46
  const top = -CAP / 2 - (MARK_BOX.h / 2) * scale
  return {
    mark: { x: -MARK_BOX.x * scale, y: top - MARK_BOX.y * scale, scale },
    letters: WORDMARK.letters,
    shift,
    box: { x: 0, y: top, w: shift + WORDMARK.width - 40, h: MARK_BOX.h * scale },
  }
}

// The display lockup: the mark is the word's B, its height the cap height.
// Only for large branding: never under about 40px cap height.
export function displayLayout(): LockupLayout {
  const scale = CAP / MARK_BOX.h
  const left = 46
  const markRight = left + MARK_BOX.w * scale
  // 'a' sits where it would after the B, moved to follow the mark's bowls.
  const shift = markRight - 618 + 14
  return {
    mark: { x: left - MARK_BOX.x * scale, y: -CAP - MARK_BOX.y * scale, scale },
    letters: WORDMARK.letters.slice(1),
    shift,
    box: { x: left, y: -CAP, w: shift + WORDMARK.width - left - 40, h: CAP },
  }
}

function lockupShapes(layout: LockupLayout, g: MarkGeometry, c: MarkColours): string {
  const { mark } = layout
  const markScale = (mark.scale * MARK.grid) / g.grid
  return [
    `<g transform="translate(${r(mark.x)} ${r(mark.y)}) scale(${r(markScale, 4)})">${markShapes(g, c)}</g>`,
    `<g transform="translate(${r(layout.shift)} 0)" fill="${c.fg}">`,
    ...layout.letters.map((l) => `<path d="${l.d}"/>`),
    '</g>',
  ].join('')
}

// A lockup as an SVG, with clear space of half the cap height all round.
export function lockupSvg(layout: LockupLayout, g: MarkGeometry, c: MarkColours, background?: string): string {
  const pad = CAP / 2
  const { x, y, w, h } = layout.box
  const view = [x - pad, y - pad, w + 2 * pad, h + 2 * pad].map((v) => r(v))
  const bg = background
    ? `<rect x="${view[0]}" y="${view[1]}" width="${view[2]}" height="${view[3]}" fill="${background}"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(' ')}">${bg}${lockupShapes(layout, g, c)}</svg>`
}

// The same without the clear space, for placing in the app at a height.
export function lockupInner(layout: LockupLayout, g: MarkGeometry, c: MarkColours): { svg: string; ratio: number } {
  const { x, y, w, h } = layout.box
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, w, h].map((v) => r(v)).join(' ')}" width="100%" height="100%" aria-hidden="true">${lockupShapes(layout, g, c)}</svg>`,
    ratio: w / h,
  }
}

const r = (v: number, places = 1) => Math.round(v * 10 ** places) / 10 ** places
