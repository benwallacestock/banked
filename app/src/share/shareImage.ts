import { drawLockup } from '../brand/canvas'
import { CARDS, type CardName } from '../cards'
import {
  CHART,
  type ChartColour,
  type ChartGeometry,
  type ChartLine,
  FAINT_ALPHA,
  LABEL_GAP,
  LABEL_MAX,
  LABEL_MIN,
  labelColour,
  markerPath,
  placeLabels,
} from '../chart'
import { MARKER } from '../components/Chart'
import type { GameStats } from '../stats'
import type { Highlight } from '../summary'

// D13: the result as a 1080×1350 image, drawn with the bundled fonts and the
// theme's colours, for the share button on Game over, with the small lockup
// in its bottom right corner.

export const SHARE_WIDTH = 1080
export const SHARE_HEIGHT = 1350
const PAD = 80
const INNER = SHARE_WIDTH - PAD * 2
// Content keeps above the lockup in the bottom right corner.
const BOTTOM = SHARE_HEIGHT - 120
const GAP = 40
// The chart at the artboard's 920×473 when it fits. It spans the full width at
// any height (drawChart), so it gives way to 260 high: room for the best hand
// and one row of highlights under four detailed rows (at 340, a short game's
// Seven numbers was left out).
const CHART_MAX = Math.round((INNER / CHART.width) * CHART.height)
const CHART_MIN = 260
// Player rows: detailed (best hand, busts, average under the name) for up
// to six players, one column for three or four; compact name and total in
// two columns beyond that.
const ROW_DETAILED = 88
const ROW_COMPACT = 64
// Highlight tiles: two to a row; the biggest round, with its cards as chips,
// across the width.
const TILE = 96
const TILE_WIDE = 152
const TILE_GAP = 24
// The smallest the names at the chart's line ends are drawn (px), and the
// width of a line's key before a name in the scores.
const LABEL_SMALLEST = 22
const KEY = 56

const FONTS = ['400 30px Inter', '600 26px Inter', '700 84px "Space Grotesk"', '600 40px "Space Grotesk"']

function colours() {
  const style = getComputedStyle(document.documentElement)
  const v = (name: string) => style.getPropertyValue(`--color-${name}`).trim()
  return {
    bg: v('bg'),
    text: v('text'),
    muted: v('muted'),
    soft: v('soft'),
    track: v('track'),
    border: v('border'),
    dashed: v('border-dashed'),
    ok: v('ok'),
    // A chart line's colour (chart.ts LOOKS).
    of: (colour: ChartColour) => v(colour),
  }
}

export interface ShareContent {
  date: string
  subtitle: string
  title: string
  geometry: ChartGeometry
  stats: GameStats
  highlights: Highlight[]
}

export interface ShareLayout {
  chartHeight: number
  rows: { mode: 'detailed' | 'compact'; columns: 1 | 2; count: number; height: number }
  // The highlights shown, in order, and whether the first is the wide one.
  tiles: Highlight[]
  wide: boolean
  // The space between blocks, the spare height shared out.
  gap: number
  // Where the last block ends: above the lockup (BOTTOM).
  bottom: number
}

export const SHARE_BOTTOM = BOTTOM
export const SHARE_INNER = INNER

