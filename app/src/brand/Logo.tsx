import { APP_NAME } from '../appName'
import { COLOURS, cardPath, inset, MARK, MARK_PLAIN, type MarkColours, type MarkGeometry } from './mark'
import { displayLayout, type LockupLayout, lockupLayout } from './svg'

// The logo in the app, drawn from src/brand/mark.ts and the outlined
// wordmark: no font to wait for. In the app only on Home's title; and in
// the landing page's header.

function MarkShapes({ g, c }: { g: MarkGeometry; c: MarkColours }) {
  const frame = (card: MarkGeometry['upper']['card']) =>
    g.frame && <path d={cardPath(inset(card, g.frame.inset))} fill="none" stroke={c.cut} strokeWidth={g.frame.width} />
  return (
    <>
      <path d={cardPath(g.lower.card) + cardPath(g.lower.counter)} fill={c.accent} fillRule="evenodd" />
      {frame(g.lower.card)}
      <path
        d={cardPath(g.upper.card) + cardPath(g.upper.counter)}
        fill={c.fg}
        fillRule="evenodd"
        stroke={c.cut}
        strokeWidth={g.gap}
        paintOrder="stroke"
      />
      {frame(g.upper.card)}
    </>
  )
}

function Drawn({ layout, g, height }: { layout: LockupLayout; g: MarkGeometry; height: number }) {
  const { x, y, w, h } = layout.box
  const { mark } = layout
  return (
    <svg
      role="img"
      aria-label={APP_NAME}
      viewBox={`${x} ${y} ${w} ${h}`}
      height={height}
      width={Math.round((height * w) / h)}
      className="block max-w-full"
    >
      <g transform={`translate(${mark.x} ${mark.y}) scale(${(mark.scale * MARK.grid) / g.grid})`}>
        <MarkShapes g={g} c={COLOURS.full} />
      </g>
      <g transform={`translate(${layout.shift} 0)`} fill={COLOURS.full.fg}>
        {layout.letters.map((l) => (
          <path key={l.x} d={l.d} />
        ))}
      </g>
    </svg>
  )
}

// The mark beside the whole word; `height` is the mark's height in px.
export function Lockup({ height }: { height: number }) {
  return <Drawn layout={lockupLayout()} g={height < 64 ? MARK_PLAIN : MARK} height={height} />
}

// The mark as the word's B, for large branding: `height` is the cap height
// in px, 40 or more.
export function DisplayLockup({ height }: { height: number }) {
  return <Drawn layout={displayLayout()} g={height < 64 ? MARK_PLAIN : MARK} height={Math.max(40, height)} />
}
