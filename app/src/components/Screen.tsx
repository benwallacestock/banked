import type { ReactNode } from 'react'
import { BackButton } from './BackButton'

// The app's column: the whole width on a phone; from 600px a centred column
// (the page's bg either side), app bar and pinned bars inside it; and for
// the screens laid out in two panes, from 900px a wider one.
export const COLUMN = 'mx-auto w-full col:max-w-[560px]'
export const WIDE_COLUMN = 'mx-auto w-full col:max-w-[560px] wide:max-w-[1040px]'
// A little more room at the top on a screen bigger than a phone.
export const TOP = 'pt-safe-list col:pt-8 tall:pt-16'

// A full-height list screen (D3 to D6, D11, D12): content at the top, which
// scrolls when it is long, and actions held at the foot on their own bar (the
// bg colour over a track line), so a list scrolled under them ends at a
// divider. Without actions the content scrolls to the screen's edge. From
// 600px the page itself scrolls and the actions follow the content, held at
// the window's foot only while the content is longer than the window, so a
// short screen on a tall window is not split by a void. `wide` lets the
// content use two panes from 900px (the actions stay in the column).
export function Screen({
  children,
  actions,
  wide = false,
}: {
  children: ReactNode
  actions?: ReactNode
  wide?: boolean
}) {
  return (
    <main className={`flex h-dvh flex-col bg-bg text-text col:h-auto ${wide ? WIDE_COLUMN : COLUMN}`}>
      <div
        className={`flex min-h-0 grow flex-col gap-4 overflow-y-auto px-safe col:overflow-visible ${TOP} ${actions ? 'pb-4' : 'pb-safe'}`}
      >
        {children}
      </div>
      {actions && <ActionBar>{actions}</ActionBar>}
    </main>
  )
}

// The pinned foot of a scrolling screen; on a wide screen its buttons keep
// to the single column's width, centred.
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="shrink-0 border-t border-track bg-bg px-safe pt-3 pb-safe col:sticky col:bottom-0 col:z-10">
      <div className="mx-auto flex w-full max-w-[520px] flex-col gap-2">{children}</div>
    </div>
  )
}

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="m-0 font-display text-title leading-[1.1] font-bold">{children}</h1>
      {sub && <div className="text-secondary leading-[1.45] text-muted">{sub}</div>}
    </div>
  )
}

// A screen's top, as an app bar: the back arrow and the title on one 56px
// row, any action at its right, and the subtitle under the row.
export function ScreenHeader({
  title,
  sub,
  backLabel,
  onBack,
  action,
}: {
  title: ReactNode
  sub?: ReactNode
  backLabel: string
  onBack: () => void
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="-mt-1.5 flex h-14 items-center gap-1">
        <BackButton label={backLabel} onClick={onBack} />
        <h1 className="m-0 min-w-0 grow truncate font-display text-panel-title leading-[1.2] font-semibold">{title}</h1>
        {action}
      </div>
      {sub && <div className="text-secondary leading-[1.45] text-muted">{sub}</div>}
    </div>
  )
}

// A text action at the right of the app bar (Home's Edit, a player's Rename), in a 48px
// target, underlined so it does not read as a label.
export function HeaderAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mr-3 flex h-12 shrink-0 items-center rounded-lg border-0 bg-transparent px-3 font-sans text-secondary font-medium text-text underline decoration-border underline-offset-4 hover:bg-surface active:bg-surface"
    >
      {children}
    </button>
  )
}