// What the image holds for a game, and how high each part is: the header,
// then the chart, the players and the highlights, in that order of
// importance. The chart gives way (to CHART_MIN) for the best hand and one
// row of highlights; more highlights come only where there is room; what is
// left is shared out between the blocks rather than left empty at the bottom.
export function shareLayout(players: number, highlights: readonly Highlight[], headerHeight: number): ShareLayout {
  // Two players side by side, three or four down one column, more in two.
  const columns = players === 3 || players === 4 ? 1 : 2
  const mode = players <= 6 ? 'detailed' : 'compact'
  const count = Math.ceil(players / columns)
  const rowsHeight = 2 + count * (mode === 'detailed' ? ROW_DETAILED : ROW_COMPACT)
  // Header to chart, chart to rows.
  const fixed = BOTTOM - PAD - headerHeight - 2 * GAP - rowsHeight
  const first = highlights[0]
  const canWide = !!first?.cards
  const others = highlights.length - (canWide ? 1 : 0)
  const reserve = highlights.length === 0 ? 0 : GAP + (canWide ? TILE_WIDE + (others > 0 ? TILE_GAP + TILE : 0) : TILE)
  const chartHeight = Math.max(CHART_MIN, Math.min(CHART_MAX, fixed - reserve))
  let left = fixed - chartHeight
  const tiles: Highlight[] = []
  let wide = false
  if (canWide && left >= GAP + TILE_WIDE) {
    tiles.push(first)
    wide = true
    left -= GAP + TILE_WIDE
  }
  const rest = highlights.slice(tiles.length)
  for (let i = 0; i < rest.length; i += 2) {
    const need = (tiles.length === 0 ? GAP : TILE_GAP) + TILE
    if (left < need) break
    tiles.push(...rest.slice(i, i + 2))
    left -= need
  }
  const gaps = 2 + (tiles.length > 0 ? 1 : 0)
  // What is left is shared evenly between the gaps, so the last block ends just
  // above the lockup at every player count.
  const gap = GAP + Math.max(0, Math.floor(left / gaps))
  const pairs = Math.ceil((tiles.length - (wide ? 1 : 0)) / 2)
  const tilesHeight = (wide ? TILE_WIDE : 0) + pairs * TILE + Math.max(0, (wide ? 1 : 0) + pairs - 1) * TILE_GAP
  return {
    chartHeight,
    rows: { mode, columns, count, height: rowsHeight },
    tiles,
    wide,
    gap,
    bottom: PAD + headerHeight + gap + chartHeight + gap + rowsHeight + (tiles.length > 0 ? gap + tilesHeight : 0),
  }
}

export async function drawShareImage(content: ShareContent): Promise<HTMLCanvasElement> {
  await Promise.all(FONTS.map((font) => document.fonts.load(font)))
  const c = colours()
  const canvas = document.createElement('canvas')
  canvas.width = SHARE_WIDTH
  canvas.height = SHARE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No 2D canvas')

  ctx.fillStyle = c.bg
  ctx.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT)
  ctx.textBaseline = 'alphabetic'

  // Date line and title.
  let y = PAD
  ctx.fillStyle = c.muted
  ctx.font = '400 30px Inter, system-ui, sans-serif'
  ctx.fillText(content.subtitle ? `${content.date} · ${content.subtitle}` : content.date, PAD, y + 30)
  y += 36 + 16
  let size = 84
  ctx.font = `700 ${size}px "Space Grotesk", system-ui, sans-serif`
  while (ctx.measureText(content.title).width > INNER && size > 48) {
    size -= 4
    ctx.font = `700 ${size}px "Space Grotesk", system-ui, sans-serif`
  }
  ctx.fillStyle = c.text
  ctx.fillText(content.title, PAD, y + size * 0.85, INNER)
  y += Math.round(size * 1.05)

  const players = content.stats.ranked
  const layout = shareLayout(players.length, content.highlights, y - PAD)
  y += layout.gap

  const { legend } = drawChart(ctx, content.geometry, PAD, y, INNER, layout.chartHeight, c)
  y += layout.chartHeight + layout.gap

  // Final scores, filled top to bottom, then the second column.
  const { mode, columns, count } = layout.rows
  const rowHeight = mode === 'detailed' ? ROW_DETAILED : ROW_COMPACT
  const colWidth = columns === 1 ? INNER : (INNER - 80) / 2
  ctx.fillStyle = c.track
  ctx.fillRect(PAD, y, INNER, 2)
  y += 2
  players.forEach((r, i) => {
    const col = Math.floor(i / count)
    const row = i % count
    const x = PAD + col * (colWidth + 80)
    const top = y + row * rowHeight
    ctx.fillStyle = c.track
    ctx.fillRect(x, top + rowHeight - 2, colWidth, 2)
    const line = top + (mode === 'detailed' ? 44 : 44)
    ctx.fillStyle = r.total === players[0]?.total ? c.ok : c.text
    ctx.textAlign = 'left'
    // The rank is a number, so Space Grotesk like the total; the name is Inter.
    ctx.font = '600 36px "Space Grotesk", system-ui, sans-serif'
    const rank = `${i + 1} `
    const keyed = legend ? KEY + 16 : 0
    if (legend) drawKey(ctx, content.geometry.lines[i]!, x, line - 12, c)
    ctx.fillText(rank, x + keyed, line)
    const rankWidth = keyed + ctx.measureText(rank).width
    ctx.fillStyle = c.text
    ctx.font = '400 36px Inter, system-ui, sans-serif'
    ctx.fillText(r.player.name, x + rankWidth, line, colWidth - 110 - rankWidth)
    ctx.font = '600 40px "Space Grotesk", system-ui, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(String(r.total), x + colWidth, line)
    if (mode === 'detailed') {
      const p = content.stats.players[r.player.id]
      if (p) {
        ctx.textAlign = 'left'
        ctx.fillStyle = c.muted
        ctx.font = '400 24px Inter, system-ui, sans-serif'
        const bits = [`best hand ${p.best}`, p.busts === 1 ? '1 bust' : `${p.busts} busts`, `${p.average} a hand`]
        ctx.fillText(bits.join(' · '), x + rankWidth, top + 76, colWidth - rankWidth)
      }
    }
  })
  ctx.textAlign = 'left'
  y += count * rowHeight

  // Highlights: the biggest round across the width with its cards, then two to a row.
  if (layout.tiles.length > 0) y += layout.gap
  const tile = (h: Highlight, x: number, top: number, width: number) => {
    ctx.fillStyle = c.muted
    ctx.font = '400 26px Inter, system-ui, sans-serif'
    ctx.fillText(h.label, x, top + 26)
    ctx.fillStyle = c.text
    ctx.font = '600 34px "Space Grotesk", system-ui, sans-serif'
    ctx.fillText(h.value, x, top + 26 + 8 + 34, width)
  }
  if (layout.wide) {
    const h = layout.tiles[0]!
    tile(h, PAD, y, INNER)
    if (h.cards) drawChips(ctx, h.cards, PAD, y + 26 + 8 + 34 + 22, INNER, c)
    y += TILE_WIDE + TILE_GAP
  }
  const half = (INNER - 40) / 2
  layout.tiles.slice(layout.wide ? 1 : 0).forEach((h, k) => {
    tile(h, PAD + (k % 2) * (half + 40), y + Math.floor(k / 2) * (TILE + TILE_GAP), half)
  })
  // The brand, small and quiet, in the bottom right corner.
  drawLockup(ctx, SHARE_WIDTH - PAD, SHARE_HEIGHT - 30 - 32, 30)
  return canvas
}

