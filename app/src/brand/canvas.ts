import { COLOURS, cardPath, MARK, MARK_PLAIN } from './mark'
import { lockupLayout } from './svg'

// The lockup on a canvas (the share image), from the same shapes as the
// SVG: `height` is the drawing's height in px, its right edge at `right`.
export function drawLockup(ctx: CanvasRenderingContext2D, right: number, top: number, height: number) {
  if (typeof Path2D === 'undefined') return
  const layout = lockupLayout()
  const { box, mark } = layout
  const g = MARK_PLAIN
  const c = COLOURS.full
  const scale = height / box.h
  ctx.save()
  ctx.translate(right - (box.x + box.w) * scale, top - box.y * scale)
  ctx.scale(scale, scale)
  ctx.save()
  ctx.translate(mark.x, mark.y)
  ctx.scale((mark.scale * MARK.grid) / g.grid, (mark.scale * MARK.grid) / g.grid)
  ctx.fillStyle = c.accent
  ctx.fill(new Path2D(cardPath(g.lower.card) + cardPath(g.lower.counter)), 'evenodd')
  const upper = new Path2D(cardPath(g.upper.card) + cardPath(g.upper.counter))
  ctx.strokeStyle = c.cut
  ctx.lineWidth = g.gap
  ctx.stroke(upper)
  ctx.fillStyle = c.fg
  ctx.fill(upper, 'evenodd')
  ctx.restore()
  ctx.translate(layout.shift, 0)
  ctx.fillStyle = c.fg
  for (const letter of layout.letters) ctx.fill(new Path2D(letter.d))
  ctx.restore()
}
