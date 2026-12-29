import type { GameStats } from './stats'

// The running-totals chart on D4 and D13, in the artboards' 350×180 frame
// (drawn 12 down): rounds run from x 24 to 280, 0 sits at y 150 and the
// target (200 in the artboards) at y 12.

export const CHART = { width: 350, height: 180, top: 12, left: 24, right: 280, base: 150, labelX: 290 }

// How a line is drawn. Every line is solid. Up to LOOKS.length players each
// get a look of their own: a colour and a marker at the line's end. The four
// markers go round twice, so neighbouring places never share one, and the two
// looks with the same marker are colours far apart, so no line is told from
// another by hue alone (the chart colours were chosen apart on the dark
// background and under the common colour-vision deficiencies: sky and
// violet, pink and grey come closest, and differ in marker, as does every
// pair that comes near them). The winner's line, and any line tied with it,
// is the brand green. Beyond eight players the rest are drawn faint, thin and
// grey: their names are still at their ends, and the shape of the field stays
// in view without more hues than can be told apart.
export type Marker = 'circle' | 'square' | 'triangle' | 'diamond'
export type ChartColour =
  'ok' | 'text' | 'chart-sky' | 'chart-orange' | 'chart-pink' | 'chart-yellow' | 'chart-violet' | 'muted' | 'neutral'

export interface LineLook {
  colour: ChartColour
  marker: Marker | null
  width: number
  faint: boolean
}

export const LOOKS: readonly LineLook[] = [
  { colour: 'ok', marker: 'circle', width: 3, faint: false },
  { colour: 'text', marker: 'square', width: 2, faint: false },
  { colour: 'chart-sky', marker: 'triangle', width: 2, faint: false },
  { colour: 'chart-orange', marker: 'diamond', width: 2, faint: false },
  { colour: 'chart-pink', marker: 'circle', width: 2, faint: false },
  { colour: 'chart-yellow', marker: 'triangle', width: 2, faint: false },
  { colour: 'chart-violet', marker: 'square', width: 2, faint: false },
  { colour: 'muted', marker: 'diamond', width: 2, faint: false },
]
export const FAINT: LineLook = { colour: 'neutral', marker: null, width: 1.5, faint: true }
// How opaque a faint line is.
export const FAINT_ALPHA = 0.55

export interface ChartLine {
  name: string
  total: number
  // Sharing the win: drawn green, its name in bold.
  won: boolean
  look: LineLook
  points: [number, number][]
}

// A marker's outline as an SVG path (also a canvas Path2D), centred on x, y,
// about r across from the middle: the shapes look the same size.
export function markerPath(marker: Marker, x: number, y: number, r: number): string {
  const f = (v: number) => round1(v)
  switch (marker) {
    case 'circle':
      return `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`
    case 'square': {
      const h = r * 0.9
      return `M${f(x - h)} ${f(y - h)}h${f(2 * h)}v${f(2 * h)}h${f(-2 * h)}Z`
    }
    case 'triangle':
      return `M${f(x)} ${f(y - r * 1.2)}L${f(x + r * 1.1)} ${f(y + r * 0.8)}L${f(x - r * 1.1)} ${f(y + r * 0.8)}Z`
    case 'diamond':
      return `M${f(x)} ${f(y - r * 1.25)}L${f(x + r * 1.25)} ${f(y)}L${f(x)} ${f(y + r * 1.25)}L${f(x - r * 1.25)} ${f(y)}Z`
  }
}

// The colour a line's name is written in: its line's, or muted for a faint one.
export function labelColour(line: ChartLine): ChartColour {
  return line.look.faint ? 'muted' : line.look.colour
}

// A line's label at the right of the chart: at the height its line ends,
// unless that would overlap another label (placeLabels).
export interface ChartLabel {
  // The label's middle, and where its line ends.
  y: number
  endY: number
  // Moved far enough from its line's end to need a short leader to it.
  leader: boolean
}

export interface ChartGeometry {
  lines: ChartLine[]
  // One per line, in the same order.
  labels: ChartLabel[]
  // Too many lines for a name at each end (more than 12): the lines end in
  // their markers only, and the scores under the chart are the key.
  legend: boolean
  // The dashed line at the target, and its label; null for a game of a
  // fixed number of rounds, which has no target.
  targetY: number | null
  target: number | null
  rounds: { x: number; label: string }[]
}