// A hand's cards as flat chips: the value in a rounded outline.
function drawChips(
  ctx: CanvasRenderingContext2D,
  cards: readonly CardName[],
  left: number,
  top: number,
  width: number,
  c: ReturnType<typeof colours>,
) {
  ctx.font = '600 28px "Space Grotesk", system-ui, sans-serif'
  let x = left
  for (const card of cards) {
    const text = CARDS[card].label
    const w = Math.ceil(ctx.measureText(text).width) + 28
    if (x + w > left + width) break
    ctx.strokeStyle = c.border
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(x, top, w, 48, 8)
    ctx.stroke()
    ctx.fillStyle = c.text
    ctx.fillText(text, x + 14, top + 34)
    x += w + 10
  }
}

// The names at the chart's line ends in a chart this wide and high: their
// line gap and text size (px), smaller where the chart is too short for them
// at full size, or null where they would be smaller than LABEL_SMALLEST
// (the scores are then the key).
export function shareLabelSize(lines: number, width: number, height: number): { gap: number; size: number } | null {
  const s = width / CHART.width
  const plot = (height - CHART.top * s - (CHART.height - CHART.top - CHART.base) * s) / CHART.base
  const band = (LABEL_MAX - LABEL_MIN) * plot
  const gap = Math.min(LABEL_GAP * s, band / Math.max(1, lines - 1))
  const size = (gap * 11) / LABEL_GAP
  return size < LABEL_SMALLEST ? null : { gap, size }
}

