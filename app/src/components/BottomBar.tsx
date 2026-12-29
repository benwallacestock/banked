import type { ReactNode } from 'react'

export interface BottomBarProps {
  // The live score, or "Bust".
  score: ReactNode
  bust?: boolean
  // Locked and about to save: the score is banked, so green.
  banked?: boolean
  // Two short lines on the right: the working and the new total.
  lines: ReactNode[]
  children: ReactNode
}

// The entry screen's foot. One shape in every state (scanning, locked,
// stopped, bust): the score line is a fixed 44px with the right-hand text
// held to two single lines, and the buttons sit in one 48px row, so nothing
// above it moves when the state changes. On a phone held sideways the two
// rows sit side by side, to leave the keypad room.
export function BottomBar({ score, bust = false, banked = false, lines, children }: BottomBarProps) {
  return (
    <div className="shrink-0 border-t border-track px-safe pt-3 pb-safe short:pb-[calc(env(safe-area-inset-bottom)+12px)]">
      <div className="mx-auto flex w-full max-w-[520px] flex-col gap-2.5 short:max-w-none short:flex-row short:items-center short:gap-6">
        <div className="flex h-11 items-end justify-between gap-3 short:min-w-0 short:flex-1">
          <div
            data-score
            className={`shrink-0 whitespace-nowrap font-display text-score leading-none font-bold ${bust ? 'text-danger' : banked ? 'text-ok' : 'text-text'}`}
          >
            {score}
          </div>
          <div className="flex min-w-0 flex-col items-end gap-0.5 text-right text-caption text-muted">
            {[0, 1].map((i) => (
              <div key={i} className="max-w-full truncate">
                {lines[i] ?? ' '}
              </div>
            ))}
          </div>
        </div>
        <div className="flex h-12 gap-2 short:flex-1">{children}</div>
      </div>
    </div>
  )
}
