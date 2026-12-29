import { IconButton } from './IconButton'
import { ChevronLeft, ListIcon } from './icons'

// The line under the name, after the total: where this hand sits in the
// round ('round 3 · 2 of 5 scored'), and what follows, which gives way first
// when the line is too narrow.
export interface HeaderCaption {
  main: string
  after?: string
}

export interface PlayerHeaderProps {
  name: string
  total: number
  caption: HeaderCaption
  // Back to the round's players (the hand's keys are kept as a draft).
  onBack: () => void
  // The list button: this player's hands, round by round, to change an
  // earlier one. Left out (its room kept, so the name stays centred) when
  // there is no earlier round.
  hands?: { label: string; onOpen: () => void }
}

// The entry screen's top: the player whose hand this is, their total, the
// way back to the round and the way to their earlier hands. Players are
// picked on the round screen, in the order they go out, so there is no next
// or previous here.
export function PlayerHeader({ name, total, caption, onBack, hands }: PlayerHeaderProps) {
  return (
    // The name alone on the first line (a total beside it read as part of the
    // name: 'Player 1 0'); the total, with its word, leads the second, in the
    // display face with its default figures (src/numerals.test.ts). The second
    // line never wraps: a piece that does not fit drops out of view, the
    // caption's after first, so the total is never cut.
    <header className="flex items-center gap-1 px-2 pt-safe pb-2">
      <IconButton plain size={48} aria-label="Back to the round" onClick={onBack}>
        <ChevronLeft size={24} />
      </IconButton>
      <div className="flex min-w-0 grow flex-col items-center gap-0.5">
        <span className="max-w-full truncate text-name font-semibold">{name}</span>
        <div className="flex h-[1.4em] max-w-full flex-wrap items-baseline justify-center overflow-hidden text-caption leading-[1.4] text-muted">
          <span className="whitespace-nowrap">
            Total <span className="font-display font-semibold text-text">{total}</span>
          </span>
          <span className="whitespace-nowrap">&nbsp;· {caption.main}</span>
          {caption.after && <span className="whitespace-nowrap">&nbsp;· {caption.after}</span>}
        </div>
      </div>
      {hands ? (
        <IconButton plain size={48} aria-label={hands.label} onClick={hands.onOpen}>
          <ListIcon size={24} />
        </IconButton>
      ) : (
        <span className="size-12 shrink-0" />
      )}
    </header>
  )
}
