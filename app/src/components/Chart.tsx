import {
  CHART,
  type ChartGeometry,
  type ChartLine,
  chartDescription,
  FAINT_ALPHA,
  labelColour,
  markerPath,
} from '../chart'

// The size of a line's end marker, from its middle.
export const MARKER = 3.2

const colour = (name: string) => `var(--color-${name})`

// D4: running totals by round for every player, each line in its own look
// (chart.ts LOOKS: colour and end marker), the winner's line and name
// in green. Each name sits where its line ends (chart.ts placeLabels); with
// more than 12 lines the names give way to the key in the scores below
// (LineKey). className sizes it; full width up to 350px unless given.
export function Chart({
  geometry,
  className = 'block w-full max-w-[350px] shrink-0',
}: {
  geometry: ChartGeometry
  className?: string
}) {
  const { lines, targetY, rounds, legend } = geometry
  return (
    <svg
      role="img"
      aria-label={chartDescription(lines)}
      viewBox={`0 0 ${CHART.width} ${CHART.height}`}
      className={className}
    >
      <g transform={`translate(0,${CHART.top})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={`M${CHART.left} ${CHART.base}H${CHART.right}`} className="stroke-border" strokeWidth="1" />
        {targetY !== null && (
          <path
            d={`M${CHART.left} ${targetY}H${CHART.right}`}
            className="stroke-border-dashed"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
        )}
        {/* The last placed first, so the winner's line is on top. */}
        {[...lines].reverse().map((line) => (
          <Line key={line.name} line={line} />
        ))}
        <g stroke="none" fontFamily="Inter, system-ui, sans-serif" fontSize="12">
          {targetY !== null && (
            <text x="0" y={targetY + 4} className="fill-muted">
              {geometry.target}
            </text>
          )}
          {!legend &&
            lines.map((line, i) => {
              const label = geometry.labels[i]!
              const fill = colour(labelColour(line))
              return (
                <g key={line.name}>
                  {/* A label moved off its line's end: a short leader back to it. */}
                  {label.leader && (
                    <path
                      d={`M${CHART.right + 5} ${label.endY}L${CHART.labelX - 3} ${label.y}`}
                      fill="none"
                      strokeWidth="1"
                      style={{ stroke: fill }}
                    />
                  )}
                  <text x={CHART.labelX} y={label.y + 4} style={{ fill }} fontWeight={line.won ? 600 : undefined}>
                    {truncate(line.name)} {line.total}
                  </text>
                </g>
              )
            })}
          {rounds.map((r) => (
            <text key={r.label} x={r.x} y={CHART.base + 16} textAnchor="middle" className="fill-muted">
              {r.label}
            </text>
          ))}
        </g>
      </g>
    </svg>
  )
}

// One player's line and the marker at its end; a one-round game is the marker
// alone (a dot for a faint line).
function Line({ line }: { line: ChartLine }) {
  const { look, points } = line
  const stroke = colour(look.colour)
  const [x, y] = points.at(-1) ?? [CHART.left, CHART.base]
  return (
    <g opacity={look.faint ? FAINT_ALPHA : undefined}>
      {points.length > 1 && (
        <polyline points={points.map((p) => p.join(',')).join(' ')} strokeWidth={look.width} style={{ stroke }} />
      )}
      {look.marker ? (
        // Outlined in the background colour, so markers ending together stay apart.
        <path
          d={markerPath(look.marker, x, y, MARKER)}
          className="stroke-bg"
          strokeWidth="1"
          style={{ fill: stroke }}
        />
      ) : (
        points.length === 1 && <circle cx={x} cy={y} r="2" style={{ fill: stroke }} />
      )}
    </g>
  )
}

// A line's look in small, before a name in the scores: its colour and
// marker, so the scores are the chart's key when the names do not fit at the
// line ends.
export function LineKey({ line }: { line: ChartLine }) {
  const { look } = line
  const stroke = colour(look.colour)
  return (
    <svg viewBox="0 0 24 12" width="24" height="12" aria-hidden="true" className="shrink-0">
      <g opacity={look.faint ? FAINT_ALPHA : undefined} fill="none" strokeLinecap="round">
        <path d="M2 6H22" strokeWidth={look.width} style={{ stroke }} />
        {look.marker && (
          <path
            d={markerPath(look.marker, 12, 6, MARKER)}
            className="stroke-bg"
            strokeWidth="1"
            style={{ fill: stroke }}
          />
        )}
      </g>
    </svg>
  )
}

// The labels have 60 units to the right of the chart.
function truncate(name: string): string {
  return name.length > 6 ? `${name.slice(0, 5)}…` : name
}