// At most this many round labels along the bottom.
const MAX_LABELS = 8
// The labels' line height (12px text), the band they keep to (the chart's
// own height, from just above its top to the 0 line), and how far a label
// may sit from its line's end before it gets a leader. Twelve labels fill
// the band exactly (11 gaps of 14).
export const LABEL_GAP = 14
export const LABEL_MIN = -4
export const LABEL_MAX = CHART.base
const LEADER_AFTER = LABEL_GAP * 0.7

// Each label's middle, given where each wants to be (its line's end): the
// nearest positions at least `gap` apart, in the same order as the ends (a
// tie keeps the given order, the higher total first), and inside [min, max].
// Labels pushed together spread around their own middle, then the band's
// edges push the whole stack back in.
export function placeLabels(wanted: readonly number[], gap = LABEL_GAP, min = LABEL_MIN, max = LABEL_MAX): number[] {
  const order = wanted.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i)
  // Clusters of labels too close together, each centred on its wanted middle.
  type Cluster = { start: number; count: number; top: number }
  const clusters: Cluster[] = []
  order.forEach(({ y }, k) => {
    clusters.push({ start: k, count: 1, top: y })
    // Merge back while the newest cluster overlaps the one before.
    for (;;) {
      const last = clusters.at(-1)!
      const prev = clusters.at(-2)
      if (!prev || prev.top + prev.count * gap <= last.top) break
      const members = order.slice(prev.start, last.start + last.count)
      const mean = members.reduce((sum, m) => sum + m.y, 0) / members.length
      const count = prev.count + last.count
      clusters.splice(-2, 2, { start: prev.start, count, top: mean - ((count - 1) * gap) / 2 })
    }
  })
  const placed = new Array<number>(wanted.length)
  for (const c of clusters) for (let j = 0; j < c.count; j++) placed[order[c.start + j]!.i] = c.top + j * gap
  // Inside the band: push down from the top, then up from the bottom.
  const sorted = order.map((o) => o.i)
  let floor = min
  for (const i of sorted) {
    placed[i] = Math.max(placed[i]!, floor)
    floor = placed[i]! + gap
  }
  let ceiling = max
  for (const i of [...sorted].reverse()) {
    placed[i] = Math.min(placed[i]!, ceiling)
    ceiling = placed[i]! - gap
  }
  return placed.map(round1)
}

export function chartGeometry(stats: GameStats): ChartGeometry {
  const ranked = stats.ranked
  const { target } = stats
  const highest = Math.max(target ?? 1, ...ranked.map((r) => r.total))
  // The target at y 12, unless a total runs high enough to pass y 6: then it
  // sits there. Without a target the highest total sits at y 12.
  const scale = Math.min((CHART.base - CHART.top) / (target ?? highest), (CHART.base - 6) / highest)
  const n = stats.rounds
  const x = (i: number) =>
    n === 1 ? (CHART.left + CHART.right) / 2 : CHART.left + (i * (CHART.right - CHART.left)) / (n - 1)
  const y = (total: number) => round1(CHART.base - Math.max(0, total) * scale)
  const every = Math.ceil(n / MAX_LABELS)
  const best = ranked[0]?.total
  const lines: ChartLine[] = ranked.map((r, i) => ({
    name: r.player.name,
    total: r.total,
    won: r.total === best,
    look: r.total === best ? { ...(LOOKS[i] ?? FAINT), colour: 'ok', faint: false } : (LOOKS[i] ?? FAINT),
    points: (stats.totalsByRound[r.player.id] ?? []).map((total, round) => [round1(x(round)), y(total)]),
  }))
  const ends = lines.map((l) => l.points.at(-1)?.[1] ?? CHART.base)
  const placed = placeLabels(ends)

  return {
    lines,
    legend: (lines.length - 1) * LABEL_GAP > LABEL_MAX - LABEL_MIN,
    labels: ends.map((endY, i) => ({ y: placed[i]!, endY, leader: Math.abs(placed[i]! - endY) > LEADER_AFTER })),
    targetY: target === null ? null : y(target),
    target,
    rounds: roundTicks(n, every).map((i) => ({ x: round1(x(i)), label: `R${i + 1}` })),
  }
}

// Every `every`th round from the first, and the last: a regular one closer
// to the last than `every` is left out, so R9 never crowds R10.
export function roundTicks(n: number, every: number): number[] {
  const ticks: number[] = []
  for (let i = 0; i < n - 1; i += every) if (n - 1 - i >= every || i === 0) ticks.push(i)
  if (n > 0) ticks.push(n - 1)
  return [...new Set(ticks)]
}

export function chartDescription(lines: ChartLine[]): string {
  const ends = lines.map((l) => `${l.name} finishes on ${l.total}`)
  return `Running totals by round: ${ends.join(', ')}`
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}