// The chart across the full content width at any height: text, strokes and
// the margins round the plot keep the width's scale, and the plot stretches
// to the height. The names are placed again in pixels (placeLabels), so a
// shorter chart never stacks them closer than a line.
function drawChart(
  ctx: CanvasRenderingContext2D,
  g: ChartGeometry,
  left: number,
  top: number,
  width: number,
  height: number,
  c: ReturnType<typeof colours>,
) {
  const s = width / CHART.width
  const above = CHART.top * s
  const below = (CHART.height - CHART.top - CHART.base) * s
  const plot = (height - above - below) / CHART.base
  const X = (x: number) => x * s
  const Y = (y: number) => above + y * plot
  ctx.save()
  ctx.translate(left, top)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const line = (points: [number, number][], colour: string, w: number, dash: number[] = []) => {
    ctx.beginPath()
    ctx.setLineDash(dash.map((d) => d * s))
    ctx.strokeStyle = colour
    ctx.lineWidth = w * s
    points.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(X(x), Y(y))
      else ctx.lineTo(X(x), Y(y))
    })
    ctx.stroke()
  }
  line(
    [
      [CHART.left, CHART.base],
      [CHART.right, CHART.base],
    ],
    c.border,
    1,
  )
  if (g.targetY !== null) {
    line(
      [
        [CHART.left, g.targetY],
        [CHART.right, g.targetY],
      ],
      c.dashed,
      1,
      [3, 4],
    )
  }
  // The last placed first, so the winner's line is on top.
  for (const l of [...g.lines].reverse()) {
    const colour = c.of(l.look.colour)
    ctx.globalAlpha = l.look.faint ? FAINT_ALPHA : 1
    if (l.points.length > 1) line(l.points, colour, l.look.width)
    const [x, y] = l.points.at(-1)!
    // Off the target line's dash, for a one-round game's marker.
    ctx.setLineDash([])
    if (l.look.marker) {
      const marker = new Path2D(markerPath(l.look.marker, X(x), Y(y), MARKER * s))
      ctx.fillStyle = colour
      ctx.fill(marker)
      ctx.strokeStyle = c.bg
      ctx.lineWidth = s
      ctx.stroke(marker)
    } else if (l.points.length === 1) {
      ctx.fillStyle = colour
      ctx.beginPath()
      ctx.arc(X(x), Y(y), 2 * s, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1
  const font = (weight: number, size = 11 * s) => `${weight} ${Math.round(size)}px Inter, system-ui, sans-serif`
  ctx.font = font(400)
  ctx.fillStyle = c.muted
  if (g.targetY !== null) ctx.fillText(String(g.target), 0, Y(g.targetY) + 4 * s)
  // The names at the line ends, a line apart: smaller, down to LABEL_SMALLEST
  // pixels, where the chart is too short for them at full size, and in the
  // key under the chart (the scores) where they do not fit even so.
  const ends = g.labels.map((l) => Y(l.endY))
  const fit = shareLabelSize(g.lines.length, width, height)
  const legend = g.legend || fit === null
  if (fit !== null && !legend) {
    const { gap, size } = fit
    const placed = placeLabels(ends, gap, Y(LABEL_MIN), Y(LABEL_MAX))
    g.lines.forEach((l, i) => {
      const y = placed[i]!
      const colour = c.of(labelColour(l))
      if (Math.abs(y - ends[i]!) > gap * 0.7) {
        ctx.strokeStyle = colour
        ctx.lineWidth = s
        ctx.beginPath()
        ctx.moveTo(X(CHART.right + 5), ends[i]!)
        ctx.lineTo(X(CHART.labelX - 3), y)
        ctx.stroke()
      }
      ctx.fillStyle = colour
      ctx.font = font(l.won ? 600 : 400, size)
      ctx.fillText(`${l.name} ${l.total}`, X(CHART.labelX), y + (4 * size) / 11, X(CHART.width - CHART.labelX))
    })
  }
  ctx.fillStyle = c.muted
  ctx.font = font(400)
  ctx.textAlign = 'center'
  for (const r of g.rounds) ctx.fillText(r.label, X(r.x), Y(CHART.base) + 16 * s)
  ctx.restore()
  return { legend }
}

// A line's look in small (its colour and marker), the key before a
// name in the scores when the names do not fit at the line ends.
function drawKey(ctx: CanvasRenderingContext2D, l: ChartLine, x: number, y: number, c: ReturnType<typeof colours>) {
  const s = KEY / 24
  const colour = c.of(l.look.colour)
  ctx.save()
  ctx.globalAlpha = l.look.faint ? FAINT_ALPHA : 1
  ctx.lineCap = 'round'
  ctx.strokeStyle = colour
  ctx.lineWidth = l.look.width * s
  ctx.beginPath()
  ctx.moveTo(x + 2 * s, y)
  ctx.lineTo(x + KEY - 2 * s, y)
  ctx.stroke()
  if (l.look.marker) {
    const marker = new Path2D(markerPath(l.look.marker, x + KEY / 2, y, MARKER * s))
    ctx.fillStyle = colour
    ctx.fill(marker)
    ctx.strokeStyle = c.bg
    ctx.lineWidth = s
    ctx.stroke(marker)
  }
  ctx.restore()
}

// Shares the image where the browser can share files, otherwise downloads it.
export async function shareImage(
  canvas: HTMLCanvasElement,
  name: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image'))), 'image/png'),
  )
  const file = new File([blob], name, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      // Any other refusal falls back to the download.
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}
