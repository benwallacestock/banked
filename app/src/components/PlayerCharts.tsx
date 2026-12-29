import type { PlayerGame } from '../playerStats'

// The player page's two charts, in Game over's chart style: thin lines in
// the token colours, Inter labels, a 350-wide frame. Each says what it shows
// in its accessible name; with fewer than five points it gives way to a
// line saying so.

export const MIN_POINTS = 5

const W = 350
const LEFT = 28
const RIGHT = 342
const TOP = 8
const BASE = 112
const H = 136
const LABEL = { fontFamily: 'Inter, system-ui, sans-serif', fontSize: 12 }

export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

function TooFew({ what }: { what: string }) {
  return <p className="m-0 text-secondary text-muted">Not enough {what} yet for a chart.</p>
}

// Each scored hand in order as a thin bar, busts as a danger dot at zero,
// and the running average as a line.
export function HandsChart({ hands }: { hands: { score: number; bust: boolean }[] }) {
  if (hands.length < MIN_POINTS) return <TooFew what="hands" />
  const top = Math.max(10, Math.ceil(Math.max(...hands.map((h) => h.score)) / 10) * 10)
  const step = (RIGHT - LEFT) / hands.length
  const bar = Math.max(1, Math.min(8, step - 2))
  const x = (i: number) => LEFT + step * (i + 0.5)
  const y = (v: number) => BASE - (v * (BASE - TOP)) / top
  let sum = 0
  const average = hands.map((h, i) => {
    sum += h.score
    return [x(i), y(sum / (i + 1))] as const
  })
  const busts = hands.filter((h) => h.bust).length
  const mean = Math.round(sum / hands.length)
  const best = Math.max(...hands.map((h) => h.score))
  return (
    <svg
      role="img"
      aria-label={`Hands over time: ${hands.length} hands, oldest first; average ${mean}, best ${best}, ${busts} ${busts === 1 ? 'bust' : 'busts'}.`}
      viewBox={`0 0 ${W} ${H}`}
      className="block w-full max-w-[350px]"
    >
      <path d={`M${LEFT} ${BASE}H${RIGHT}`} className="stroke-border" strokeWidth="1" />
      <path d={`M${LEFT} ${TOP}H${RIGHT}`} className="stroke-track" strokeWidth="1" strokeDasharray="3 4" />
      {hands.map((h, i) =>
        h.bust ? (
          <circle key={i} cx={x(i)} cy={BASE} r={Math.min(3, bar / 2 + 1)} className="fill-danger" />
        ) : (
          <rect
            key={i}
            x={x(i) - bar / 2}
            y={y(h.score)}
            width={bar}
            height={BASE - y(h.score)}
            rx={Math.min(1.5, bar / 2)}
            className="fill-track"
          />
        ),
      )}
      <polyline
        points={average.map((p) => p.join(',')).join(' ')}
        fill="none"
        className="stroke-text"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <g {...LABEL}>
        <text x="0" y={TOP + 4} className="fill-muted">
          {top}
        </text>
        <text x="0" y={BASE + 4} className="fill-muted">
          0
        </text>
        <text x={LEFT} y={BASE + 18} className="fill-muted">
          Hand 1
        </text>
        <text x={RIGHT} y={BASE + 18} textAnchor="end" className="fill-muted">
          Hand {hands.length}
        </text>
      </g>
    </svg>
  )
}

// Where they finished in each game, oldest at the left: a bar up to their
// place, 1st at the top; wins in the ok colour.
export function PositionChart({ played }: { played: PlayerGame[] }) {
  if (played.length < MIN_POINTS) return <TooFew what="games" />
  const games = [...played].reverse()
  const most = Math.max(2, ...games.map((g) => g.players))
  const step = (RIGHT - LEFT) / games.length
  const bar = Math.max(2, Math.min(14, step - 3))
  const x = (i: number) => LEFT + step * (i + 0.5)
  const y = (position: number) => TOP + ((position - 1) * (BASE - TOP)) / most
  const wins = games.filter((g) => g.won).length
  const places = games.map((g) => ordinal(g.position)).join(', ')
  return (
    <svg
      role="img"
      aria-label={`Finishing position in ${games.length} games, oldest first: ${places}. ${wins} ${wins === 1 ? 'win' : 'wins'}.`}
      viewBox={`0 0 ${W} ${H}`}
      className="block w-full max-w-[350px]"
    >
      <path d={`M${LEFT} ${BASE}H${RIGHT}`} className="stroke-border" strokeWidth="1" />
      {games.map((g, i) => (
        <rect
          key={g.id}
          x={x(i) - bar / 2}
          y={y(g.position)}
          width={bar}
          height={BASE - y(g.position)}
          rx={Math.min(2, bar / 2)}
          className={g.won ? 'fill-ok' : 'fill-track'}
        />
      ))}
      <g {...LABEL}>
        <text x="0" y={TOP + 10} className="fill-muted">
          1st
        </text>
        <text x="0" y={BASE - 2} className="fill-muted">
          {ordinal(most)}
        </text>
        <text x={LEFT} y={BASE + 18} className="fill-muted">
          Oldest
        </text>
        <text x={RIGHT} y={BASE + 18} textAnchor="end" className="fill-muted">
          Newest
        </text>
      </g>
    </svg>
  )
}
