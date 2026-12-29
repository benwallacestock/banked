// The marks drawn over the cards in the strip: one per card, at its eased
// centre (tracks.ts), so a mark keeps its place and identity from frame to
// frame: a small rounded badge with the card's value ('10', '+8', '×2').
// (A dot and corner brackets were tried on the phone; the badge was chosen.)
//
// The states differ by more than colour: settled has a tick, checking a
// dashed border, a partly hidden card carries a '?', and a card left out of
// the hand is a circle with a slash.

import { CARDS, type CardName } from '../cards'
import type { Track } from './tracks'

// settled: counted and steady. checking: counted, still settling or in doubt.
// action: an action card in the hand. hidden: perhaps a card under the hand,
// holding the lock. left: seen but not counted (a stray, another player's).
export type MarkKind = 'settled' | 'checking' | 'action' | 'hidden' | 'left'

// Where a track sits in the reading.
export type MarkRole = 'hand' | 'hidden' | 'left'

export interface Mark {
  id: number
  kind: MarkKind
  text: string
  // Centre and card size in CSS pixels within the region's view.
  x: number
  y: number
  w: number
  h: number
}

// Action cards' words, short enough to sit on a card.
const SHORT: Partial<Record<CardName, string>> = { freeze: 'Freeze', flip_three: 'Flip 3', second_chance: '2nd' }

export function markKind(role: MarkRole, cls: CardName, settling: boolean): MarkKind {
  if (role === 'left') return 'left'
  if (role === 'hidden') return 'hidden'
  if (settling) return 'checking'
  return CARDS[cls].kind === 'action' ? 'action' : 'settled'
}

export function markText(kind: MarkKind, cls: CardName): string {
  if (kind === 'left') return ''
  const value = SHORT[cls] ?? CARDS[cls].label
  return kind === 'hidden' ? `${value}?` : value
}

// The badge's size, in CSS pixels.
export const BADGE_HEIGHT = 20
const BADGE_FONT = 12
const BADGE_PAD = 6
const TICK_WIDTH = 9
const GAP = 2

// A badge's width for its text: the text, the padding and, when settled, the tick.
export function badgeWidth(mark: Pick<Mark, 'kind' | 'text'>, measure: (text: string) => number): number {
  if (mark.kind === 'left') return 18
  return measure(mark.text) + BADGE_PAD * 2 + (mark.kind === 'settled' ? TICK_WIDTH + 3 : 0)
}

// Moves badges that would overlap apart, gently: each pair along the line
// between their centres, each by half of just enough to leave GAP between
// them, and no badge further than half its own size from its card's centre
// (a badge pushed further reads as another card's). Badges on one centre part
// vertically, the lower id up, so nothing swaps from frame to frame.
export function spread<T extends { id: number; x: number; y: number }>(
  marks: readonly T[],
  size: (m: T) => { w: number; h: number },
): T[] {
  const home = marks.map((m) => ({ ...m })).sort((a, b) => a.id - b.id)
  const out = home.map((m) => ({ ...m }))
  const keep = (m: T, at: T) => {
    const { w, h } = size(m)
    m.x = Math.min(at.x + w / 2, Math.max(at.x - w / 2, m.x))
    m.y = Math.min(at.y + h / 2, Math.max(at.y - h / 2, m.y))
  }
  for (let pass = 0; pass < 8; pass++) {
    let moved = false
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!
        const b = out[j]!
        const sa = size(a)
        const sb = size(b)
        const needX = (sa.w + sb.w) / 2 + GAP
        const needY = (sa.h + sb.h) / 2 + GAP
        let dx = b.x - a.x
        let dy = b.y - a.y
        if (Math.abs(dx) >= needX - 0.01 || Math.abs(dy) >= needY - 0.01) continue
        if (Math.hypot(dx, dy) < 0.5) [dx, dy] = [0, 0.5]
        // Stretch the gap between the centres, along its own line, until one
        // axis clears.
        const stretch = Math.min(
          dx === 0 ? Number.POSITIVE_INFINITY : needX / Math.abs(dx),
          dy === 0 ? Number.POSITIVE_INFINITY : needY / Math.abs(dy),
        )
        const half = (stretch - 1) / 2
        const before = [a.x, a.y, b.x, b.y]
        a.x -= dx * half
        a.y -= dy * half
        b.x += dx * half
        b.y += dy * half
        keep(a, home[i]!)
        keep(b, home[j]!)
        if (before.some((v, k) => Math.abs(v - [a.x, a.y, b.x, b.y][k]!) > 0.01)) moved = true
      }
    }
    if (!moved) break
  }
  return out
}

