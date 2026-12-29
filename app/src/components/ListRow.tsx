import type { ReactNode } from 'react'
import { ChevronRight } from './icons'

export type CaptionTone = 'muted' | 'danger'

const TONES: Record<CaptionTone, string> = {
  muted: 'text-muted',
  danger: 'text-danger',
}

export interface ListRowProps {
  name: ReactNode
  caption: ReactNode
  captionTone?: CaptionTone
  total: number
  // What the total is, for screen readers, when the row does not say.
  totalLabel?: string
  // Makes the row a button.
  onClick?: () => void
  // A taller row with a chevron, as on D12.
  chevron?: boolean
}

// A row of a list (Player stats, D12): name with a caption beneath, the
// total on the right and a divider below.
export function ListRow({
  name,
  caption,
  captionTone = 'muted',
  total,
  totalLabel,
  onClick,
  chevron = false,
}: ListRowProps) {
  const body = (
    <>
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span className="truncate text-body font-semibold">{name}</span>
        <span className={`text-caption tabular-nums ${chevron ? 'mt-px' : ''} ${TONES[captionTone]}`}>{caption}</span>
      </span>
      <span className="font-display text-list-total leading-none font-semibold">
        {totalLabel ? <span aria-hidden="true">{total}</span> : total}
        {totalLabel && <span className="sr-only">{totalLabel}</span>}
      </span>
    </>
  )
  const row = 'flex w-full items-center gap-3 border-b border-track py-[9px] text-left text-text'
  if (!onClick) return <li className={row}>{body}</li>
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={`${row} ${chevron ? 'min-h-[68px] py-2.5' : 'min-h-14'} border-x-0 border-t-0 bg-transparent font-sans transition-colors duration-150 hover:bg-surface`}
      >
        {body}
        {chevron && (
          <span className="shrink-0 text-muted">
            <ChevronRight size={16} />
          </span>
        )}
      </button>
    </li>
  )
}