// The reading's tracks as marks. scale is CSS pixels per region pixel;
// frozen marks show the hand as locked (settled or action).
export function marksFor(
  reading: { hand: readonly Track[]; hidden: readonly Track[]; left: readonly Track[] },
  current: (t: Track) => Track,
  settling: (t: Track) => boolean,
  frozen: boolean,
  scale: number,
): Mark[] {
  const of =
    (role: MarkRole) =>
    (t: Track): Mark => {
      const c = current(t)
      const kind = markKind(role, c.cls, role === 'hand' && !frozen && settling(c))
      return {
        id: c.id,
        kind,
        text: markText(kind, c.cls),
        x: c.x * scale,
        y: c.y * scale,
        w: (c.box.x2 - c.box.x1) * scale,
        h: (c.box.y2 - c.box.y1) * scale,
      }
    }
  return [...reading.left.map(of('left')), ...reading.hidden.map(of('hidden')), ...reading.hand.map(of('hand'))]
}

export interface MarkColours {
  bg: string
  text: string
  ok: string
  warn: string
  action: string
  muted: string
}

function edge(kind: MarkKind, c: MarkColours): string {
  return kind === 'settled' ? c.ok : kind === 'action' ? c.action : kind === 'left' ? c.muted : c.warn
}

// Draws the marks; the context's units are CSS pixels.
export function drawMarks(ctx: CanvasRenderingContext2D, marks: readonly Mark[], c: MarkColours) {
  ctx.save()
  ctx.font = `600 ${BADGE_FONT}px "Space Grotesk", system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const measure = (text: string) => ctx.measureText(text).width
  const placed = spread(marks, (m) => ({ w: badgeWidth(m, measure), h: m.kind === 'left' ? 18 : BADGE_HEIGHT }))
  for (const m of placed) {
    if (m.kind === 'left') notCounted(ctx, m.x, m.y, c)
    else badge(ctx, m, badgeWidth(m, measure), c)
  }
  ctx.restore()
}

function badge(ctx: CanvasRenderingContext2D, m: Mark, w: number, c: MarkColours) {
  const h = BADGE_HEIGHT
  const left = Math.round(m.x - w / 2) + 0.5
  const top = Math.round(m.y - h / 2) + 0.5
  ctx.beginPath()
  ctx.roundRect(left, top, w, h, 6)
  ctx.fillStyle = c.bg
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = edge(m.kind, c)
  ctx.setLineDash(m.kind === 'checking' ? [3, 2] : [])
  ctx.stroke()
  ctx.setLineDash([])
  let x = left + BADGE_PAD
  if (m.kind === 'settled') {
    tick(ctx, x, m.y, c.ok)
    x += TICK_WIDTH + 3
  }
  ctx.fillStyle = m.kind === 'checking' || m.kind === 'hidden' ? c.warn : c.text
  ctx.fillText(m.text, x, m.y + 0.5)
}

function tick(ctx: CanvasRenderingContext2D, x: number, y: number, colour: string) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + 3, y + 3)
  ctx.lineTo(x + TICK_WIDTH, y - 3.5)
  ctx.strokeStyle = colour
  ctx.lineWidth = 1.75
  ctx.stroke()
}

// Not counted: a circle with a slash, on the bg so it reads on any card.
function notCounted(ctx: CanvasRenderingContext2D, x: number, y: number, c: MarkColours) {
  ctx.beginPath()
  ctx.arc(x, y, 8, 0, Math.PI * 2)
  ctx.fillStyle = c.bg
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x, y, 5.5, 0, Math.PI * 2)
  ctx.moveTo(x - 3.9, y + 3.9)
  ctx.lineTo(x + 3.9, y - 3.9)
  ctx.strokeStyle = c.muted
  ctx.lineWidth = 1.5
  ctx.stroke()
}
